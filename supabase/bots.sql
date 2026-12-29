-- ===========================================================================
-- RYVAK Developer — Fase 1: apps, bots, instalaciones y API de bots
-- ---------------------------------------------------------------------------
-- Idempotente. Se puede pegar en Supabase → SQL Editor o aplicar como
-- migración. La API se expone como RPC:
--
--   POST {SUPABASE_URL}/rest/v1/rpc/nx_bot_api
--   Headers: apikey: <anon>, Content-Type: application/json
--   Body: { "p_token": "ryv_...", "p_method": "POST",
--           "p_path": "channels/<id>/messages",
--           "p_body": { "content": "Hola" } }
--
-- Cada bot tiene una cuenta técnica en auth.users (sin acceso a login) para
-- que pueda ser miembro del servidor y autor de mensajes. El token se guarda
-- solo como hash SHA-256 en nx_bot_tokens, tabla que no se puede leer desde
-- el navegador.
-- ===========================================================================

create extension if not exists "pgcrypto";

-- Identifica cuentas técnicas de bots en el perfil (para la etiqueta BOT).
alter table public.nx_profiles
  add column if not exists is_bot boolean not null default false;

-- ---------------------------------------------------------------------------
-- Tablas
-- ---------------------------------------------------------------------------
create table if not exists public.nx_bot_apps (
  id          uuid primary key default gen_random_uuid(),
  owner_id    uuid not null references auth.users(id) on delete cascade,
  name        text not null check (char_length(name) between 1 and 80),
  description text,
  icon_url    text,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create index if not exists nx_bot_apps_owner_idx on public.nx_bot_apps (owner_id);

create table if not exists public.nx_bots (
  id          uuid primary key default gen_random_uuid(),
  app_id      uuid not null unique references public.nx_bot_apps(id) on delete cascade,
  -- Cuenta técnica del bot. No tiene contraseña de acceso.
  user_id     uuid not null unique references auth.users(id) on delete cascade,
  name        text not null check (char_length(name) between 1 and 80),
  permissions text[] not null default array['read_messages', 'send_messages']
    check (
      permissions <@ array['read_messages', 'send_messages', 'manage_messages', 'add_reactions', 'read_members']
      and cardinality(permissions) > 0
    ),
  enabled     boolean not null default true,
  last_used_at timestamptz,
  created_at  timestamptz not null default now()
);

-- El token solo se guarda como hash. Sin políticas RLS y sin permisos para
-- anon/authenticated: únicamente lo tocan las funciones seguridad definer.
create table if not exists public.nx_bot_tokens (
  bot_id       uuid primary key references public.nx_bots(id) on delete cascade,
  token_hash   text not null unique,
  token_prefix text not null,
  created_at   timestamptz not null default now()
);

create table if not exists public.nx_bot_installations (
  space_id     uuid not null references public.nx_spaces(id) on delete cascade,
  bot_id       uuid not null references public.nx_bots(id) on delete cascade,
  installed_by uuid references auth.users(id) on delete set null,
  permissions  text[] not null default array['read_messages', 'send_messages']
    check (
      permissions <@ array['read_messages', 'send_messages', 'manage_messages', 'add_reactions', 'read_members']
      and cardinality(permissions) > 0
    ),
  created_at   timestamptz not null default now(),
  primary key (space_id, bot_id)
);

-- ---------------------------------------------------------------------------
-- RLS
-- ---------------------------------------------------------------------------
alter table public.nx_bot_apps enable row level security;
alter table public.nx_bots enable row level security;
alter table public.nx_bot_tokens enable row level security;
alter table public.nx_bot_installations enable row level security;

revoke all on public.nx_bot_tokens from anon, authenticated;

drop policy if exists nx_bot_apps_owner on public.nx_bot_apps;
create policy nx_bot_apps_owner on public.nx_bot_apps
  for all to authenticated
  using (owner_id = auth.uid())
  with check (owner_id = auth.uid());

drop policy if exists nx_bots_owner_read on public.nx_bots;
create policy nx_bots_owner_read on public.nx_bots
  for select to authenticated
  using (exists (
    select 1 from public.nx_bot_apps a
    where a.id = nx_bots.app_id and a.owner_id = auth.uid()
  ));

drop policy if exists nx_bots_owner_update on public.nx_bots;
create policy nx_bots_owner_update on public.nx_bots
  for update to authenticated
  using (exists (
    select 1 from public.nx_bot_apps a
    where a.id = nx_bots.app_id and a.owner_id = auth.uid()
  ))
  with check (exists (
    select 1 from public.nx_bot_apps a
    where a.id = nx_bots.app_id and a.owner_id = auth.uid()
  ));

drop policy if exists nx_bot_installations_read on public.nx_bot_installations;
create policy nx_bot_installations_read on public.nx_bot_installations
  for select to authenticated
  using (
    exists (
      select 1 from public.nx_bot_apps a
      join public.nx_bots b on b.app_id = a.id
      where b.id = nx_bot_installations.bot_id and a.owner_id = auth.uid()
    )
    or exists (
      select 1 from public.nx_spaces s
      where s.id = nx_bot_installations.space_id
        and (
          s.owner_id = auth.uid()
          or exists (
            select 1 from public.nx_members m
            where m.space_id = s.id and m.user_id = auth.uid()
          )
        )
    )
  );

-- ---------------------------------------------------------------------------
-- Crear app + bot y devolver el token UNA vez (solo usuarios con sesión).
-- ---------------------------------------------------------------------------
create or replace function public.nx_bot_create_app(
  p_name text,
  p_bot_name text default null,
  p_permissions text[] default array['read_messages', 'send_messages']
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_name text := trim(coalesce(p_name, ''));
  v_bot_name text;
  v_perms text[] := coalesce(p_permissions, array['read_messages', 'send_messages']);
  v_allowed text[] := array['read_messages', 'send_messages', 'manage_messages', 'add_reactions', 'read_members'];
  v_app_id uuid;
  v_bot_id uuid := gen_random_uuid();
  v_user_id uuid := gen_random_uuid();
  v_token text;
  v_handle text;
begin
  if v_uid is null then
    raise exception using errcode = 'PT401', message = 'Inicia sesión para crear una aplicación';
  end if;
  if char_length(v_name) < 1 or char_length(v_name) > 80 then
    raise exception using errcode = 'PT400', message = 'El nombre de la app debe tener entre 1 y 80 caracteres';
  end if;
  v_bot_name := trim(coalesce(nullif(p_bot_name, ''), v_name));
  if char_length(v_bot_name) < 1 or char_length(v_bot_name) > 80 then
    raise exception using errcode = 'PT400', message = 'El nombre del bot debe tener entre 1 y 80 caracteres';
  end if;
  if cardinality(v_perms) = 0 or not (v_perms <@ v_allowed) then
    raise exception using errcode = 'PT400', message = 'Permisos no válidos';
  end if;

  insert into public.nx_bot_apps (owner_id, name)
  values (v_uid, v_name)
  returning id into v_app_id;

  -- Cuenta técnica: sin correo real ni acceso a login.
  v_handle := 'bot.' || replace(substr(v_bot_id::text, 1, 8), '-', '');
  insert into auth.users (
    instance_id, id, aud, role, email, encrypted_password, email_confirmed_at,
    raw_app_meta_data, raw_user_meta_data, created_at, updated_at,
    confirmation_token, recovery_token, email_change_token_new, email_change
  )
  values (
    '00000000-0000-0000-0000-000000000000'::uuid,
    v_user_id,
    'authenticated',
    'authenticated',
    'bot+' || v_bot_id::text || '@bots.ryvak.local',
    extensions.crypt(encode(extensions.gen_random_bytes(32), 'hex'), extensions.gen_salt('bf')),
    now(),
    '{"provider":"bot","providers":[]}'::jsonb,
    jsonb_build_object('display_name', v_bot_name, 'handle', v_handle, 'is_bot', true),
    now(),
    now(),
    encode(extensions.gen_random_bytes(16), 'hex'),
    encode(extensions.gen_random_bytes(16), 'hex'),
    encode(extensions.gen_random_bytes(16), 'hex'),
    ''
  );

  -- El trigger nx_handle_new_user crea el perfil; se marca como bot.
  update public.nx_profiles
  set display_name = v_bot_name, is_bot = true, updated_at = now()
  where id = v_user_id;

  v_token := 'ryv_' || encode(extensions.gen_random_bytes(24), 'hex');

  insert into public.nx_bots (id, app_id, user_id, name, permissions)
  values (v_bot_id, v_app_id, v_user_id, v_bot_name, v_perms);

  insert into public.nx_bot_tokens (bot_id, token_hash, token_prefix)
  values (v_bot_id, encode(extensions.digest(v_token, 'sha256'), 'hex'), left(v_token, 8));

  return jsonb_build_object(
    'app_id', v_app_id,
    'bot_id', v_bot_id,
    'user_id', v_user_id,
    'token', v_token
  );
end;
$$;

-- ---------------------------------------------------------------------------
-- Instalar un bot en un servidor (solo dueño o administrador del servidor).
-- ---------------------------------------------------------------------------
create or replace function public.nx_bot_install(
  p_bot_id uuid,
  p_space_id uuid,
  p_permissions text[] default null
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_bot public.nx_bots%rowtype;
  v_perms text[];
  v_role text;
  v_is_owner boolean;
  v_inst public.nx_bot_installations%rowtype;
begin
  if v_uid is null then
    raise exception using errcode = 'PT401', message = 'Inicia sesión para añadir un bot';
  end if;

  select * into v_bot from public.nx_bots where id = p_bot_id;
  if not found then
    raise exception using errcode = 'PT404', message = 'Bot no encontrado';
  end if;
  if not v_bot.enabled then
    raise exception using errcode = 'PT403', message = 'El bot está desactivado';
  end if;

  select exists(
    select 1 from public.nx_spaces where id = p_space_id and owner_id = v_uid
  ) into v_is_owner;
  if not v_is_owner then
    select role into v_role from public.nx_members
    where space_id = p_space_id and user_id = v_uid;
  end if;

  if not v_is_owner and coalesce(v_role, '') not in ('owner', 'admin') then
    raise exception using errcode = 'PT403', message = 'Solo el dueño o un administrador puede añadir bots';
  end if;

  v_perms := coalesce(p_permissions, v_bot.permissions);
  if cardinality(v_perms) = 0 or not (v_perms <@ v_bot.permissions) then
    raise exception using errcode = 'PT400', message = 'Permisos no válidos para este bot';
  end if;

  insert into public.nx_bot_installations (space_id, bot_id, installed_by, permissions)
  values (p_space_id, p_bot_id, v_uid, v_perms)
  on conflict (space_id, bot_id) do update
    set permissions = excluded.permissions,
        installed_by = excluded.installed_by
  returning * into v_inst;

  insert into public.nx_members (space_id, user_id, role)
  values (p_space_id, v_bot.user_id, 'member')
  on conflict (space_id, user_id) do nothing;

  return jsonb_build_object(
    'space_id', v_inst.space_id,
    'bot_id', v_inst.bot_id,
    'permissions', v_inst.permissions,
    'installed_at', v_inst.created_at
  );
end;
$$;

create or replace function public.nx_bot_regenerate_token(
  p_bot_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_bot public.nx_bots%rowtype;
  v_token text;
begin
  if v_uid is null then
    raise exception using errcode = 'PT401', message = 'Inicia sesión para regenerar el token';
  end if;

  select b.* into v_bot
  from public.nx_bots b
  join public.nx_bot_apps a on a.id = b.app_id
  where b.id = p_bot_id and a.owner_id = v_uid;
  if not found then
    raise exception using errcode = 'PT404', message = 'Bot no encontrado';
  end if;

  v_token := 'ryv_' || encode(extensions.gen_random_bytes(24), 'hex');

  -- El hash anterior se reemplaza: el token viejo deja de funcionar al instante.
  insert into public.nx_bot_tokens (bot_id, token_hash, token_prefix, created_at)
  values (
    v_bot.id,
    encode(extensions.digest(v_token, 'sha256'), 'hex'),
    left(v_token, 8),
    now()
  )
  on conflict (bot_id) do update
    set token_hash = excluded.token_hash,
        token_prefix = excluded.token_prefix,
        created_at = now();

  return jsonb_build_object('bot_id', v_bot.id, 'token', v_token);
end;
$$;

-- ---------------------------------------------------------------------------
-- API de bots: una sola puerta RPC. El token viaja en el cuerpo y se valida
-- contra el hash SHA-256. Se llama con la llave anon (sin sesión de usuario).
-- ---------------------------------------------------------------------------
create or replace function public.nx_bot_api_impl(
  p_token text,
  p_method text,
  p_path text,
  p_body jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_hash text;
  v_bot public.nx_bots%rowtype;
  v_method text := upper(coalesce(nullif(trim(p_method), ''), 'GET'));
  v_path text := trim(both '/' from coalesce(p_path, ''));
  v_parts text[];
  v_body jsonb := coalesce(p_body, '{}'::jsonb);
  v_limit int;
  v_space uuid;
  v_channel public.nx_channels%rowtype;
  v_inst public.nx_bot_installations%rowtype;
  v_content text;
  v_emoji text;
  v_msg public.nx_messages%rowtype;
  v_count int;
begin
  if p_token is null or p_token = '' then
    raise exception using errcode = 'PT401', message = 'Falta el token del bot';
  end if;

  v_hash := encode(extensions.digest(p_token, 'sha256'), 'hex');
  select b.* into v_bot
  from public.nx_bots b
  join public.nx_bot_tokens t on t.bot_id = b.id
  where t.token_hash = v_hash;

  if not found then
    raise exception using errcode = 'PT401', message = 'Token de bot inválido';
  end if;
  if not v_bot.enabled then
    raise exception using errcode = 'PT403', message = 'El bot está desactivado';
  end if;

  -- Límite de uso: 120 llamadas por minuto y por bot.
  insert into public.nx_bot_usage (bot_id, window_start, count)
  values (v_bot.id, date_trunc('minute', now()), 1)
  on conflict (bot_id, window_start)
  do update set count = public.nx_bot_usage.count + 1
  returning count into v_count;
  if v_count > 120 then
    raise exception using errcode = 'PT429', message = 'Demasiadas solicitudes: espera un minuto';
  end if;

  update public.nx_bots set last_used_at = now() where id = v_bot.id;

  -- GET /me
  if v_method = 'GET' and v_path = 'me' then
    return jsonb_build_object(
      'id', v_bot.id,
      'app_id', v_bot.app_id,
      'user_id', v_bot.user_id,
      'name', v_bot.name,
      'permissions', v_bot.permissions,
      'enabled', v_bot.enabled
    );
  end if;

  -- GET /me/spaces
  if v_method = 'GET' and v_path = 'me/spaces' then
    return jsonb_build_object(
      'spaces',
      coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', s.id,
          'name', s.name,
          'icon', s.icon,
          'permissions', i.permissions,
          'installed_at', i.created_at
        ) order by s.name)
        from public.nx_bot_installations i
        join public.nx_spaces s on s.id = i.space_id
        where i.bot_id = v_bot.id
      ), '[]'::jsonb)
    );
  end if;

  -- GET /me/spaces/:spaceId/channels (o /spaces/:spaceId/channels)
  if v_method = 'GET' and v_path ~ '^(me/)?spaces/[0-9a-fA-F-]{36}/channels$' then
    v_parts := string_to_array(v_path, '/');
    v_space := (case when v_parts[1] = 'me' then v_parts[3] else v_parts[2] end)::uuid;

    select * into v_inst from public.nx_bot_installations
    where bot_id = v_bot.id and space_id = v_space;
    if not found then
      raise exception using errcode = 'PT403', message = 'El bot no está instalado en ese servidor';
    end if;
    if not ('read_messages' = any(v_inst.permissions)) then
      raise exception using errcode = 'PT403', message = 'Falta el permiso read_messages';
    end if;

    return jsonb_build_object(
      'channels',
      coalesce((
        select jsonb_agg(jsonb_build_object(
          'id', c.id,
          'name', c.name,
          'kind', c.kind,
          'position', c.position,
          'topic', c.topic
        ) order by c.position, c.name)
        from public.nx_channels c
        where c.space_id = v_space and c.kind = 'text'
      ), '[]'::jsonb)
    );
  end if;

  -- /channels/:channelId/messages
  if v_path ~ '^channels/[0-9a-fA-F-]{36}/messages$' then
    v_parts := string_to_array(v_path, '/');
    select * into v_channel from public.nx_channels where id = v_parts[2]::uuid;
    if not found then
      raise exception using errcode = 'PT404', message = 'Canal no encontrado';
    end if;

    select * into v_inst from public.nx_bot_installations
    where bot_id = v_bot.id and space_id = v_channel.space_id;
    if not found then
      raise exception using errcode = 'PT403', message = 'El bot no está instalado en ese servidor';
    end if;

    if v_method = 'GET' then
      if not ('read_messages' = any(v_inst.permissions)) then
        raise exception using errcode = 'PT403', message = 'Falta el permiso read_messages';
      end if;
      v_limit := greatest(1, least(coalesce((v_body->>'limit')::int, 50), 100));
      return jsonb_build_object(
        'messages',
        coalesce((
          select jsonb_agg(jsonb_build_object(
            'id', m.id,
            'conversation_id', m.conversation_id,
            'author_id', m.author_id,
            'author_name', m.author_name,
            'content', m.content,
            'created_at', m.created_at
          ) order by m.created_at asc)
          from (
            select id, conversation_id, author_id, author_name, content, created_at
            from public.nx_messages
            where conversation_id = v_channel.id::text
            order by created_at desc
            limit v_limit
          ) m
        ), '[]'::jsonb)
      );
    elsif v_method = 'POST' then
      if not ('send_messages' = any(v_inst.permissions)) then
        raise exception using errcode = 'PT403', message = 'Falta el permiso send_messages';
      end if;
      if v_channel.kind <> 'text' then
        raise exception using errcode = 'PT400', message = 'Solo se puede escribir en canales de texto';
      end if;
      v_content := trim(coalesce(v_body->>'content', ''));
      if char_length(v_content) < 1 or char_length(v_content) > 4000 then
        raise exception using errcode = 'PT400', message = 'El mensaje debe tener entre 1 y 4000 caracteres';
      end if;

      insert into public.nx_messages (conversation_id, space_id, author_id, author_name, content)
      values (v_channel.id::text, v_channel.space_id, v_bot.user_id, v_bot.name, v_content)
      returning * into v_msg;

      return jsonb_build_object(
        'message', jsonb_build_object(
          'id', v_msg.id,
          'conversation_id', v_msg.conversation_id,
          'space_id', v_msg.space_id,
          'author_id', v_msg.author_id,
          'author_name', v_msg.author_name,
          'content', v_msg.content,
          'created_at', v_msg.created_at
        )
      );
    else
      raise exception using errcode = 'PT405', message = 'Método no permitido';
    end if;
  end if;

  -- /channels/:channelId/messages/:messageId/reactions (POST añade, DELETE quita)
  if v_path ~ '^channels/[0-9a-fA-F-]{36}/messages/[0-9a-fA-F-]{36}/reactions$' then
    v_parts := string_to_array(v_path, '/');
    select * into v_channel from public.nx_channels where id = v_parts[2]::uuid;
    if not found then
      raise exception using errcode = 'PT404', message = 'Canal no encontrado';
    end if;
    select * into v_inst from public.nx_bot_installations
    where bot_id = v_bot.id and space_id = v_channel.space_id;
    if not found then
      raise exception using errcode = 'PT403', message = 'El bot no está instalado en ese servidor';
    end if;
    if not ('add_reactions' = any(v_inst.permissions)) then
      raise exception using errcode = 'PT403', message = 'Falta el permiso add_reactions';
    end if;
    select * into v_msg from public.nx_messages
    where id = v_parts[4]::uuid and conversation_id = v_channel.id::text;
    if not found then
      raise exception using errcode = 'PT404', message = 'Mensaje no encontrado';
    end if;
    v_emoji := trim(coalesce(v_body->>'emoji', ''));
    if char_length(v_emoji) < 1 or char_length(v_emoji) > 16 then
      raise exception using errcode = 'PT400', message = 'El emoji debe tener entre 1 y 16 caracteres';
    end if;
    if v_method = 'POST' then
      insert into public.nx_reactions (message_id, user_id, emoji)
      values (v_msg.id, v_bot.user_id, v_emoji)
      on conflict (message_id, user_id, emoji) do nothing;
    elsif v_method = 'DELETE' then
      delete from public.nx_reactions
      where message_id = v_msg.id and user_id = v_bot.user_id and emoji = v_emoji;
    else
      raise exception using errcode = 'PT405', message = 'Método no permitido';
    end if;
    return jsonb_build_object(
      'message_id', v_msg.id,
      'emoji', v_emoji,
      'reacted', case when v_method = 'POST' then true else false end
    );
  end if;

  -- /channels/:channelId/messages/:messageId (PATCH edita, DELETE borra)
  if v_path ~ '^channels/[0-9a-fA-F-]{36}/messages/[0-9a-fA-F-]{36}$' then
    v_parts := string_to_array(v_path, '/');
    select * into v_channel from public.nx_channels where id = v_parts[2]::uuid;
    if not found then
      raise exception using errcode = 'PT404', message = 'Canal no encontrado';
    end if;
    select * into v_inst from public.nx_bot_installations
    where bot_id = v_bot.id and space_id = v_channel.space_id;
    if not found then
      raise exception using errcode = 'PT403', message = 'El bot no está instalado en ese servidor';
    end if;
    if not ('manage_messages' = any(v_inst.permissions)) then
      raise exception using errcode = 'PT403', message = 'Falta el permiso manage_messages';
    end if;
    select * into v_msg from public.nx_messages
    where id = v_parts[4]::uuid and conversation_id = v_channel.id::text;
    if not found then
      raise exception using errcode = 'PT404', message = 'Mensaje no encontrado';
    end if;

    if v_method = 'PATCH' then
      if v_msg.author_id <> v_bot.user_id then
        raise exception using errcode = 'PT403', message = 'Un bot solo puede editar sus propios mensajes';
      end if;
      v_content := trim(coalesce(v_body->>'content', ''));
      if char_length(v_content) < 1 or char_length(v_content) > 4000 then
        raise exception using errcode = 'PT400', message = 'El mensaje debe tener entre 1 y 4000 caracteres';
      end if;
      update public.nx_messages
      set content = v_content, edited_at = now()
      where id = v_msg.id
      returning * into v_msg;
      return jsonb_build_object(
        'message', jsonb_build_object(
          'id', v_msg.id,
          'conversation_id', v_msg.conversation_id,
          'author_id', v_msg.author_id,
          'author_name', v_msg.author_name,
          'content', v_msg.content,
          'edited_at', v_msg.edited_at
        )
      );
    elsif v_method = 'DELETE' then
      delete from public.nx_messages where id = v_msg.id;
      return jsonb_build_object('deleted', true, 'id', v_msg.id);
    else
      raise exception using errcode = 'PT405', message = 'Método no permitido';
    end if;
  end if;

  raise exception using errcode = 'PT404', message = 'Ruta no encontrada';
end;
$$;


-- ---------------------------------------------------------------------------
-- Permisos de ejecución
-- ---------------------------------------------------------------------------
revoke all on function public.nx_bot_create_app(text, text, text[]) from public;
grant execute on function public.nx_bot_create_app(text, text, text[]) to authenticated;

revoke all on function public.nx_bot_regenerate_token(uuid) from public;
grant execute on function public.nx_bot_regenerate_token(uuid) to authenticated;

revoke all on function public.nx_bot_install(uuid, uuid, text[]) from public;
grant execute on function public.nx_bot_install(uuid, uuid, text[]) to authenticated;

-- La implementación no se expone: solo la llama el envoltorio nx_bot_api,
-- que añade el registro de auditoría (ver sección de Eventos).
revoke all on function public.nx_bot_api_impl(text, text, text, jsonb) from public;
revoke all on function public.nx_bot_api_impl(text, text, text, jsonb) from anon, authenticated;

-- ===========================================================================
-- RYVAK Developer — Fase 3: uso limitado, activar, renombrar y quitar bots
-- ---------------------------------------------------------------------------

-- Contador por bot y por minuto para frenar abusos de la API.
create table if not exists public.nx_bot_usage (
  bot_id       uuid not null references public.nx_bots(id) on delete cascade,
  window_start timestamptz not null,
  count        int not null default 0,
  primary key (bot_id, window_start)
);

alter table public.nx_bot_usage enable row level security;
revoke all on public.nx_bot_usage from anon, authenticated;

-- Activar o desactivar un bot. Un bot desactivado no puede usar la API ni
-- invitarse de nuevo.
create or replace function public.nx_bot_set_enabled(
  p_bot_id uuid,
  p_enabled boolean
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_bot public.nx_bots%rowtype;
begin
  if v_uid is null then
    raise exception using errcode = 'PT401', message = 'Inicia sesión para cambiar el bot';
  end if;
  select b.* into v_bot
  from public.nx_bots b
  join public.nx_bot_apps a on a.id = b.app_id
  where b.id = p_bot_id and a.owner_id = v_uid;
  if not found then
    raise exception using errcode = 'PT404', message = 'Bot no encontrado';
  end if;
  update public.nx_bots set enabled = coalesce(p_enabled, true) where id = v_bot.id;
  return jsonb_build_object('bot_id', v_bot.id, 'enabled', coalesce(p_enabled, true));
end;
$$;

-- Renombrar el bot. También actualiza su perfil para que el chat y la lista
-- de miembros muestren el nombre nuevo.
create or replace function public.nx_bot_rename(
  p_bot_id uuid,
  p_name text
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_bot public.nx_bots%rowtype;
  v_name text := trim(coalesce(p_name, ''));
begin
  if v_uid is null then
    raise exception using errcode = 'PT401', message = 'Inicia sesión para renombrar el bot';
  end if;
  select b.* into v_bot
  from public.nx_bots b
  join public.nx_bot_apps a on a.id = b.app_id
  where b.id = p_bot_id and a.owner_id = v_uid;
  if not found then
    raise exception using errcode = 'PT404', message = 'Bot no encontrado';
  end if;
  if char_length(v_name) < 1 or char_length(v_name) > 80 then
    raise exception using errcode = 'PT400', message = 'El nombre del bot debe tener entre 1 y 80 caracteres';
  end if;
  update public.nx_bots set name = v_name where id = v_bot.id;
  update public.nx_profiles set display_name = v_name, updated_at = now() where id = v_bot.user_id;
  return jsonb_build_object('bot_id', v_bot.id, 'name', v_name);
end;
$$;

-- Quitar un bot de un servidor. Puede hacerlo el dueño o un admin del
-- servidor, o el dueño de la app.
create or replace function public.nx_bot_uninstall(
  p_bot_id uuid,
  p_space_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_bot public.nx_bots%rowtype;
  v_is_owner boolean;
  v_role text;
  v_can_remove boolean := false;
  v_deleted int;
begin
  if v_uid is null then
    raise exception using errcode = 'PT401', message = 'Inicia sesión para quitar un bot';
  end if;
  select b.* into v_bot from public.nx_bots b where b.id = p_bot_id;
  if not found then
    raise exception using errcode = 'PT404', message = 'Bot no encontrado';
  end if;

  select exists(
    select 1 from public.nx_spaces s
    where s.id = p_space_id and s.owner_id = v_uid
  ) into v_is_owner;
  if not v_is_owner then
    select role into v_role from public.nx_members
    where space_id = p_space_id and user_id = v_uid;
  end if;

  select exists(
    select 1 from public.nx_bot_apps a
    where a.id = v_bot.app_id and a.owner_id = v_uid
  ) into v_can_remove;

  if not (v_is_owner or coalesce(v_role, '') = 'admin' or v_can_remove) then
    raise exception using errcode = 'PT403', message = 'Solo el dueño, un administrador o el dueño del bot puede quitarlo';
  end if;

  delete from public.nx_bot_installations
  where bot_id = v_bot.id and space_id = p_space_id;
  get diagnostics v_deleted = row_count;
  if v_deleted = 0 then
    raise exception using errcode = 'PT404', message = 'El bot no está en ese servidor';
  end if;

  delete from public.nx_members
  where space_id = p_space_id and user_id = v_bot.user_id;

  return jsonb_build_object('bot_id', v_bot.id, 'space_id', p_space_id, 'removed', true);
end;
$$;

-- Prefijo del token activo, para que el panel recuerde cuál está en uso sin
-- enseñar la clave completa (que solo se muestra al crearla o regenerarla).
create or replace function public.nx_bot_token_info(
  p_bot_id uuid
)
returns jsonb
language plpgsql
security definer
set search_path = public
as $$
declare
  v_uid uuid := auth.uid();
  v_row public.nx_bot_tokens%rowtype;
begin
  if v_uid is null then
    raise exception using errcode = 'PT401', message = 'Inicia sesión para ver el token';
  end if;
  if not exists(
    select 1 from public.nx_bots b
    join public.nx_bot_apps a on a.id = b.app_id
    where b.id = p_bot_id and a.owner_id = v_uid
  ) then
    raise exception using errcode = 'PT404', message = 'Bot no encontrado';
  end if;
  select * into v_row from public.nx_bot_tokens where bot_id = p_bot_id;
  if not found then
    return jsonb_build_object('prefix', null, 'created_at', null);
  end if;
  return jsonb_build_object(
    'prefix', v_row.token_prefix,
    'created_at', v_row.created_at
  );
end;
$$;

revoke all on function public.nx_bot_set_enabled(uuid, boolean) from public;
grant execute on function public.nx_bot_set_enabled(uuid, boolean) to authenticated;

revoke all on function public.nx_bot_rename(uuid, text) from public;
grant execute on function public.nx_bot_rename(uuid, text) to authenticated;

revoke all on function public.nx_bot_uninstall(uuid, uuid) from public;
grant execute on function public.nx_bot_uninstall(uuid, uuid) to authenticated;

revoke all on function public.nx_bot_token_info(uuid) from public;
grant execute on function public.nx_bot_token_info(uuid) to authenticated;

-- ===========================================================================
-- RYVAK Developer — Eventos: webhooks, auditoría y envoltorio de la API
-- ---------------------------------------------------------------------------
-- Los webhooks se entregan con pg_net (petición HTTP asíncrona desde la base
-- de datos). Cada petición lleva:
--
--   X-RYVAK-Event:      message.created | message.deleted
--   X-RYVAK-Bot:        <bot_id>
--   X-RYVAK-Signature:  sha256=<HMAC-SHA256 del cuerpo con el secreto>
--
-- Solo se avisa de mensajes escritos por personas (no por bots) en canales
-- de servidores donde el bot sigue instalado con read_messages.
-- ===========================================================================

-- Requiere la extensión pg_net (schema `net`). En Supabase se activa desde
-- Database → Extensions o con «Database Webhooks»; no se crea aquí porque
-- el rol de migraciones no es superusuario.

-- Webhooks del bot. El secreto lo genera el servidor al crear el webhook y
-- se usa para firmar cada petición.
create table if not exists public.nx_bot_webhooks (
  id         uuid primary key default gen_random_uuid(),
  bot_id     uuid not null references public.nx_bots(id) on delete cascade,
  url        text not null check (url ~ '^https://' and char_length(url) <= 500),
  secret     text not null default encode(extensions.gen_random_bytes(24), 'hex'),
  events     text[] not null default array['message.created']
    check (cardinality(events) > 0 and events <@ array['message.created', 'message.deleted', 'command.invoked']),
  enabled    boolean not null default true,
  created_at timestamptz not null default now()
);

create index if not exists nx_bot_webhooks_bot_idx on public.nx_bot_webhooks (bot_id);

-- Registro de auditoría: qué hizo cada bot en la API y qué webhooks se enviaron.
create table if not exists public.nx_bot_audit_log (
  id         bigint generated always as identity primary key,
  bot_id     uuid not null references public.nx_bots(id) on delete cascade,
  action     text not null,
  detail     jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists nx_bot_audit_bot_idx
  on public.nx_bot_audit_log (bot_id, created_at desc);

alter table public.nx_bot_webhooks enable row level security;
alter table public.nx_bot_audit_log enable row level security;

revoke all on public.nx_bot_audit_log from anon, authenticated;
grant select on public.nx_bot_audit_log to authenticated;

revoke all on public.nx_bot_webhooks from anon;
grant select, insert, update, delete on public.nx_bot_webhooks to authenticated;

drop policy if exists nx_bot_webhooks_owner on public.nx_bot_webhooks;
create policy nx_bot_webhooks_owner on public.nx_bot_webhooks
  for all to authenticated
  using (exists (
    select 1 from public.nx_bots b
    join public.nx_bot_apps a on a.id = b.app_id
    where b.id = nx_bot_webhooks.bot_id and a.owner_id = auth.uid()
  ))
  with check (exists (
    select 1 from public.nx_bots b
    join public.nx_bot_apps a on a.id = b.app_id
    where b.id = nx_bot_webhooks.bot_id and a.owner_id = auth.uid()
  ));

drop policy if exists nx_bot_audit_owner on public.nx_bot_audit_log;
create policy nx_bot_audit_owner on public.nx_bot_audit_log
  for select to authenticated
  using (exists (
    select 1 from public.nx_bots b
    join public.nx_bot_apps a on a.id = b.app_id
    where b.id = nx_bot_audit_log.bot_id and a.owner_id = auth.uid()
  ));

-- Cada bot puede tener hasta 5 webhooks. El secreto siempre lo genera el
-- servidor: no se acepta uno enviado desde el navegador.
create or replace function public.nx_bot_webhooks_before_insert()
returns trigger
language plpgsql
security definer
set search_path = public, extensions
as $$
begin
  if (select count(*) from public.nx_bot_webhooks where bot_id = new.bot_id) >= 5 then
    raise exception using errcode = 'PT400', message = 'Cada bot puede tener hasta 5 webhooks';
  end if;
  new.url := trim(new.url);
  new.secret := encode(extensions.gen_random_bytes(24), 'hex');
  return new;
end;
$$;

drop trigger if exists nx_bot_webhooks_before_insert on public.nx_bot_webhooks;
create trigger nx_bot_webhooks_before_insert
  before insert on public.nx_bot_webhooks
  for each row execute function public.nx_bot_webhooks_before_insert();

-- Escribe una entrada de auditoría y limpia las que tienen más de 30 días.
create or replace function public.nx_bot_log(
  p_bot_id uuid,
  p_action text,
  p_detail jsonb default '{}'::jsonb
)
returns void
language plpgsql
security definer
set search_path = public
as $$
begin
  if p_bot_id is null then
    return;
  end if;
  insert into public.nx_bot_audit_log (bot_id, action, detail)
  values (p_bot_id, p_action, coalesce(p_detail, '{}'::jsonb));
  delete from public.nx_bot_audit_log
  where bot_id = p_bot_id and created_at < now() - interval '30 days';
end;
$$;

revoke all on function public.nx_bot_log(uuid, text, jsonb) from public;
revoke all on function public.nx_bot_log(uuid, text, jsonb) from anon, authenticated;

-- Envía un webhook firmado. Nunca lanza error hacia quien lo llama: si falla,
-- queda anotado en la auditoría.
create or replace function public.nx_bot_send_webhook(
  p_webhook_id uuid,
  p_bot_id uuid,
  p_url text,
  p_secret text,
  p_event text,
  p_payload jsonb
)
returns void
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_body jsonb := p_payload || jsonb_build_object(
    'event', p_event,
    'webhook_id', p_webhook_id,
    'sent_at', now()
  );
  v_headers jsonb;
begin
  v_headers := jsonb_build_object(
    'Content-Type', 'application/json',
    'User-Agent', 'RYVAK-Webhooks/1.0',
    'X-RYVAK-Event', p_event,
    'X-RYVAK-Bot', p_bot_id::text,
    'X-RYVAK-Signature',
      'sha256=' || encode(extensions.hmac(v_body::text, p_secret, 'sha256'), 'hex')
  );
  perform net.http_post(
    url := p_url,
    body := v_body,
    headers := v_headers,
    timeout_milliseconds := 5000
  );
  perform public.nx_bot_log(
    p_bot_id,
    'webhook.' || p_event,
    jsonb_build_object('webhook_id', p_webhook_id, 'url', p_url)
  );
exception when others then
  perform public.nx_bot_log(
    p_bot_id,
    'webhook.error',
    jsonb_build_object('webhook_id', p_webhook_id, 'url', p_url, 'error', sqlerrm)
  );
end;
$$;

revoke all on function public.nx_bot_send_webhook(uuid, uuid, text, text, text, jsonb) from public;
revoke all on function public.nx_bot_send_webhook(uuid, uuid, text, text, text, jsonb) from anon, authenticated;

-- Dispara los webhooks cuando alguien escribe o borra un mensaje en un canal
-- de un servidor con el bot instalado. Los mensajes de bots no disparan
-- webhooks para evitar bucles infinitos.
create or replace function public.nx_bot_message_webhooks()
returns trigger
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_row public.nx_messages%rowtype;
  v_event text;
  v_space uuid;
  v_channel_name text;
  v_payload jsonb;
  rec record;
begin
  if tg_op = 'DELETE' then
    v_row := old;
    v_event := 'message.deleted';
  else
    v_row := new;
    v_event := 'message.created';
  end if;

  if v_row.conversation_id is null then
    return null;
  end if;

  select c.space_id, c.name into v_space, v_channel_name
  from public.nx_channels c
  where c.id::text = v_row.conversation_id;
  if v_space is null then
    return null;
  end if;

  if exists (select 1 from public.nx_bots b where b.user_id = v_row.author_id) then
    return null;
  end if;

  v_payload := jsonb_build_object(
    'space_id', v_space,
    'channel', jsonb_build_object('id', v_row.conversation_id, 'name', v_channel_name),
    'message', jsonb_build_object(
      'id', v_row.id,
      'channel_id', v_row.conversation_id,
      'space_id', v_space,
      'author_id', v_row.author_id,
      'author_name', v_row.author_name,
      'content', v_row.content,
      'created_at', v_row.created_at,
      'edited_at', v_row.edited_at
    )
  );

  for rec in
    select w.id, w.bot_id, w.url, w.secret
    from public.nx_bot_webhooks w
    join public.nx_bot_installations i
      on i.bot_id = w.bot_id and i.space_id = v_space
    join public.nx_bots b on b.id = w.bot_id and b.enabled = true
    where w.enabled
      and v_event = any(w.events)
      and 'read_messages' = any(i.permissions)
  loop
    perform public.nx_bot_send_webhook(
      rec.id, rec.bot_id, rec.url, rec.secret, v_event, v_payload
    );
  end loop;

  return null;
end;
$$;

drop trigger if exists nx_bot_messages_webhooks on public.nx_messages;
create trigger nx_bot_messages_webhooks
  after insert or delete on public.nx_messages
  for each row execute function public.nx_bot_message_webhooks();

-- Envoltorio público de la API: llama a la implementación y anota en la
-- auditoría cada llamada correcta. Los errores no se anotan: si la llamada
-- falla, la transacción entera se deshace, incluido el registro.
create or replace function public.nx_bot_api(
  p_token text,
  p_method text,
  p_path text,
  p_body jsonb default '{}'::jsonb
)
returns jsonb
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_bot_id uuid;
  v_method text := upper(coalesce(nullif(trim(p_method), ''), 'GET'));
  v_path text := left(trim(both '/' from coalesce(p_path, '')), 200);
  v_result jsonb;
begin
  v_result := public.nx_bot_api_impl(p_token, p_method, p_path, p_body);

  select b.id into v_bot_id
  from public.nx_bots b
  join public.nx_bot_tokens t on t.bot_id = b.id
  where t.token_hash = encode(extensions.digest(coalesce(p_token, ''), 'sha256'), 'hex');

  perform public.nx_bot_log(
    v_bot_id,
    v_method || ' /' || v_path,
    jsonb_build_object('ok', true)
  );
  return v_result;
end;
$$;

revoke all on function public.nx_bot_api(text, text, text, jsonb) from public;
grant execute on function public.nx_bot_api(text, text, text, jsonb) to anon, authenticated;

-- ===========================================================================
-- RYVAK Developer — Fase 4: comandos de barra (/)
-- ---------------------------------------------------------------------------
-- Cada bot registra comandos con nombre (`/sorteo`, `/ayuda`...). Cuando una
-- persona escribe un mensaje que empieza por `/<comando>` en un canal de un
-- servidor donde el bot está instalado, RYVAK envía al webhook del bot el
-- evento `command.invoked` con el comando, los argumentos y quién lo usó.
-- El mensaje se guarda igual que cualquier otro.
-- ===========================================================================

create table if not exists public.nx_bot_commands (
  id          uuid primary key default gen_random_uuid(),
  bot_id      uuid not null references public.nx_bots(id) on delete cascade,
  name        text not null check (name ~ '^[a-z0-9_-]{1,32}$'),
  description text not null default '' check (char_length(description) <= 100),
  created_at  timestamptz not null default now(),
  unique (bot_id, name)
);

create index if not exists nx_bot_commands_bot_idx on public.nx_bot_commands (bot_id);

alter table public.nx_bot_commands enable row level security;
revoke all on public.nx_bot_commands from anon;
grant select, insert, update, delete on public.nx_bot_commands to authenticated;

drop policy if exists nx_bot_commands_owner on public.nx_bot_commands;
create policy nx_bot_commands_owner on public.nx_bot_commands
  for all to authenticated
  using (exists (
    select 1 from public.nx_bots b
    join public.nx_bot_apps a on a.id = b.app_id
    where b.id = nx_bot_commands.bot_id and a.owner_id = auth.uid()
  ))
  with check (exists (
    select 1 from public.nx_bots b
    join public.nx_bot_apps a on a.id = b.app_id
    where b.id = nx_bot_commands.bot_id and a.owner_id = auth.uid()
  ));

-- Los miembros del servidor pueden leer los comandos de los bots instalados
-- (para mostrarlos al escribir «/»).
drop policy if exists nx_bot_commands_member_read on public.nx_bot_commands;
create policy nx_bot_commands_member_read on public.nx_bot_commands
  for select to authenticated
  using (exists (
    select 1 from public.nx_bot_installations i
    join public.nx_bots b on b.id = i.bot_id and b.enabled = true
    join public.nx_members m on m.space_id = i.space_id and m.user_id = auth.uid()
    where i.bot_id = nx_bot_commands.bot_id
  ));

-- Cada bot puede tener hasta 25 comandos. El nombre se guarda en minúsculas.
create or replace function public.nx_bot_commands_before_insert()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if (select count(*) from public.nx_bot_commands where bot_id = new.bot_id) >= 25 then
    raise exception using errcode = 'PT400', message = 'Cada bot puede tener hasta 25 comandos';
  end if;
  new.name := lower(trim(new.name));
  new.description := trim(coalesce(new.description, ''));
  return new;
end;
$$;

drop trigger if exists nx_bot_commands_before_insert on public.nx_bot_commands;
create trigger nx_bot_commands_before_insert
  before insert on public.nx_bot_commands
  for each row execute function public.nx_bot_commands_before_insert();

-- Avisa a los webhooks suscritos a command.invoked cuando alguien escribe
-- /comando. Los mensajes de bots no cuentan.
create or replace function public.nx_bot_command_invoke()
returns trigger
language plpgsql
security definer
set search_path = public, extensions
as $$
declare
  v_name text;
  v_args text;
  v_space uuid;
  v_channel_name text;
  v_invoker_name text;
  rec record;
begin
  v_name := lower((regexp_match(new.content, '^/([A-Za-z0-9_-]{1,32})(?:\s|$)'))[1]);
  if v_name is null then
    return null;
  end if;

  if exists (select 1 from public.nx_bots b where b.user_id = new.author_id) then
    return null;
  end if;

  select c.space_id, c.name into v_space, v_channel_name
  from public.nx_channels c
  where c.id::text = new.conversation_id;
  if v_space is null then
    return null;
  end if;

  -- Argumentos: lo que va después de «/nombre ».
  v_args := trim(substring(new.content from char_length(v_name) + 3));
  select p.display_name into v_invoker_name
  from public.nx_profiles p where p.id = new.author_id;

  for rec in
    select w.id, w.bot_id, w.url, w.secret,
           c.id as command_id, c.name as command_name, c.description as command_description
    from public.nx_bot_commands c
    join public.nx_bots b on b.id = c.bot_id and b.enabled = true
    join public.nx_bot_installations i on i.bot_id = c.bot_id and i.space_id = v_space
    join public.nx_bot_webhooks w on w.bot_id = c.bot_id and w.enabled
    where c.name = v_name and 'command.invoked' = any(w.events)
  loop
    perform public.nx_bot_send_webhook(
      rec.id,
      rec.bot_id,
      rec.url,
      rec.secret,
      'command.invoked',
      jsonb_build_object(
        'space_id', v_space,
        'channel', jsonb_build_object('id', new.conversation_id, 'name', v_channel_name),
        'invoker', jsonb_build_object(
          'id', new.author_id,
          'name', coalesce(v_invoker_name, new.author_name)
        ),
        'command', jsonb_build_object(
          'id', rec.command_id,
          'name', rec.command_name,
          'description', rec.command_description
        ),
        'args', v_args,
        'message', jsonb_build_object(
          'id', new.id,
          'channel_id', new.conversation_id,
          'content', new.content,
          'created_at', new.created_at
        )
      )
    );
  end loop;

  return null;
end;
$$;

drop trigger if exists nx_bot_messages_commands on public.nx_messages;
create trigger nx_bot_messages_commands
  after insert on public.nx_messages
  for each row execute function public.nx_bot_command_invoke();
