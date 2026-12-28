-- ===========================================================================
-- RYVAK — señalización de voz (WebRTC)
-- ---------------------------------------------------------------------------
-- Pega este archivo DESPUÉS de schema.sql en el SQL Editor.
--
-- Por qué una tabla y no un servidor propio: WebRTC necesita un canal para
-- intercambiar ofertas, respuestas y candidatos ICE. Supabase Realtime ya
-- transporta esos mensajes autenticados, así que no hace falta levantar un
-- servidor de señalización aparte para la malla P2P.
--
-- El audio NO pasa por aquí: va directo entre navegadores (P2P) o por el
-- servicio de voz que conectes después. Esto solo mueve las "cartas" del
-- protocolo.
-- ===========================================================================

create table if not exists public.nx_voice_signals (
  id          bigserial primary key,
  -- Una "sala" es un canal de voz: voice:<channel_id>
  room_id     text not null,
  from_user   uuid not null references auth.users(id) on delete cascade,
  to_user     uuid not null references auth.users(id) on delete cascade,
  -- offer | answer | ice | join | leave
  kind        text not null check (kind in ('offer', 'answer', 'ice', 'join', 'leave')),
  payload     jsonb not null default '{}'::jsonb,
  created_at  timestamptz not null default now()
);

-- Índice para que cada cliente lea solo lo dirigido a él, y caduque rápido.
create index if not exists nx_voice_signals_inbox_idx
  on public.nx_voice_signals (to_user, created_at desc);

create index if not exists nx_voice_signals_room_idx
  on public.nx_voice_signals (room_id, created_at desc);

alter table public.nx_voice_signals enable row level security;

-- Una sala de voz nunca es un texto libre: debe señalar un canal de voz real
-- y una cuenta que pertenece al espacio. Sin esta frontera, cualquier usuario
-- autenticado podía adivinar `voice:<uuid>`, publicar presencia y forzar
-- ofertas WebRTC hacia un canal ajeno aunque no fuera miembro.
create or replace function public.nx_can_use_voice_room(p_room_id text, p_user_id uuid)
returns boolean
language sql
security definer
set search_path = public
stable
as $$
  select exists (
    select 1
    from public.nx_channels c
    join public.nx_spaces s on s.id = c.space_id
    where c.id = case
      when p_room_id ~ '^voice:[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$'
        then right(p_room_id, 36)::uuid
      else null
    end
      and c.kind = 'voice'
      and (
        s.owner_id = p_user_id
        or public.nx_is_space_member(c.space_id, p_user_id)
      )
  );
$$;

revoke all on function public.nx_can_use_voice_room(text, uuid) from public;
grant execute on function public.nx_can_use_voice_room(text, uuid) to authenticated;

-- Solo el destinatario y los miembros autorizados de la sala ven una señal.
drop policy if exists nx_voice_signals_read on public.nx_voice_signals;
create policy nx_voice_signals_read on public.nx_voice_signals
  for select to authenticated
  using (
    to_user = auth.uid()
    and public.nx_can_use_voice_room(room_id, auth.uid())
  );

-- Solo puedes enviar señales con tu identidad, desde una sala a la que tú y
-- el destinatario tienen acceso. Así no se puede usar la señalización para
-- enviar SDP/ICE no solicitado a miembros de otro espacio.
drop policy if exists nx_voice_signals_insert on public.nx_voice_signals;
create policy nx_voice_signals_insert on public.nx_voice_signals
  for insert to authenticated
  with check (
    from_user = auth.uid()
    and public.nx_can_use_voice_room(room_id, auth.uid())
    and public.nx_can_use_voice_room(room_id, to_user)
  );

-- Puedes limpiar las señales propias o recibidas, siempre que sigas pudiendo
-- acceder a la sala. Salir de un espacio elimina también esa autorización.
drop policy if exists nx_voice_signals_delete on public.nx_voice_signals;
create policy nx_voice_signals_delete on public.nx_voice_signals
  for delete to authenticated
  using (
    (from_user = auth.uid() or to_user = auth.uid())
    and public.nx_can_use_voice_room(room_id, auth.uid())
  );

-- Realtime para que lleguen sin encuesta (polling).
alter publication supabase_realtime add table public.nx_voice_signals;

-- ---------------------------------------------------------------------------
-- Limpieza: las señales caducan. Una oferta de hace 3 minutos no sirve.
-- Programar con pg_cron si está disponible; si no, se limpia al entrar.
-- ---------------------------------------------------------------------------
create or replace function public.nx_prune_voice_signals()
returns void
language sql
security definer
set search_path = public
as $$
  delete from public.nx_voice_signals
  where created_at < now() - interval '2 minutes';
$$;

-- ---------------------------------------------------------------------------
-- Presencia en canales de voz: quién está conectado a qué.
-- ---------------------------------------------------------------------------
create table if not exists public.nx_voice_presence (
  room_id    text not null,
  user_id    uuid not null references auth.users(id) on delete cascade,
  display    text not null default 'Jugador',
  muted      boolean not null default false,
  deafened   boolean not null default false,
  joined_at  timestamptz not null default now(),
  primary key (room_id, user_id)
);

alter table public.nx_voice_presence enable row level security;

-- El nombre no se acepta de la solicitud del navegador. El trigger lo deriva
-- del perfil del dueño de la fila para que un miembro no pueda presentarse
-- como otra persona en una sala P2P. La RLS de abajo sigue siendo la frontera
-- que impide cambiar `user_id` o entrar en una sala ajena.
create or replace function public.nx_set_voice_presence_display()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
declare
  canonical_display text;
begin
  select nullif(trim(p.display_name), '')
    into canonical_display
  from public.nx_profiles p
  where p.id = new.user_id;

  new.display := left(
    regexp_replace(coalesce(canonical_display, 'Jugador'), '[[:space:]]+', ' ', 'g'),
    40
  );
  return new;
end;
$$;

drop trigger if exists nx_voice_presence_canonical_display on public.nx_voice_presence;
create trigger nx_voice_presence_canonical_display
  before insert or update of user_id, display on public.nx_voice_presence
  for each row execute function public.nx_set_voice_presence_display();

-- La presencia revela quién está en una llamada: solo se comparte con otras
-- personas autorizadas para ese mismo canal de voz.
drop policy if exists nx_voice_presence_read on public.nx_voice_presence;
create policy nx_voice_presence_read on public.nx_voice_presence
  for select to authenticated
  using (public.nx_can_use_voice_room(room_id, auth.uid()));

drop policy if exists nx_voice_presence_write on public.nx_voice_presence;
create policy nx_voice_presence_write on public.nx_voice_presence
  for all to authenticated
  using (
    user_id = auth.uid()
    and public.nx_can_use_voice_room(room_id, auth.uid())
  )
  with check (
    user_id = auth.uid()
    and public.nx_can_use_voice_room(room_id, auth.uid())
  );

alter publication supabase_realtime add table public.nx_voice_presence;

-- ===========================================================================
-- Nota sobre escalado
-- ---------------------------------------------------------------------------
-- Esto es malla P2P: sirve bien hasta ~4 personas por canal. Para 5+ hay que
-- poner un SFU (LiveKit, mediasoup o Janus) y estas tablas siguen valiendo
-- para la sala y la presencia; el audio deja de ir entre pares.
-- ===========================================================================
