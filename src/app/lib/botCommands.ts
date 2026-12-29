/**
 * Comandos de barra disponibles en un servidor.
 *
 * Se leen de los bots instalados en el espacio. La RLS solo devuelve los
 * comandos de bots instalados donde la persona es miembro (y los de sus
 * propias apps), así que aquí basta con filtrar por los bots del servidor.
 * Si dos bots registran el mismo nombre, se muestra una sola vez.
 */
import { getClient } from './supabaseClient';

export interface SpaceCommand {
  id: string;
  botId: string;
  name: string;
  description: string;
}

/** Comandos de los bots instalados en el espacio. Nunca lanza error. */
export async function listSpaceCommands(spaceId: string): Promise<SpaceCommand[]> {
  if (!spaceId) return [];
  const client = await getClient();
  if (!client) return [];

  const { data: instRows, error: instError } = await client
    .from('nx_bot_installations')
    .select('bot_id')
    .eq('space_id', spaceId);
  if (instError) return [];

  const rows = Array.isArray(instRows) ? (instRows as { bot_id: string }[]) : [];
  const botIds = Array.from(new Set(rows.map((row) => row.bot_id).filter(Boolean)));
  if (botIds.length === 0) return [];

  const { data: cmdRows, error: cmdError } = await client
    .from('nx_bot_commands')
    .select('id, bot_id, name, description')
    .in('bot_id', botIds)
    .order('name', { ascending: true });
  if (cmdError) return [];

  const seen = new Set<string>();
  const commands: SpaceCommand[] = [];
  const list = Array.isArray(cmdRows)
    ? (cmdRows as { id: string; bot_id: string; name: string; description: string | null }[])
    : [];
  for (const row of list) {
    if (!row?.name || seen.has(row.name)) continue;
    seen.add(row.name);
    commands.push({
      id: row.id,
      botId: row.bot_id,
      name: row.name,
      description: row.description ?? '',
    });
  }
  return commands;
}

/**
 * Comandos que encajan con lo escrito en el compositor.
 *
 * Solo hay sugerencias mientras se escribe el nombre: «/», «/so»… En cuanto
 * hay un espacio (los argumentos ya empezaron) la lista se cierra.
 */
export function matchCommands(commands: SpaceCommand[], draft: string): SpaceCommand[] {
  if (!draft.startsWith('/')) return [];
  const query = draft.slice(1);
  if (/\s/.test(query)) return [];
  const lower = query.toLowerCase();
  return commands.filter((cmd) => cmd.name.startsWith(lower));
}
