/**
 * Exportar mis datos en JSON.
 *
 * Ni Discord ni otras apps de chat dejan sacar lo tuyo. Aquí se genera un
 * archivo con tu perfil y los espacios de los que eres dueño: canales y
 * mensajes. Con sesión se lee de Supabase (lo real); sin sesión, de lo que
 * hay en este navegador. Nunca se inventa contenido.
 */
import type { AppState } from '../types';
import { currentSession } from './backend';
import { getClient } from './supabaseClient';

export interface ExportMessage {
  id: string;
  authorId: string;
  authorName: string;
  content: string;
  createdAt: string;
  editedAt: string | null;
  replyToId: string | null;
}

export interface ExportChannel {
  id: string;
  name: string;
  kind: 'text' | 'voice';
  topic: string | null;
  category: string | null;
  messages: ExportMessage[];
}

export interface ExportSpace {
  id: string;
  name: string;
  slug: string | null;
  description: string | null;
  channels: ExportChannel[];
}

export interface DataExport {
  format: 'ryvak-export';
  version: 1;
  exportedAt: string;
  /** `server`: leído de Supabase. `local`: solo este navegador. */
  mode: 'server' | 'local';
  account: { id: string; email: string | null; displayName: string; handle: string } | null;
  profile: {
    displayName: string;
    handle: string;
    avatarUrl: string | null;
    bannerUrl: string | null;
    createdAt: string | null;
  } | null;
  spaces: ExportSpace[];
  /** `true` si se alcanzó el tope de mensajes y el archivo no está completo. */
  truncated: boolean;
}

/** Tope de mensajes para que un espacio enorme no cuelgue la pestaña. */
export const EXPORT_MESSAGE_LIMIT = 5000;

const iso = (ms: number) => new Date(ms).toISOString();

/** Exporta lo que hay en memoria (modo local, sin sesión). */
export function buildLocalExport(state: AppState, now = Date.now()): DataExport {
  const spaces: ExportSpace[] = state.servers.map((server) => ({
    id: server.id,
    name: server.name,
    slug: null,
    description: server.description ?? null,
    channels: server.channels.map((channel) => ({
      id: channel.id,
      name: channel.name,
      kind: channel.type,
      topic: channel.topic ?? null,
      category: channel.category ?? null,
      messages: (state.messages[channel.id] ?? []).map((m) => ({
        id: m.id,
        authorId: m.authorId,
        authorName: state.users[m.authorId]?.name ?? (m.authorId === 'me' ? state.profile.name : 'Jugador'),
        content: m.content,
        createdAt: iso(m.createdAt),
        editedAt: m.editedAt ? iso(m.editedAt) : null,
        replyToId: m.replyTo?.id ?? null,
      })),
    })),
  }));

  return {
    format: 'ryvak-export',
    version: 1,
    exportedAt: new Date(now).toISOString(),
    mode: 'local',
    account: null,
    profile: {
      displayName: state.profile.name,
      handle: state.profile.handle,
      avatarUrl: state.profile.avatar,
      bannerUrl: state.profile.banner,
      createdAt: null,
    },
    spaces,
    truncated: false,
  };
}

export type ExportResult = { ok: true; data: DataExport } | { ok: false; error: string };

function messageOf(error: unknown): string {
  if (error && typeof error === 'object' && 'message' in error) {
    return String((error as { message: unknown }).message);
  }
  return 'No se pudo leer el servidor';
}

/**
 * Lee de Supabase el perfil y los espacios donde eres dueño.
 *
 * Devuelve `null` si no hay sesión: quien llama decide exportar en local.
 */
export async function buildServerExport(now = Date.now()): Promise<ExportResult | null> {
  const session = await currentSession();
  if (!session) return null;
  const client = await getClient();
  if (!client) return null;

  const [profileRes, spacesRes] = await Promise.all([
    client
      .from('nx_profiles')
      .select('display_name, handle, avatar_url, banner_url, created_at')
      .eq('id', session.id)
      .maybeSingle(),
    client
      .from('nx_spaces')
      .select('id, name, slug, description, created_at')
      .eq('owner_id', session.id)
      .order('created_at', { ascending: true }),
  ]);

  if (spacesRes.error) return { ok: false, error: messageOf(spacesRes.error) };
  const spaceRows = (spacesRes.data ?? []) as {
    id: string;
    name: string;
    slug: string | null;
    description: string | null;
  }[];

  const profileRow = profileRes.error
    ? null
    : (profileRes.data as {
        display_name: string | null;
        handle: string | null;
        avatar_url: string | null;
        banner_url: string | null;
        created_at: string | null;
      } | null);

  const channelRows: {
    id: string;
    space_id: string;
    name: string;
    kind: 'text' | 'voice';
    topic: string | null;
    category: string | null;
  }[] = [];
  let messageRows: {
    id: string;
    conversation_id: string;
    author_id: string;
    author_name: string | null;
    content: string;
    created_at: string;
    edited_at: string | null;
    reply_to?: string | null;
  }[] = [];
  let truncated = false;

  if (spaceRows.length > 0) {
    const ids = spaceRows.map((s) => s.id);
    const channelsRes = await client
      .from('nx_channels')
      .select('id, space_id, name, kind, topic, category')
      .in('space_id', ids)
      .order('position', { ascending: true });
    if (channelsRes.error) return { ok: false, error: messageOf(channelsRes.error) };
    channelRows.push(...((channelsRes.data ?? []) as typeof channelRows));

    const baseMessages = 'id, conversation_id, author_id, author_name, content, created_at, edited_at';
    const runMessages = (columns: string) =>
      client
        .from('nx_messages')
        .select(columns)
        .in('space_id', ids)
        .order('created_at', { ascending: true })
        .limit(EXPORT_MESSAGE_LIMIT);
    let messagesRes = await runMessages(`${baseMessages}, reply_to`);
    // 42703 = la columna `reply_to` aún no existe en esta base: se exporta sin
    // citas en vez de dejar la descarga rota.
    if (messagesRes.error && (messagesRes.error as { code?: string }).code === '42703') {
      messagesRes = await runMessages(baseMessages);
    }
    if (messagesRes.error) return { ok: false, error: messageOf(messagesRes.error) };
    messageRows = (messagesRes.data ?? []) as unknown as typeof messageRows;
    truncated = messageRows.length >= EXPORT_MESSAGE_LIMIT;
  }

  const spaces: ExportSpace[] = spaceRows.map((space) => ({
    id: space.id,
    name: space.name,
    slug: space.slug,
    description: space.description,
    channels: channelRows
      .filter((c) => c.space_id === space.id)
      .map((channel) => ({
        id: channel.id,
        name: channel.name,
        kind: channel.kind,
        topic: channel.topic,
        category: channel.category,
        messages: messageRows
          .filter((m) => m.conversation_id === channel.id)
          .map((m) => ({
            id: m.id,
            authorId: m.author_id,
            authorName: m.author_name ?? 'Jugador',
            content: m.content,
            createdAt: m.created_at,
            editedAt: m.edited_at,
            replyToId: m.reply_to ?? null,
          })),
      })),
  }));

  return {
    ok: true,
    data: {
      format: 'ryvak-export',
      version: 1,
      exportedAt: new Date(now).toISOString(),
      mode: 'server',
      account: {
        id: session.id,
        email: session.email,
        displayName: session.displayName,
        handle: session.handle,
      },
      profile: profileRow
        ? {
            displayName: profileRow.display_name ?? session.displayName,
            handle: profileRow.handle ?? session.handle,
            avatarUrl: profileRow.avatar_url,
            bannerUrl: profileRow.banner_url,
            createdAt: profileRow.created_at,
          }
        : null,
      spaces,
      truncated,
    },
  };
}

/** Descarga un JSON en el navegador. */
export function downloadJson(data: unknown, filename: string): void {
  const blob = new Blob([JSON.stringify(data, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = filename;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

/** Nombre del archivo con la fecha del día. */
export function exportFilename(now = Date.now()): string {
  const day = new Date(now).toISOString().slice(0, 10);
  return `ryvak-datos-${day}.json`;
}
