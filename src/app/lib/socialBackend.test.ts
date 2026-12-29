import { describe, expect, it, vi } from 'vitest';
import type { Match } from '../types/social';

/**
 * Pruebas del backend gamer contra un cliente Supabase falso.
 *
 * Lo que se fija: cada operación habla con la tabla correcta, manda las
 * columnas que espera la base y traduce las filas al modelo de la interfaz
 * (fechas en milisegundos, `mine`, miembros, equipos y partidos del torneo).
 */

interface Op {
  type: string;
  args: unknown[];
}
interface Call {
  table: string;
  ops: Op[];
}
type Reply = { data?: unknown; error?: { message: string } | null };
type Responder = (call: Call) => Reply;

const state = vi.hoisted(() => ({ client: null as unknown as { from: (table: string) => unknown } | null }));

vi.mock('./supabaseClient', () => ({
  getClient: async () => state.client,
}));

import {
  addTeamRemote,
  closeLfgPostRemote,
  createLfgPostRemote,
  createTournamentRemote,
  deleteLfgPostRemote,
  deleteTournamentRemote,
  fetchBlockedDomains,
  fetchLfgPosts,
  fetchTournaments,
  joinLfgPostRemote,
  leaveLfgPostRemote,
  removeTeamRemote,
  saveBracketRemote,
} from './socialBackend';

function fakeClient(respond: Responder): Call[] {
  const calls: Call[] = [];
  state.client = {
    from(table: string) {
      const call: Call = { table, ops: [] };
      calls.push(call);
      const builder: Record<string, unknown> = {};
      for (const type of [
        'select',
        'insert',
        'update',
        'delete',
        'upsert',
        'eq',
        'in',
        'gte',
        'order',
        'limit',
        'single',
        'maybeSingle',
      ]) {
        builder[type] = (...args: unknown[]) => {
          call.ops.push({ type, args });
          return builder;
        };
      }
      builder.then = (onOk: (value: Reply) => unknown, onErr: (e: unknown) => unknown) =>
        Promise.resolve()
          .then(() => respond(call))
          .then(onOk, onErr);
      return builder;
    },
  };
  return calls;
}

function opsOf(call: Call, type: string): Op[] {
  return call.ops.filter((o) => o.type === type);
}
function firstArg(call: Call, type: string): unknown {
  return opsOf(call, type)[0]?.args[0];
}

const lfgRow = {
  id: 'p-remoto',
  author_id: 'u-autor',
  author_name: 'Ana',
  author_handle: 'ana',
  author_accent: '#7C3AED',
  game: 'valorant',
  region: 'latam',
  rank: 'Oro 2',
  roles_needed: ['IGL'],
  slots: 5,
  filled: 2,
  note: 'Ranked',
  starts_at: '2026-12-28T10:00:00.000Z',
  created_at: '2026-12-28T09:00:00.000Z',
  status: 'open',
  nx_lfg_members: [
    { user_id: 'u-autor', name: 'Ana', handle: 'ana', accent: '#7C3AED' },
    { user_id: 'u-yo', name: 'Yo', handle: 'yo', accent: '#A3F51E' },
  ],
};

describe('socialBackend: sin servidor', () => {
  it('cada función devuelve error en vez de romper', async () => {
    state.client = null;
    expect((await fetchBlockedDomains()).ok).toBe(false);
    expect((await fetchLfgPosts('u-yo')).ok).toBe(false);
    expect((await fetchTournaments('u-yo')).ok).toBe(false);
    const created = await createLfgPostRemote({
      authorId: 'u-yo',
      authorName: 'Yo',
      authorHandle: 'yo',
      authorAccent: '#A3F51E',
      game: 'valorant',
      region: 'latam',
      rank: '',
      rolesNeeded: [],
      slots: 5,
      note: '',
      startsAt: Date.now(),
    });
    expect(created).toEqual({ ok: false, error: 'Modo local' });
  });
});

describe('socialBackend: dominios bloqueados', () => {
  it('lee la lista real de nx_blocked_links', async () => {
    const calls = fakeClient(() => ({ data: [{ domain: 'discord-nitro.gift' }, { domain: 'free-robux.net' }] }));
    const res = await fetchBlockedDomains();
    expect(res).toEqual({ ok: true, data: ['discord-nitro.gift', 'free-robux.net'] });
    expect(calls[0].table).toBe('nx_blocked_links');
    expect(firstArg(calls[0], 'select')).toBe('domain');
  });

  it('propaga el mensaje de error de la base', async () => {
    fakeClient(() => ({ error: { message: 'permiso denegado' } }));
    expect(await fetchBlockedDomains()).toEqual({ ok: false, error: 'permiso denegado' });
  });
});

describe('socialBackend: grupos LFG', () => {
  it('trae los grupos vigentes y los mapea con sus miembros', async () => {
    const calls = fakeClient(() => ({ data: [lfgRow] }));
    const res = await fetchLfgPosts('u-yo');
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(calls[0].table).toBe('nx_lfg_posts');
    expect(opsOf(calls[0], 'in')[0].args).toEqual(['status', ['open', 'full']]);
    expect(opsOf(calls[0], 'gte')[0].args[0]).toBe('expires_at');
    const post = res.data[0];
    expect(post.id).toBe('p-remoto');
    expect(post.game).toBe('valorant');
    expect(post.startsAt).toBe(Date.parse('2026-12-28T10:00:00.000Z'));
    expect(post.members).toHaveLength(2);
    // El autor no soy yo: no se marca como propio.
    expect(post.mine).toBe(false);
    expect(post.note).toBe('Ranked');
  });

  it('marca como propios los grupos que publiqué yo', async () => {
    fakeClient(() => ({ data: [{ ...lfgRow, author_id: 'u-yo' }] }));
    const res = await fetchLfgPosts('u-yo');
    if (!res.ok) throw new Error('esperaba ok');
    expect(res.data[0].mine).toBe(true);
  });

  it('al publicar, inserta el grupo con los datos del autor y me añade como miembro', async () => {
    const calls = fakeClient((call) => {
      if (call.ops[0].type === 'insert' && call.ops[0].args[0] && 'game' in (call.ops[0].args[0] as object)) {
        return { data: { ...lfgRow, filled: 0, nx_lfg_members: undefined }, error: null };
      }
      if (call.table === 'nx_lfg_members') return { data: null, error: null };
      return { data: { ...lfgRow, author_id: 'u-yo', filled: 1 }, error: null };
    });

    // Fecha futura respecto al día en que se ejecuta la prueba: con una fecha
    // fija, el grupo caduca antes de crearse y la prueba falla con el tiempo.
    const startMs = Date.now() + 24 * 3600_000;
    const res = await createLfgPostRemote({
      authorId: 'u-yo',
      authorName: 'Yo',
      authorHandle: 'yo',
      authorAccent: '#A3F51E',
      game: 'valorant',
      region: 'latam',
      rank: 'Oro 2',
      rolesNeeded: ['IGL'],
      slots: 5,
      note: 'Ranked',
      startsAt: startMs,
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.data.filled).toBe(1);
    expect(res.data.mine).toBe(true);

    const postInsert = calls.find((c) => c.table === 'nx_lfg_posts')!;
    const row = postInsert.ops.find((o) => o.type === 'insert')!.args[0] as Record<string, unknown>;
    expect(row.author_id).toBe('u-yo');
    expect(row.author_name).toBe('Yo');
    expect(row.author_handle).toBe('yo');
    expect(row.author_accent).toBe('#A3F51E');
    expect(row.game).toBe('valorant');
    expect(row.roles_needed).toEqual(['IGL']);
    expect(row.status).toBe('open');
    expect(row.filled).toBe(0);
    // Caduca dos horas después de la hora de inicio.
    expect(row.expires_at).toBe(new Date(startMs + 2 * 3600_000).toISOString());

    const memberInsert = calls.find((c) => c.table === 'nx_lfg_members')!;
    expect(memberInsert.ops.find((o) => o.type === 'insert')!.args[0]).toEqual({
      post_id: 'p-remoto',
      user_id: 'u-yo',
      name: 'Yo',
      handle: 'yo',
      accent: '#A3F51E',
    });
  });

  it('unirse, salir, cerrar y borrar usan las tablas y filtros correctos', async () => {
    const calls = fakeClient(() => ({ data: null, error: null }));
    expect(
      (
        await joinLfgPostRemote('p-1', {
          userId: 'u-yo',
          name: 'Yo',
          handle: 'yo',
          accent: '#A3F51E',
        })
      ).ok,
    ).toBe(true);
    expect(calls[0].table).toBe('nx_lfg_members');
    expect(firstArg(calls[0], 'insert')).toEqual({
      post_id: 'p-1',
      user_id: 'u-yo',
      name: 'Yo',
      handle: 'yo',
      accent: '#A3F51E',
    });

    expect((await leaveLfgPostRemote('p-1', 'u-yo')).ok).toBe(true);
    expect(calls[1].table).toBe('nx_lfg_members');
    expect(opsOf(calls[1], 'delete')).toHaveLength(1);
    expect(opsOf(calls[1], 'eq').map((o) => o.args)).toEqual([
      ['post_id', 'p-1'],
      ['user_id', 'u-yo'],
    ]);

    expect((await closeLfgPostRemote('p-1')).ok).toBe(true);
    expect(calls[2].table).toBe('nx_lfg_posts');
    expect(firstArg(calls[2], 'update')).toEqual({ status: 'closed' });
    expect(opsOf(calls[2], 'eq')[0].args).toEqual(['id', 'p-1']);

    expect((await deleteLfgPostRemote('p-1')).ok).toBe(true);
    expect(calls[3].table).toBe('nx_lfg_posts');
    expect(opsOf(calls[3], 'delete')).toHaveLength(1);
    expect(opsOf(calls[3], 'eq')[0].args).toEqual(['id', 'p-1']);
  });

  it('si la base rechaza unirse, lo dice', async () => {
    fakeClient(() => ({ error: { message: 'violates row-level security policy' } }));
    const res = await joinLfgPostRemote('p-1', { userId: 'u-yo', name: 'Yo', handle: 'yo', accent: '#fff' });
    expect(res).toEqual({ ok: false, error: 'violates row-level security policy' });
  });
});

describe('socialBackend: torneos', () => {
  const trn = {
    id: 't-1',
    name: 'Copa',
    game: 'valorant',
    format: 'single_elim',
    team_size: 5,
    max_teams: 8,
    starts_at: '2026-12-28T18:00:00.000Z',
    status: 'open',
    prize: '50 USD',
    created_by: 'u-yo',
    created_at: '2026-12-28T09:00:00.000Z',
  };

  it('trae torneos con sus equipos y partidos ya ordenados', async () => {
    const calls = fakeClient((call) => {
      if (call.table === 'nx_tournaments') return { data: [trn] };
      if (call.table === 'nx_teams') {
        return {
          data: [
            { id: 'team-a', tournament_id: 't-1', name: 'Alfa', seed: 1, captain_id: 'u-yo' },
            { id: 'team-b', tournament_id: 't-1', name: 'Beta', seed: 2, captain_id: null },
            { id: 'team-otro', tournament_id: 't-2', name: 'Ajeno', seed: 1, captain_id: null },
          ],
        };
      }
      return {
        data: [
          {
            id: 'm-2',
            tournament_id: 't-1',
            round: 2,
            slot: 1,
            team_a: null,
            team_b: null,
            score_a: null,
            score_b: null,
            scheduled_at: null,
            status: 'pending',
          },
          {
            id: 'm-1',
            tournament_id: 't-1',
            round: 1,
            slot: 1,
            team_a: 'team-a',
            team_b: 'team-b',
            score_a: 2,
            score_b: 1,
            scheduled_at: '2026-12-28T18:30:00.000Z',
            status: 'done',
          },
        ],
      };
    });

    const res = await fetchTournaments('u-yo');
    if (!res.ok) throw new Error('esperaba ok');
    expect(calls.map((c) => c.table).sort()).toEqual(['nx_matches', 'nx_teams', 'nx_tournaments']);
    const t = res.data[0];
    expect(t.mine).toBe(true);
    expect(t.prize).toBe('50 USD');
    expect(t.startsAt).toBe(Date.parse('2026-12-28T18:00:00.000Z'));
    expect(t.teams.map((x) => x.name)).toEqual(['Alfa', 'Beta']);
    // Los equipos no guardan jugadores en la base: lista vacía, no inventados.
    expect(t.teams[0].players).toEqual([]);
    expect(t.teams[0].accent).toBe('#7C3AED');
    expect(t.teams[1].accent).toBe('#9D6BFF');
    // Partidos ordenados por ronda y slot, con los campos de la interfaz.
    expect(t.matches.map((m) => m.id)).toEqual(['m-1', 'm-2']);
    expect(t.matches[0]).toMatchObject({
      teamAId: 'team-a',
      teamBId: 'team-b',
      scoreA: 2,
      scoreB: 1,
      status: 'done',
      scheduledAt: Date.parse('2026-12-28T18:30:00.000Z'),
    });
  });

  it('si falla la lectura de equipos, devuelve error', async () => {
    fakeClient((call) => {
      if (call.table === 'nx_tournaments') return { data: [trn] };
      if (call.table === 'nx_teams') return { error: { message: 'sin permiso' } };
      return { data: [] };
    });
    expect(await fetchTournaments('u-yo')).toEqual({ ok: false, error: 'sin permiso' });
  });

  it('crear torneo inserta con el creador y el premio', async () => {
    const calls = fakeClient(() => ({ data: trn, error: null }));
    const res = await createTournamentRemote({
      createdBy: 'u-yo',
      name: 'Copa',
      game: 'valorant',
      format: 'single_elim',
      teamSize: 5,
      maxTeams: 8,
      startsAt: Date.parse('2026-12-28T18:00:00.000Z'),
      prize: '50 USD',
    });
    if (!res.ok) throw new Error('esperaba ok');
    expect(res.data.id).toBe('t-1');
    expect(res.data.mine).toBe(true);
    expect(res.data.teams).toEqual([]);
    const row = firstArg(calls[0], 'insert') as Record<string, unknown>;
    expect(row).toMatchObject({
      created_by: 'u-yo',
      name: 'Copa',
      game: 'valorant',
      format: 'single_elim',
      team_size: 5,
      max_teams: 8,
      status: 'open',
      prize: '50 USD',
    });
  });

  it('añadir y quitar equipo', async () => {
    const calls = fakeClient(() => ({ data: { id: 'team-uuid', name: 'Alfa', seed: null }, error: null }));
    const added = await addTeamRemote({ tournamentId: 't-1', name: 'Alfa', seed: 1, captainId: 'u-yo' });
    expect(added).toEqual({ ok: true, data: { id: 'team-uuid', name: 'Alfa', seed: 1 } });
    expect(firstArg(calls[0], 'insert')).toEqual({
      tournament_id: 't-1',
      name: 'Alfa',
      seed: 1,
      captain_id: 'u-yo',
    });

    const calls2 = fakeClient(() => ({ error: null }));
    expect((await removeTeamRemote('team-uuid')).ok).toBe(true);
    expect(calls2[0].table).toBe('nx_teams');
    expect(opsOf(calls2[0], 'eq')[0].args).toEqual(['id', 'team-uuid']);
  });

  it('guardar el bracket reemplaza los partidos y actualiza el estado del torneo', async () => {
    const matches: Match[] = [
      {
        id: 'm-r1-s1',
        round: 1,
        slot: 1,
        teamAId: 'team-a',
        teamBId: 'team-b',
        scoreA: null,
        scoreB: null,
        status: 'pending',
        scheduledAt: null,
      },
    ];
    const calls = fakeClient((call) => {
      if (call.table === 'nx_matches' && call.ops.some((o) => o.type === 'insert')) {
        return {
          data: [
            {
              id: 'm-remoto',
              tournament_id: 't-1',
              round: 1,
              slot: 1,
              team_a: 'team-a',
              team_b: 'team-b',
              score_a: 2,
              score_b: 0,
              scheduled_at: null,
              status: 'done',
            },
          ],
          error: null,
        };
      }
      return { data: null, error: null };
    });

    const res = await saveBracketRemote({ tournamentId: 't-1', status: 'running', matches });
    if (!res.ok) throw new Error('esperaba ok');
    expect(res.data[0].id).toBe('m-remoto');
    expect(res.data[0].scoreA).toBe(2);

    const matchCalls = calls.filter((c) => c.table === 'nx_matches');
    expect(matchCalls[0].ops.some((o) => o.type === 'delete')).toBe(true);
    expect(matchCalls[0].ops.find((o) => o.type === 'eq')!.args).toEqual(['tournament_id', 't-1']);
    expect(firstArg(matchCalls[1], 'insert')).toEqual([
      {
        tournament_id: 't-1',
        round: 1,
        slot: 1,
        team_a: 'team-a',
        team_b: 'team-b',
        score_a: null,
        score_b: null,
        scheduled_at: null,
        status: 'pending',
      },
    ]);
    const trnCall = calls.find((c) => c.table === 'nx_tournaments')!;
    expect(firstArg(trnCall, 'update')).toEqual({ status: 'running' });
    expect(opsOf(trnCall, 'eq')[0].args).toEqual(['id', 't-1']);
  });

  it('borrar torneo usa nx_tournaments', async () => {
    const calls = fakeClient(() => ({ error: null }));
    expect((await deleteTournamentRemote('t-1')).ok).toBe(true);
    expect(calls[0].table).toBe('nx_tournaments');
    expect(opsOf(calls[0], 'eq')[0].args).toEqual(['id', 't-1']);
  });
});
