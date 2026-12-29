/**
 * RYVAK Developer — datos del panel (Fase 1).
 *
 * Todo pasa por las RPC de `supabase/bots.sql`:
 *  - `nx_bot_create_app`: crea app + bot y devuelve el token UNA vez.
 *  - `nx_bot_install`: añade el bot a un servidor (dueño o admin).
 *  - `nx_bot_regenerate_token`: genera un token nuevo y anula el anterior.
 *  - Editar nombre/descripción va directo a `nx_bot_apps`: la RLS solo deja
 *    tocar tus propias apps.
 *  - Las tablas `nx_bot_apps`, `nx_bots` y `nx_bot_installations` se leen
 *    con RLS: cada persona solo ve lo suyo.
 */
import { getClient } from './supabaseClient';
import { getAccount } from './sync';

export interface BotInfo {
  id: string;
  appId: string;
  userId: string;
  name: string;
  permissions: string[];
  enabled: boolean;
  lastUsedAt: string | null;
}

export interface BotInstallation {
  spaceId: string;
  spaceName: string;
  spaceIcon: string;
  permissions: string[];
  createdAt: string;
}

export interface BotApp {
  id: string;
  name: string;
  description: string | null;
  createdAt: string;
  updatedAt: string;
  bot: BotInfo | null;
  installations: BotInstallation[];
}

export interface BotAppUpdate {
  name: string;
  description: string | null;
}

export interface CreatedBot {
  appId: string;
  botId: string;
  userId: string;
  token: string;
}

export interface AdminSpace {
  id: string;
  name: string;
  icon: string;
  ownerId: string | null;
}

export interface BotWebhook {
  id: string;
  botId: string;
  url: string;
  secret: string;
  events: string[];
  enabled: boolean;
  createdAt: string;
}

export interface BotAuditEntry {
  id: number;
  action: string;
  detail: Record<string, unknown>;
  ok: boolean;
  createdAt: string;
}

export type DeveloperResult<T> = { ok: true; data: T } | { ok: false; error: string };

const ok = <T>(data: T): DeveloperResult<T> => ({ ok: true, data });
const fail = (error: string): DeveloperResult<never> => ({ ok: false, error });

function messageOf(error: unknown): string {
  if (error && typeof error === 'object' && 'message' in error) {
    return String((error as { message: unknown }).message);
  }
  return 'No se pudo conectar con el servidor';
}

function asArray<T>(value: unknown): T[] {
  return Array.isArray(value) ? (value as T[]) : [];
}

export const PERMISSION_LABELS: Record<string, string> = {
  read_messages: 'Leer mensajes',
  send_messages: 'Enviar mensajes',
  manage_messages: 'Gestionar mensajes',
  add_reactions: 'Añadir reacciones',
  read_members: 'Ver miembros',
};

export function permissionLabel(permission: string): string {
  return PERMISSION_LABELS[permission] ?? permission;
}

export interface BotCommand {
  id: string;
  botId: string;
  name: string;
  description: string;
  createdAt: string;
}

export const MAX_COMMANDS_PER_BOT = 25;

/** Nombre de comando válido: minúsculas, números, guion y guion bajo (1 a 32). */
export const COMMAND_NAME_PATTERN = /^[a-z0-9_-]{1,32}$/;

export const WEBHOOK_EVENTS: { value: string; label: string; hint: string }[] = [
  { value: 'message.created', label: 'Mensaje nuevo', hint: 'Alguien escribe en un canal del servidor' },
  { value: 'message.deleted', label: 'Mensaje borrado', hint: 'Se borra un mensaje en un canal del servidor' },
  { value: 'command.invoked', label: 'Comando usado', hint: 'Alguien escribe /comando en un canal del servidor' },
];

export function webhookEventLabel(event: string): string {
  return WEBHOOK_EVENTS.find((item) => item.value === event)?.label ?? event;
}

const MAX_WEBHOOKS = 5;

/** Webhooks del bot. La RLS solo deja ver los de tus apps. */
export async function listBotWebhooks(botId: string): Promise<DeveloperResult<BotWebhook[]>> {
  const client = await getClient();
  if (!client) return fail('Sin conexión con el servidor');
  if (!botId) return fail('Bot no válido');
  const { data, error } = await client
    .from('nx_bot_webhooks')
    .select('id, bot_id, url, secret, events, enabled, created_at')
    .eq('bot_id', botId)
    .order('created_at', { ascending: false });
  if (error) return fail(messageOf(error));
  return ok(
    asArray<{
      id: string;
      bot_id: string;
      url: string;
      secret: string;
      events: string[] | null;
      enabled: boolean;
      created_at: string;
    }>(data).map((row) => ({
      id: row.id,
      botId: row.bot_id,
      url: row.url,
      secret: row.secret,
      events: row.events ?? [],
      enabled: row.enabled,
      createdAt: row.created_at,
    })),
  );
}

/** Añade un webhook. El servidor genera el secreto de firma. */
export async function createBotWebhook(
  botId: string,
  url: string,
  events: string[],
): Promise<DeveloperResult<BotWebhook>> {
  const client = await getClient();
  if (!client) return fail('Sin conexión con el servidor');
  if (!botId) return fail('Bot no válido');
  const cleanUrl = url.trim();
  if (!/^https:\/\/\S+$/i.test(cleanUrl) || cleanUrl.length > 500) {
    return fail('La URL debe empezar por https:// y tener como máximo 500 caracteres');
  }
  const allowed = new Set(WEBHOOK_EVENTS.map((item) => item.value));
  const cleanEvents = Array.from(new Set(events)).filter((event) => allowed.has(event));
  if (cleanEvents.length === 0) return fail('Elige al menos un evento');

  const { data, error } = await client
    .from('nx_bot_webhooks')
    .insert({ bot_id: botId, url: cleanUrl, events: cleanEvents })
    .select('id, bot_id, url, secret, events, enabled, created_at');
  if (error) return fail(messageOf(error));

  const rows = asArray<{
    id: string;
    bot_id: string;
    url: string;
    secret: string;
    events: string[] | null;
    enabled: boolean;
    created_at: string;
  }>(data);
  if (rows.length === 0) return fail('No se pudo guardar el webhook');
  const row = rows[0];
  return ok({
    id: row.id,
    botId: row.bot_id,
    url: row.url,
    secret: row.secret,
    events: row.events ?? [],
    enabled: row.enabled,
    createdAt: row.created_at,
  });
}

/** Borra un webhook. La RLS solo deja borrar los de tus apps. */
export async function deleteBotWebhook(id: string): Promise<DeveloperResult<{ id: string }>> {
  const client = await getClient();
  if (!client) return fail('Sin conexión con el servidor');
  if (!id) return fail('Webhook no válido');
  const { data, error } = await client.from('nx_bot_webhooks').delete().eq('id', id).select('id');
  if (error) return fail(messageOf(error));
  const rows = asArray<{ id: string }>(data);
  if (rows.length === 0) return fail('No se pudo borrar el webhook');
  return ok({ id: rows[0].id });
}

/** Últimas entradas de auditoría del bot (máximo 50). */
export async function listBotAudit(
  botId: string,
  limit = 30,
): Promise<DeveloperResult<BotAuditEntry[]>> {
  const client = await getClient();
  if (!client) return fail('Sin conexión con el servidor');
  if (!botId) return fail('Bot no válido');
  const take = Math.max(1, Math.min(Math.floor(limit) || 30, 50));
  const { data, error } = await client
    .from('nx_bot_audit_log')
    .select('id, action, detail, created_at')
    .eq('bot_id', botId)
    .order('created_at', { ascending: false })
    .limit(take);
  if (error) return fail(messageOf(error));
  return ok(
    asArray<{
      id: number | string;
      action: string;
      detail: Record<string, unknown> | null;
      created_at: string;
    }>(data).map((row) => ({
      id: Number(row.id),
      action: row.action,
      detail: row.detail ?? {},
      ok: row.detail?.ok !== false,
      createdAt: row.created_at,
    })),
  );
}

export const MAX_WEBHOOKS_PER_BOT = MAX_WEBHOOKS;

/** Comandos de barra registrados por el bot. La RLS solo deja ver los tuyos. */
export async function listBotCommands(botId: string): Promise<DeveloperResult<BotCommand[]>> {
  const client = await getClient();
  if (!client) return fail('Sin conexión con el servidor');
  if (!botId) return fail('Bot no válido');
  const { data, error } = await client
    .from('nx_bot_commands')
    .select('id, bot_id, name, description, created_at')
    .eq('bot_id', botId)
    .order('name', { ascending: true });
  if (error) return fail(messageOf(error));
  return ok(
    asArray<{
      id: string;
      bot_id: string;
      name: string;
      description: string;
      created_at: string;
    }>(data).map((row) => ({
      id: row.id,
      botId: row.bot_id,
      name: row.name,
      description: row.description ?? '',
      createdAt: row.created_at,
    })),
  );
}

/** Registra un comando `/nombre`. */
export async function createBotCommand(
  botId: string,
  name: string,
  description: string,
): Promise<DeveloperResult<BotCommand>> {
  const client = await getClient();
  if (!client) return fail('Sin conexión con el servidor');
  if (!botId) return fail('Bot no válido');
  const cleanName = name.trim().toLowerCase().replace(/^\//, '');
  if (!COMMAND_NAME_PATTERN.test(cleanName)) {
    return fail('El nombre debe tener de 1 a 32 caracteres: letras minúsculas, números, - o _');
  }
  const cleanDescription = description.trim();
  if (cleanDescription.length > 100) {
    return fail('La descripción no puede pasar de 100 caracteres');
  }

  const { data, error } = await client
    .from('nx_bot_commands')
    .insert({ bot_id: botId, name: cleanName, description: cleanDescription })
    .select('id, bot_id, name, description, created_at');
  if (error) {
    const code = (error as { code?: string }).code;
    if (code === '23505') {
      return fail(`Ya existe un comando /${cleanName} en este bot. Elige otro nombre.`);
    }
    return fail(messageOf(error));
  }

  const rows = asArray<{
    id: string;
    bot_id: string;
    name: string;
    description: string;
    created_at: string;
  }>(data);
  if (rows.length === 0) return fail('No se pudo guardar el comando');
  const row = rows[0];
  return ok({
    id: row.id,
    botId: row.bot_id,
    name: row.name,
    description: row.description ?? '',
    createdAt: row.created_at,
  });
}

/** Borra un comando. La RLS solo deja borrar los de tus apps. */
export async function deleteBotCommand(id: string): Promise<DeveloperResult<{ id: string }>> {
  const client = await getClient();
  if (!client) return fail('Sin conexión con el servidor');
  if (!id) return fail('Comando no válido');
  const { data, error } = await client.from('nx_bot_commands').delete().eq('id', id).select('id');
  if (error) return fail(messageOf(error));
  const rows = asArray<{ id: string }>(data);
  if (rows.length === 0) return fail('No se pudo borrar el comando');
  return ok({ id: rows[0].id });
}

/** Lista las apps del usuario con su bot y los servidores donde está instalado. */
export async function listBotApps(): Promise<DeveloperResult<BotApp[]>> {
  const client = await getClient();
  if (!client) return fail('Sin conexión con el servidor');
  const account = getAccount();
  if (!account) return fail('Inicia sesión para ver tus aplicaciones');

  const { data: appRows, error: appsError } = await client
    .from('nx_bot_apps')
    .select('id, name, description, created_at, updated_at')
    .eq('owner_id', account.id)
    .order('created_at', { ascending: false });
  if (appsError) return fail(messageOf(appsError));

  const appData = asArray<{
    id: string;
    name: string;
    description: string | null;
    created_at: string;
    updated_at: string;
  }>(appRows);
  if (appData.length === 0) return ok([]);

  const appIds = appData.map((app) => app.id);
  const { data: botRows, error: botsError } = await client
    .from('nx_bots')
    .select('id, app_id, user_id, name, permissions, enabled, last_used_at')
    .in('app_id', appIds);
  if (botsError) return fail(messageOf(botsError));

  const botData = asArray<{
    id: string;
    app_id: string;
    user_id: string;
    name: string;
    permissions: string[] | null;
    enabled: boolean;
    last_used_at: string | null;
  }>(botRows);
  const botIds = botData.map((bot) => bot.id);

  const { data: instRows, error: instError } = botIds.length
    ? await client
        .from('nx_bot_installations')
        .select('bot_id, space_id, permissions, created_at')
        .in('bot_id', botIds)
    : { data: [], error: null };
  if (instError) return fail(messageOf(instError));

  const instData = asArray<{
    bot_id: string;
    space_id: string;
    permissions: string[] | null;
    created_at: string;
  }>(instRows);

  const spaceIds = Array.from(new Set(instData.map((inst) => inst.space_id)));
  const spaceNames = new Map<string, { name: string; icon: string }>();
  if (spaceIds.length > 0) {
    const { data: spaceRows } = await client
      .from('nx_spaces')
      .select('id, name, icon')
      .in('id', spaceIds);
    for (const space of asArray<{ id: string; name: string; icon: string | null }>(spaceRows)) {
      spaceNames.set(space.id, { name: space.name, icon: space.icon || 'S' });
    }
  }

  return ok(
    appData.map((app) => {
      const botRow = botData.find((bot) => bot.app_id === app.id);
      const bot: BotInfo | null = botRow
        ? {
            id: botRow.id,
            appId: botRow.app_id,
            userId: botRow.user_id,
            name: botRow.name,
            permissions: botRow.permissions ?? [],
            enabled: botRow.enabled,
            lastUsedAt: botRow.last_used_at,
          }
        : null;
      const installations: BotInstallation[] = botRow
        ? instData
            .filter((inst) => inst.bot_id === botRow.id)
            .map((inst) => {
              const known = spaceNames.get(inst.space_id);
              return {
                spaceId: inst.space_id,
                spaceName: known?.name ?? 'Servidor',
                spaceIcon: known?.icon ?? 'S',
                permissions: inst.permissions ?? [],
                createdAt: inst.created_at,
              };
            })
        : [];
      return {
        id: app.id,
        name: app.name,
        description: app.description,
        createdAt: app.created_at,
        updatedAt: app.updated_at,
        bot,
        installations,
      };
    }),
  );
}

/** Crea una app con su bot. El token solo vuelve en esta respuesta. */
export async function createBotApp(input: {
  name: string;
  botName?: string;
}): Promise<DeveloperResult<CreatedBot>> {
  const client = await getClient();
  if (!client) return fail('Sin conexión con el servidor');
  const name = input.name.trim();
  if (!name) return fail('Escribe un nombre para la aplicación');

  const { data, error } = await client.rpc('nx_bot_create_app', {
    p_name: name,
    p_bot_name: input.botName?.trim() || null,
  });
  if (error) return fail(messageOf(error));

  const row = (data ?? null) as {
    app_id?: string;
    bot_id?: string;
    user_id?: string;
    token?: string;
  } | null;
  if (!row?.app_id || !row.bot_id || !row.user_id || !row.token) {
    return fail('El servidor no devolvió los datos del bot');
  }
  return ok({ appId: row.app_id, botId: row.bot_id, userId: row.user_id, token: row.token });
}

/** Regenera el token del bot. El token anterior deja de funcionar y el nuevo vuelve una sola vez. */
export async function regenerateBotToken(
  botId: string,
): Promise<DeveloperResult<{ botId: string; token: string }>> {
  const client = await getClient();
  if (!client) return fail('Sin conexión con el servidor');
  if (!botId) return fail('Bot no válido');

  const { data, error } = await client.rpc('nx_bot_regenerate_token', {
    p_bot_id: botId,
  });
  if (error) return fail(messageOf(error));

  const row = (data ?? null) as { bot_id?: string; token?: string } | null;
  if (!row?.bot_id || !row.token) return fail('El servidor no devolvió el token nuevo');
  return ok({ botId: row.bot_id, token: row.token });
}

/** Guarda el nombre y la descripción de una app. La RLS exige ser el dueño. */
export async function updateBotApp(
  appId: string,
  input: BotAppUpdate,
): Promise<DeveloperResult<BotAppUpdate>> {
  const client = await getClient();
  if (!client) return fail('Sin conexión con el servidor');
  const name = input.name.trim();
  if (name.length < 1 || name.length > 80) {
    return fail('El nombre debe tener entre 1 y 80 caracteres');
  }
  const rawDescription = input.description?.trim() ?? '';
  if (rawDescription.length > 280) {
    return fail('La descripción no puede pasar de 280 caracteres');
  }
  const description = rawDescription || null;

  const { data, error } = await client
    .from('nx_bot_apps')
    .update({ name, description, updated_at: new Date().toISOString() })
    .eq('id', appId)
    .select('name, description');
  if (error) return fail(messageOf(error));
  const rows = asArray<{ name: string; description: string | null }>(data);
  if (rows.length === 0) return fail('No se pudo guardar la aplicación');
  return ok({ name: rows[0].name, description: rows[0].description });
}

/** Activa o desactiva un bot. Un bot desactivado no puede usar la API. */
export async function setBotEnabled(
  botId: string,
  enabled: boolean,
): Promise<DeveloperResult<{ botId: string; enabled: boolean }>> {
  const client = await getClient();
  if (!client) return fail('Sin conexión con el servidor');
  if (!botId) return fail('Bot no válido');
  const { data, error } = await client.rpc('nx_bot_set_enabled', {
    p_bot_id: botId,
    p_enabled: enabled,
  });
  if (error) return fail(messageOf(error));
  const row = (data ?? null) as { bot_id?: string; enabled?: boolean } | null;
  if (!row?.bot_id) return fail('El servidor no confirmó el cambio');
  return ok({ botId: row.bot_id, enabled: Boolean(row.enabled) });
}

/** Renombra el bot (y su perfil para el chat). */
export async function renameBot(
  botId: string,
  name: string,
): Promise<DeveloperResult<{ botId: string; name: string }>> {
  const client = await getClient();
  if (!client) return fail('Sin conexión con el servidor');
  const clean = name.trim();
  if (clean.length < 1 || clean.length > 80) {
    return fail('El nombre del bot debe tener entre 1 y 80 caracteres');
  }
  const { data, error } = await client.rpc('nx_bot_rename', {
    p_bot_id: botId,
    p_name: clean,
  });
  if (error) return fail(messageOf(error));
  const row = (data ?? null) as { bot_id?: string; name?: string } | null;
  if (!row?.bot_id || !row.name) return fail('El servidor no confirmó el nombre');
  return ok({ botId: row.bot_id, name: row.name });
}

/** Quita un bot de un servidor. */
export async function uninstallBotFromSpace(
  botId: string,
  spaceId: string,
): Promise<DeveloperResult<{ botId: string; spaceId: string }>> {
  const client = await getClient();
  if (!client) return fail('Sin conexión con el servidor');
  if (!botId || !spaceId) return fail('Elige un bot y un servidor');
  const { data, error } = await client.rpc('nx_bot_uninstall', {
    p_bot_id: botId,
    p_space_id: spaceId,
  });
  if (error) return fail(messageOf(error));
  const row = (data ?? null) as { bot_id?: string; space_id?: string } | null;
  if (!row?.bot_id || !row.space_id) return fail('El servidor no confirmó la retirada');
  return ok({ botId: row.bot_id, spaceId: row.space_id });
}

/** Prefijo y fecha del token activo, sin exponer la clave. */
export async function getBotTokenInfo(
  botId: string,
): Promise<DeveloperResult<{ prefix: string | null; createdAt: string | null }>> {
  const client = await getClient();
  if (!client) return fail('Sin conexión con el servidor');
  if (!botId) return fail('Bot no válido');
  const { data, error } = await client.rpc('nx_bot_token_info', { p_bot_id: botId });
  if (error) return fail(messageOf(error));
  const row = (data ?? null) as { prefix?: string | null; created_at?: string | null } | null;
  return ok({ prefix: row?.prefix ?? null, createdAt: row?.created_at ?? null });
}

/** Instala un bot en un servidor. El servidor comprueba que eres dueño o admin. */
export async function installBotOnSpace(
  botId: string,
  spaceId: string,
  permissions?: string[],
): Promise<DeveloperResult<{ spaceId: string; botId: string; permissions: string[] }>> {
  const client = await getClient();
  if (!client) return fail('Sin conexión con el servidor');
  if (!botId || !spaceId) return fail('Elige un bot y un servidor');
  if (permissions && permissions.length === 0) {
    return fail('Marca al menos un permiso para el bot');
  }

  const { data, error } = await client.rpc('nx_bot_install', {
    p_bot_id: botId,
    p_space_id: spaceId,
    p_permissions: permissions ?? null,
  });
  if (error) return fail(messageOf(error));

  const row = (data ?? null) as {
    space_id?: string;
    bot_id?: string;
    permissions?: string[] | null;
  } | null;
  if (!row?.space_id || !row.bot_id) return fail('El servidor no confirmó la instalación');
  return ok({
    spaceId: row.space_id,
    botId: row.bot_id,
    permissions: row.permissions ?? [],
  });
}

/** Servidores donde el usuario puede añadir bots (dueño o administrador). */
export async function listAdminSpaces(): Promise<DeveloperResult<AdminSpace[]>> {
  const client = await getClient();
  if (!client) return fail('Sin conexión con el servidor');
  const account = getAccount();
  if (!account) return fail('Inicia sesión para ver tus servidores');

  const [{ data: spaces, error: spacesError }, { data: memberships, error: membersError }] =
    await Promise.all([
      client.from('nx_spaces').select('id, name, icon, owner_id'),
      client.from('nx_members').select('space_id, role').eq('user_id', account.id),
    ]);
  if (spacesError) return fail(messageOf(spacesError));
  // Sin la lista de membresías propias no se puede saber dónde eres admin.
  if (membersError) return fail(messageOf(membersError));

  const adminIds = new Set(
    asArray<{ space_id: string; role: string }>(memberships)
      .filter((row) => row.role === 'owner' || row.role === 'admin')
      .map((row) => row.space_id),
  );

  const allowed = asArray<{
    id: string;
    name: string;
    icon: string | null;
    owner_id: string | null;
  }>(spaces)
    .filter((space) => space.owner_id === account.id || adminIds.has(space.id))
    .map((space) => ({
      id: space.id,
      name: space.name,
      icon: space.icon || 'S',
      ownerId: space.owner_id,
    }))
    .sort((a, b) => a.name.localeCompare(b.name));

  return ok(allowed);
}
