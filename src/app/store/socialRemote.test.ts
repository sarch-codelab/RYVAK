import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import type { LfgPost, Match, Tournament } from '../types/social';
import { resetSocialForTests, getSocialState, socialActions, pullSocialFromServer } from './social';
import { setBackendSession, setRemoteUserId } from './store';

/**
 * Flujo LFG y torneos con sesión real.
 *
 * El store pinta el cambio al instante y luego confirma con la base. Estas
 * pruebas cubren las dos salidas: si la base acepta, el estado local se queda
 * con los ids y datos reales; si rechaza, el cambio optimista se deshace para
 * que no quede nada solo en la pantalla.
 */

const backend = vi.hoisted(() => ({
  fetchBlockedDomains: vi.fn(),
  fetchLfgPosts: vi.fn(),
  fetchTournaments: vi.fn(),
  createLfgPostRemote: vi.fn(),
  joinLfgPostRemote: vi.fn(),
  leaveLfgPostRemote: vi.fn(),
  closeLfgPostRemote: vi.fn(),
  deleteLfgPostRemote: vi.fn(),
  createTournamentRemote: vi.fn(),
  addTeamRemote: vi.fn(),
  removeTeamRemote: vi.fn(),
  saveBracketRemote: vi.fn(),
  deleteTournamentRemote: vi.fn(),
}));

vi.mock('../lib/socialBackend', () => backend);

vi.mock('../lib/supabaseClient', async () => {
  const actual = await vi.importActual<typeof import('../lib/supabaseClient')>('../lib/supabaseClient');
  return { ...actual, isBackendConfigured: () => true };
});

const ME = 'u-yo';

const remotePost: LfgPost = {
  id: 'post-remoto',
  authorId: ME,
  authorName: 'Yo',
  authorHandle: 'yo',
  authorAccent: '#A3F51E',
  game: 'valorant',
  region: 'latam',
  rank: 'Oro 2',
  rolesNeeded: ['IGL'],
  slots: 5,
  filled: 1,
  note: 'Prueba',
  startsAt: Date.now() + 10 * 60_000,
  createdAt: Date.now(),
  members: [{ userId: ME, name: 'Yo', handle: 'yo', accent: '#A3F51E' }],
  status: 'open',
  mine: true,
};

const otherPost: LfgPost = {
  ...remotePost,
  id: 'post-otro',
  authorId: 'u-otro',
  authorName: 'Otro',
  authorHandle: 'otro',
  mine: false,
  members: [{ userId: 'u-otro', name: 'Otro', handle: 'otro', accent: '#FF4655' }],
};

const newPostInput = {
  game: 'valorant',
  region: 'latam' as const,
  rank: 'Oro 2',
  rolesNeeded: ['IGL'],
  slots: 5,
  note: 'Prueba',
  startsInMinutes: 10,
  authorName: 'Yo',
  authorHandle: 'yo',
  authorAccent: '#A3F51E',
};

beforeEach(() => {
  vi.clearAllMocks();
  resetSocialForTests();
  setRemoteUserId(ME);
  setBackendSession(true);
  backend.joinLfgPostRemote.mockResolvedValue({ ok: true });
  backend.leaveLfgPostRemote.mockResolvedValue({ ok: true });
  backend.closeLfgPostRemote.mockResolvedValue({ ok: true });
  backend.deleteLfgPostRemote.mockResolvedValue({ ok: true });
  backend.removeTeamRemote.mockResolvedValue({ ok: true });
  backend.deleteTournamentRemote.mockResolvedValue({ ok: true });
});

afterEach(() => {
  setBackendSession(false);
  setRemoteUserId(null);
});

describe('LFG con sesión', () => {
  it('publicar guarda en la base y cambia el id local por el real', async () => {
    backend.createLfgPostRemote.mockResolvedValue({ ok: true, data: remotePost });
    const localId = socialActions.createPost(newPostInput);
    // Optimista: ya aparece antes de que responda la base.
    expect(getSocialState().posts[0].id).toBe(localId);
    expect(backend.createLfgPostRemote).toHaveBeenCalledWith(
      expect.objectContaining({ authorId: ME, game: 'valorant', slots: 5 }),
    );
    await vi.waitFor(() => {
      expect(getSocialState().posts[0].id).toBe('post-remoto');
    });
    expect(getSocialState().posts[0].mine).toBe(true);
  });

  it('si la base rechaza el grupo, no queda un grupo fantasma', async () => {
    backend.createLfgPostRemote.mockResolvedValue({ ok: false, error: 'RSP' });
    socialActions.createPost(newPostInput);
    expect(getSocialState().posts).toHaveLength(1);
    await vi.waitFor(() => {
      expect(getSocialState().posts).toHaveLength(0);
    });
  });

  it('unirse a un grupo ajeno escribe el miembro y recarga la lista real', async () => {
    resetSocialForTests();
    const joined: LfgPost = {
      ...otherPost,
      filled: 2,
      members: [
        ...otherPost.members,
        { userId: ME, name: 'Yo', handle: 'yo', accent: '#A3F51E' },
      ],
    };
    // Carga inicial simulada del grupo ajeno.
    backend.fetchLfgPosts.mockResolvedValue({ ok: true, data: [otherPost] });
    backend.fetchBlockedDomains.mockResolvedValue({ ok: true, data: [] });
    backend.fetchTournaments.mockResolvedValue({ ok: true, data: [] });
    await pullSocialFromServer();
    expect(getSocialState().posts[0].id).toBe('post-otro');

    backend.joinLfgPostRemote.mockResolvedValue({ ok: true });
    backend.fetchLfgPosts.mockResolvedValue({ ok: true, data: [joined] });
    socialActions.joinPost('post-otro', { name: 'Yo', handle: 'yo', accent: '#A3F51E' });
    expect(backend.joinLfgPostRemote).toHaveBeenCalledWith('post-otro', {
      userId: ME,
      name: 'Yo',
      handle: 'yo',
      accent: '#A3F51E',
    });
    await vi.waitFor(() => {
      expect(getSocialState().posts[0].filled).toBe(2);
    });
    expect(getSocialState().posts[0].members.some((m) => m.userId === ME)).toBe(true);
  });

  it('si la base rechaza unirse, se deshace la unión', async () => {
    backend.fetchBlockedDomains.mockResolvedValue({ ok: true, data: [] });
    backend.fetchTournaments.mockResolvedValue({ ok: true, data: [] });
    backend.fetchLfgPosts.mockResolvedValue({ ok: true, data: [otherPost] });
    await pullSocialFromServer();

    backend.joinLfgPostRemote.mockResolvedValue({ ok: false, error: 'no' });
    socialActions.joinPost('post-otro', { name: 'Yo', handle: 'yo', accent: '#A3F51E' });
    await vi.waitFor(() => {
      expect(getSocialState().posts[0].members.some((m) => m.userId === ME)).toBe(false);
    });
    expect(getSocialState().posts[0].filled).toBe(1);
  });

  it('salir, cerrar y borrar llaman al backend con el id real', async () => {
    backend.fetchBlockedDomains.mockResolvedValue({ ok: true, data: [] });
    backend.fetchTournaments.mockResolvedValue({ ok: true, data: [] });
    backend.fetchLfgPosts.mockResolvedValue({
      ok: true,
      data: [
        {
          ...remotePost,
          members: [
            ...remotePost.members,
            { userId: 'u-otro', name: 'Otro', handle: 'otro', accent: '#FF4655' },
          ],
          filled: 2,
        },
      ],
    });
    await pullSocialFromServer();

    socialActions.leavePost('post-remoto');
    await vi.waitFor(() => {
      expect(backend.leaveLfgPostRemote).toHaveBeenCalledWith('post-remoto', ME);
      expect(getSocialState().posts[0].filled).toBe(1);
    });

    socialActions.closePost('post-remoto');
    expect(getSocialState().posts[0].status).toBe('closed');
    await vi.waitFor(() => {
      expect(backend.closeLfgPostRemote).toHaveBeenCalledWith('post-remoto');
    });

    socialActions.deletePost('post-remoto');
    expect(getSocialState().posts).toHaveLength(0);
    await vi.waitFor(() => {
      expect(backend.deleteLfgPostRemote).toHaveBeenCalledWith('post-remoto');
    });
  });
});

const remoteTournament: Tournament = {
  id: 'trn-remoto',
  name: 'Copa',
  game: 'valorant',
  format: 'single_elim',
  teamSize: 5,
  maxTeams: 4,
  teams: [],
  matches: [],
  startsAt: Date.now() + 60 * 60_000,
  status: 'open',
  prize: '',
  mine: true,
};

describe('torneos con sesión', () => {
  it('crear un torneo lo guarda y usa el id real', async () => {
    backend.createTournamentRemote.mockResolvedValue({ ok: true, data: remoteTournament });
    const localId = socialActions.createTournament({
      name: 'Copa',
      game: 'valorant',
      format: 'single_elim',
      teamSize: 5,
      maxTeams: 4,
      startsInMinutes: 60,
      prize: '',
    });
    expect(getSocialState().tournaments[0].id).toBe(localId);
    expect(backend.createTournamentRemote).toHaveBeenCalledWith(
      expect.objectContaining({ createdBy: ME, name: 'Copa', maxTeams: 4 }),
    );
    await vi.waitFor(() => {
      expect(getSocialState().tournaments[0].id).toBe('trn-remoto');
    });
  });

  it('si la base rechaza el torneo, desaparece de la lista', async () => {
    backend.createTournamentRemote.mockResolvedValue({ ok: false, error: 'no' });
    socialActions.createTournament({
      name: 'Copa',
      game: 'valorant',
      format: 'single_elim',
      teamSize: 5,
      maxTeams: 4,
      startsInMinutes: 60,
      prize: '',
    });
    await vi.waitFor(() => {
      expect(getSocialState().tournaments).toHaveLength(0);
    });
  });

  async function loadRemoteTournament(): Promise<void> {
    backend.fetchBlockedDomains.mockResolvedValue({ ok: true, data: [] });
    backend.fetchLfgPosts.mockResolvedValue({ ok: true, data: [] });
    backend.fetchTournaments.mockResolvedValue({ ok: true, data: [remoteTournament] });
    await pullSocialFromServer();
  }

  it('añadir equipo guarda en la base y adopta el id real', async () => {
    await loadRemoteTournament();
    backend.addTeamRemote.mockResolvedValue({ ok: true, data: { id: 'team-real', name: 'Alfa', seed: 1 } });
    const res = socialActions.addTeam('trn-remoto', 'Alfa');
    expect(res.ok).toBe(true);
    expect(backend.addTeamRemote).toHaveBeenCalledWith({
      tournamentId: 'trn-remoto',
      name: 'Alfa',
      seed: 1,
      captainId: ME,
    });
    await vi.waitFor(() => {
      expect(getSocialState().tournaments[0].teams[0].id).toBe('team-real');
    });
  });

  it('si la base rechaza el equipo, se quita de la lista', async () => {
    await loadRemoteTournament();
    backend.addTeamRemote.mockResolvedValue({ ok: false, error: 'no' });
    socialActions.addTeam('trn-remoto', 'Alfa');
    expect(getSocialState().tournaments[0].teams).toHaveLength(1);
    await vi.waitFor(() => {
      expect(getSocialState().tournaments[0].teams).toHaveLength(0);
    });
  });

  it('quitar equipo llama al backend', async () => {
    await loadRemoteTournament();
    socialActions.addTeam('trn-remoto', 'Alfa');
    const teamId = getSocialState().tournaments[0].teams[0].id;
    socialActions.removeTeam('trn-remoto', teamId);
    expect(getSocialState().tournaments[0].teams).toHaveLength(0);
    await vi.waitFor(() => {
      expect(backend.removeTeamRemote).toHaveBeenCalledWith(teamId);
    });
  });

  it('generar el bracket lo guarda en la base y usa los partidos reales', async () => {
    await loadRemoteTournament();
    socialActions.addTeam('trn-remoto', 'Alfa');
    socialActions.addTeam('trn-remoto', 'Beta');
    getSocialState().tournaments[0].teams.forEach((t) => {
      expect(t.id).toBeTruthy();
    });

    const saved: Match[] = [
      {
        id: 'match-real',
        round: 1,
        slot: 1,
        teamAId: 'team-1',
        teamBId: 'team-2',
        scoreA: null,
        scoreB: null,
        status: 'pending',
        scheduledAt: null,
      },
    ];
    backend.saveBracketRemote.mockResolvedValue({ ok: true, data: saved });
    const res = socialActions.generateBracket('trn-remoto');
    expect(res.ok).toBe(true);
    expect(getSocialState().tournaments[0].status).toBe('running');
    await vi.waitFor(() => {
      expect(getSocialState().tournaments[0].matches[0].id).toBe('match-real');
    });
    expect(backend.saveBracketRemote).toHaveBeenCalledWith(
      expect.objectContaining({ tournamentId: 'trn-remoto', status: 'running' }),
    );
    expect(backend.saveBracketRemote.mock.calls[0][0].matches).toHaveLength(1);
  });

  it('registrar el resultado guarda el marcador y el avance en la base', async () => {
    // Torneo con dos equipos y bracket ya generado.
    backend.fetchBlockedDomains.mockResolvedValue({ ok: true, data: [] });
    backend.fetchLfgPosts.mockResolvedValue({ ok: true, data: [] });
    backend.fetchTournaments.mockResolvedValue({
      ok: true,
      data: [
        {
          ...remoteTournament,
          status: 'running',
          teams: [
            { id: 'team-1', name: 'Alfa', seed: 1, players: [], accent: '#7C3AED' },
            { id: 'team-2', name: 'Beta', seed: 2, players: [], accent: '#9D6BFF' },
          ],
          matches: [
            {
              id: 'match-real',
              round: 1,
              slot: 1,
              teamAId: 'team-1',
              teamBId: 'team-2',
              scoreA: null,
              scoreB: null,
              status: 'pending',
              scheduledAt: null,
            },
          ],
        },
      ],
    });
    await pullSocialFromServer();

    backend.saveBracketRemote.mockImplementation(async ({ matches }) => ({
      ok: true,
      data: matches.map((m: Match) => ({ ...m, id: `guardado-${m.id}` })),
    }));
    socialActions.reportScore('trn-remoto', 'match-real', 2, 1);

    const after = getSocialState().tournaments[0];
    expect(after.matches[0].status).toBe('done');
    expect(after.matches[0].scoreA).toBe(2);
    expect(after.status).toBe('finished');

    await vi.waitFor(() => {
      expect(getSocialState().tournaments[0].matches[0].id).toBe('guardado-match-real');
    });
    const sent = backend.saveBracketRemote.mock.calls[0][0];
    expect(sent.tournamentId).toBe('trn-remoto');
    expect(sent.status).toBe('finished');
    expect(sent.matches[0]).toMatchObject({ scoreA: 2, scoreB: 1, status: 'done' });
  });

  it('borrar torneo llama al backend', async () => {
    await loadRemoteTournament();
    socialActions.deleteTournament('trn-remoto');
    expect(getSocialState().tournaments).toHaveLength(0);
    await vi.waitFor(() => {
      expect(backend.deleteTournamentRemote).toHaveBeenCalledWith('trn-remoto');
    });
  });
});

describe('carga inicial desde la base', () => {
  it('sin sesión no llama a la base', async () => {
    setBackendSession(false);
    await pullSocialFromServer();
    expect(backend.fetchLfgPosts).not.toHaveBeenCalled();
    expect(backend.fetchTournaments).not.toHaveBeenCalled();
    expect(backend.fetchBlockedDomains).not.toHaveBeenCalled();
  });

  it('con sesión reemplaza grupos, torneos y dominios por los reales', async () => {
    backend.fetchBlockedDomains.mockResolvedValue({ ok: true, data: ['malo.example'] });
    backend.fetchLfgPosts.mockResolvedValue({ ok: true, data: [otherPost] });
    backend.fetchTournaments.mockResolvedValue({ ok: true, data: [remoteTournament] });
    await pullSocialFromServer();
    const s = getSocialState();
    expect(s.posts.map((p) => p.id)).toEqual(['post-otro']);
    expect(s.tournaments.map((t) => t.id)).toEqual(['trn-remoto']);
    // Manda la lista real: si la base no trae un dominio, no se cuela desde el
    // respaldo local del navegador.
    expect(s.blockedDomains).toEqual(['malo.example']);
  });

  it('si la base falla, conserva lo que ya había', async () => {
    backend.fetchBlockedDomains.mockResolvedValue({ ok: true, data: [] });
    backend.fetchLfgPosts.mockResolvedValue({ ok: true, data: [otherPost] });
    backend.fetchTournaments.mockResolvedValue({ ok: true, data: [] });
    await pullSocialFromServer();

    backend.fetchLfgPosts.mockResolvedValue({ ok: false, error: 'red caída' });
    backend.fetchTournaments.mockResolvedValue({ ok: false, error: 'red caída' });
    backend.fetchBlockedDomains.mockResolvedValue({ ok: false, error: 'red caída' });
    await pullSocialFromServer();
    expect(getSocialState().posts.map((p) => p.id)).toEqual(['post-otro']);
  });
});
