/**
 * Backend real de la capa gamer: grupos (LFG), torneos y dominios bloqueados.
 *
 * Antes LFG y Torneos solo cambiaban el estado del navegador: publicabas un
 * grupo y nadie más lo veía, y al cambiar de dispositivo desaparecía. Las
 * tablas `nx_lfg_posts`, `nx_lfg_members`, `nx_tournaments`, `nx_teams` y
 * `nx_matches` ya existían; aquí se usan de verdad.
 */
import type { LfgMember, LfgPost, Match, Region, Tournament } from '../types/social';
import { getClient } from './supabaseClient';
import type { BackendResult } from './backend';

const ok = <T>(data: T): BackendResult<T> => ({ ok: true, data });
const fail = (error: string): BackendResult<never> => ({ ok: false, error });

function messageOf(error: unknown): string {
  if (error && typeof error === 'object' && 'message' in error) {
    return String((error as { message: unknown }).message);
  }
  return 'No se pudo conectar con el servidor';
}

/* -------------------------------------------------------------------------- */
/* Dominios bloqueados                                                        */
/* -------------------------------------------------------------------------- */

export async function fetchBlockedDomains(): Promise<BackendResult<string[]>> {
  const client = await getClient();
  if (!client) return fail('Modo local');
  const { data, error } = await client.from('nx_blocked_links').select('domain');
  if (error) return fail(messageOf(error));
  return ok(((data ?? []) as { domain: string }[]).map((row) => row.domain));
}

/* -------------------------------------------------------------------------- */
/* LFG                                                                        */
/* -------------------------------------------------------------------------- */

interface LfgRow {
  id: string;
  author_id: string;
  author_name: string | null;
  author_handle: string | null;
  author_accent: string | null;
  game: string;
  region: Region;
  rank: string | null;
  roles_needed: string[] | null;
  slots: number;
  filled: number;
  note: string | null;
  starts_at: string;
  created_at: string;
  status: string;
  nx_lfg_members?: { user_id: string; name: string | null; handle: string | null; accent: string | null }[];
}

function mapLfg(row: LfgRow, meId: string | null): LfgPost {
  const members: LfgMember[] = (row.nx_lfg_members ?? []).map((m) => ({
    userId: m.user_id,
    name: m.name ?? 'Jugador',
    handle: m.handle ?? '',
    accent: m.accent ?? '#7C3AED',
  }));
  return {
    id: row.id,
    authorId: row.author_id,
    authorName: row.author_name ?? 'Jugador',
    authorHandle: row.author_handle ?? '',
    authorAccent: row.author_accent ?? '#7C3AED',
    game: row.game,
    region: row.region,
    rank: row.rank ?? '',
    rolesNeeded: row.roles_needed ?? [],
    slots: row.slots,
    filled: row.filled,
    note: row.note ?? '',
    startsAt: new Date(row.starts_at).getTime(),
    createdAt: new Date(row.created_at).getTime(),
    members,
    status: row.status === 'full' ? 'full' : row.status === 'closed' ? 'closed' : 'open',
    mine: meId != null && row.author_id === meId,
  };
}

const LFG_SELECT =
  'id, author_id, author_name, author_handle, author_accent, game, region, rank, roles_needed, slots, filled, note, starts_at, created_at, status, nx_lfg_members(user_id, name, handle, accent)';

/** Grupos abiertos y completos que no hayan caducado. */
export async function fetchLfgPosts(
  meId: string | null,
  limit = 100,
): Promise<BackendResult<LfgPost[]>> {
  const client = await getClient();
  if (!client) return fail('Modo local');
  const { data, error } = await client
    .from('nx_lfg_posts')
    .select(LFG_SELECT)
    .in('status', ['open', 'full'])
    .gte('expires_at', new Date().toISOString())
    .order('created_at', { ascending: false })
    .limit(limit);
  if (error) return fail(messageOf(error));
  return ok(((data ?? []) as unknown as LfgRow[]).map((row) => mapLfg(row, meId)));
}

export async function createLfgPostRemote(input: {
  authorId: string;
  authorName: string;
  authorHandle: string;
  authorAccent: string;
  game: string;
  region: Region;
  rank: string;
  rolesNeeded: string[];
  slots: number;
  note: string;
  startsAt: number;
}): Promise<BackendResult<LfgPost>> {
  const client = await getClient();
  if (!client) return fail('Modo local');
  const expiresAt = new Date(Math.max(input.startsAt, Date.now()) + 2 * 3600_000).toISOString();
  const { data, error } = await client
    .from('nx_lfg_posts')
    .insert({
      author_id: input.authorId,
      author_name: input.authorName,
      author_handle: input.authorHandle,
      author_accent: input.authorAccent,
      game: input.game,
      region: input.region,
      rank: input.rank || null,
      roles_needed: input.rolesNeeded,
      slots: input.slots,
      note: input.note || null,
      starts_at: new Date(input.startsAt).toISOString(),
      expires_at: expiresAt,
      status: 'open',
      filled: 0,
    })
    .select('id, author_id, author_name, author_handle, author_accent, game, region, rank, roles_needed, slots, filled, note, starts_at, created_at, status')
    .single();
  if (error) return fail(messageOf(error));

  // El autor entra como primer miembro. El trigger de la base sube `filled`.
  const member = await joinLfgPostRemote(data.id as string, {
    userId: input.authorId,
    name: input.authorName,
    handle: input.authorHandle,
    accent: input.authorAccent,
  });
  if (!member.ok) {
    return ok({ ...mapLfg(data as unknown as LfgRow, input.authorId), members: [], filled: 0 });
  }
  const { data: fresh } = await client
    .from('nx_lfg_posts')
    .select(LFG_SELECT)
    .eq('id', data.id as string)
    .maybeSingle();
  return ok(mapLfg((fresh ?? data) as unknown as LfgRow, input.authorId));
}

export async function joinLfgPostRemote(
  postId: string,
  me: { userId: string; name: string; handle: string; accent: string },
): Promise<BackendResult<void>> {
  const client = await getClient();
  if (!client) return fail('Modo local');
  const { error } = await client.from('nx_lfg_members').insert({
    post_id: postId,
    user_id: me.userId,
    name: me.name,
    handle: me.handle,
    accent: me.accent,
  });
  return error ? fail(messageOf(error)) : ok(undefined);
}

export async function leaveLfgPostRemote(postId: string, userId: string): Promise<BackendResult<void>> {
  const client = await getClient();
  if (!client) return fail('Modo local');
  const { error } = await client
    .from('nx_lfg_members')
    .delete()
    .eq('post_id', postId)
    .eq('user_id', userId);
  return error ? fail(messageOf(error)) : ok(undefined);
}

export async function closeLfgPostRemote(postId: string): Promise<BackendResult<void>> {
  const client = await getClient();
  if (!client) return fail('Modo local');
  const { error } = await client.from('nx_lfg_posts').update({ status: 'closed' }).eq('id', postId);
  return error ? fail(messageOf(error)) : ok(undefined);
}

export async function deleteLfgPostRemote(postId: string): Promise<BackendResult<void>> {
  const client = await getClient();
  if (!client) return fail('Modo local');
  const { error } = await client.from('nx_lfg_posts').delete().eq('id', postId);
  return error ? fail(messageOf(error)) : ok(undefined);
}

/* -------------------------------------------------------------------------- */
/* Torneos                                                                    */
/* -------------------------------------------------------------------------- */

interface TournamentRow {
  id: string;
  name: string;
  game: string;
  format: Tournament['format'];
  team_size: number;
  max_teams: number;
  starts_at: string | null;
  status: string;
  prize: string | null;
  created_by: string;
  created_at: string;
}

interface TeamRow {
  id: string;
  tournament_id: string;
  name: string;
  seed: number | null;
  captain_id: string | null;
}

interface MatchRow {
  id: string;
  tournament_id: string;
  round: number;
  slot: number;
  team_a: string | null;
  team_b: string | null;
  score_a: number | null;
  score_b: number | null;
  scheduled_at: string | null;
  status: Match['status'];
}

const TEAM_ACCENTS = ['#7C3AED', '#9D6BFF', '#F5B324', '#A3F51E', '#FF4655'];

function mapTournament(row: TournamentRow, teams: TeamRow[], matches: MatchRow[], meId: string | null): Tournament {
  const mine = meId != null && row.created_by === meId;
  return {
    id: row.id,
    name: row.name,
    game: row.game,
    format: row.format,
    teamSize: row.team_size,
    maxTeams: row.max_teams,
    teams: teams.map((t, index) => ({
      id: t.id,
      name: t.name,
      seed: t.seed ?? index + 1,
      // No hay tabla de jugadores por equipo: la lista queda vacía en vez de
      // inventar nombres.
      players: [],
      accent: TEAM_ACCENTS[index % TEAM_ACCENTS.length],
    })),
    matches: matches
      .slice()
      .sort((a, b) => a.round - b.round || a.slot - b.slot)
      .map((m) => ({
        id: m.id,
        round: m.round,
        slot: m.slot,
        teamAId: m.team_a,
        teamBId: m.team_b,
        scoreA: m.score_a,
        scoreB: m.score_b,
        status: m.status,
        scheduledAt: m.scheduled_at ? new Date(m.scheduled_at).getTime() : null,
      })),
    startsAt: row.starts_at ? new Date(row.starts_at).getTime() : row.created_at ? new Date(row.created_at).getTime() : Date.now(),
    status: ['draft', 'open', 'running', 'finished'].includes(row.status)
      ? (row.status as Tournament['status'])
      : 'open',
    prize: row.prize ?? '',
    mine,
  };
}

export async function fetchTournaments(meId: string | null): Promise<BackendResult<Tournament[]>> {
  const client = await getClient();
  if (!client) return fail('Modo local');
  const [tournamentsRes, teamsRes, matchesRes] = await Promise.all([
    client
      .from('nx_tournaments')
      .select('id, name, game, format, team_size, max_teams, starts_at, status, prize, created_by, created_at')
      .order('created_at', { ascending: false })
      .limit(50),
    client.from('nx_teams').select('id, tournament_id, name, seed, captain_id').order('seed', { ascending: true }),
    client
      .from('nx_matches')
      .select('id, tournament_id, round, slot, team_a, team_b, score_a, score_b, scheduled_at, status')
      .order('round', { ascending: true }),
  ]);
  if (tournamentsRes.error) return fail(messageOf(tournamentsRes.error));
  if (teamsRes.error) return fail(messageOf(teamsRes.error));
  if (matchesRes.error) return fail(messageOf(matchesRes.error));

  const teams = (teamsRes.data ?? []) as TeamRow[];
  const matches = (matchesRes.data ?? []) as MatchRow[];
  return ok(
    ((tournamentsRes.data ?? []) as TournamentRow[]).map((row) =>
      mapTournament(
        row,
        teams.filter((t) => t.tournament_id === row.id),
        matches.filter((m) => m.tournament_id === row.id),
        meId,
      ),
    ),
  );
}

export async function createTournamentRemote(input: {
  createdBy: string;
  name: string;
  game: string;
  format: Tournament['format'];
  teamSize: number;
  maxTeams: number;
  startsAt: number;
  prize: string;
}): Promise<BackendResult<Tournament>> {
  const client = await getClient();
  if (!client) return fail('Modo local');
  const { data, error } = await client
    .from('nx_tournaments')
    .insert({
      created_by: input.createdBy,
      name: input.name,
      game: input.game,
      format: input.format,
      team_size: input.teamSize,
      max_teams: input.maxTeams,
      starts_at: new Date(input.startsAt).toISOString(),
      status: 'open',
      prize: input.prize,
    })
    .select('id, name, game, format, team_size, max_teams, starts_at, status, prize, created_by, created_at')
    .single();
  if (error) return fail(messageOf(error));
  return ok(mapTournament(data as TournamentRow, [], [], input.createdBy));
}

export async function addTeamRemote(input: {
  tournamentId: string;
  name: string;
  seed: number;
  captainId: string;
}): Promise<BackendResult<{ id: string; name: string; seed: number }>> {
  const client = await getClient();
  if (!client) return fail('Modo local');
  const { data, error } = await client
    .from('nx_teams')
    .insert({
      tournament_id: input.tournamentId,
      name: input.name,
      seed: input.seed,
      captain_id: input.captainId,
    })
    .select('id, name, seed')
    .single();
  if (error) return fail(messageOf(error));
  const row = data as { id: string; name: string; seed: number | null };
  return ok({ id: row.id, name: row.name, seed: row.seed ?? input.seed });
}

export async function removeTeamRemote(teamId: string): Promise<BackendResult<void>> {
  const client = await getClient();
  if (!client) return fail('Modo local');
  const { error } = await client.from('nx_teams').delete().eq('id', teamId);
  return error ? fail(messageOf(error)) : ok(undefined);
}

/**
 * Guarda el bracket completo: borra los partidos anteriores del torneo y
 * escribe los nuevos. Es una sola operación pequeña (como mucho 15 filas).
 */
export async function saveBracketRemote(input: {
  tournamentId: string;
  status: Tournament['status'];
  matches: Match[];
}): Promise<BackendResult<Match[]>> {
  const client = await getClient();
  if (!client) return fail('Modo local');

  const cleared = await client.from('nx_matches').delete().eq('tournament_id', input.tournamentId);
  if (cleared.error) return fail(messageOf(cleared.error));

  const rows = input.matches.map((m) => ({
    tournament_id: input.tournamentId,
    round: m.round,
    slot: m.slot,
    team_a: m.teamAId,
    team_b: m.teamBId,
    score_a: m.scoreA,
    score_b: m.scoreB,
    scheduled_at: m.scheduledAt ? new Date(m.scheduledAt).toISOString() : null,
    status: m.status,
  }));
  const inserted = rows.length
    ? await client
        .from('nx_matches')
        .insert(rows)
        .select('id, tournament_id, round, slot, team_a, team_b, score_a, score_b, scheduled_at, status')
    : { data: [], error: null };
  if (inserted.error) return fail(messageOf(inserted.error));

  const updated = await client
    .from('nx_tournaments')
    .update({ status: input.status === 'finished' ? 'finished' : 'running' })
    .eq('id', input.tournamentId);
  if (updated.error) return fail(messageOf(updated.error));

  const saved = ((inserted.data ?? []) as MatchRow[]).map((m) => ({
    id: m.id,
    round: m.round,
    slot: m.slot,
    teamAId: m.team_a,
    teamBId: m.team_b,
    scoreA: m.score_a,
    scoreB: m.score_b,
    status: m.status,
    scheduledAt: m.scheduled_at ? new Date(m.scheduled_at).getTime() : null,
  }));
  return ok(saved);
}

export async function deleteTournamentRemote(tournamentId: string): Promise<BackendResult<void>> {
  const client = await getClient();
  if (!client) return fail('Modo local');
  const { error } = await client.from('nx_tournaments').delete().eq('id', tournamentId);
  return error ? fail(messageOf(error)) : ok(undefined);
}
