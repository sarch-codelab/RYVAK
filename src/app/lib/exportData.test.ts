import { describe, expect, it } from 'vitest';
import { buildLocalExport, exportFilename } from './exportData';
import type { AppState } from '../types';

function emptyState(): AppState {
  return {
    version: 2,
    profile: { name: 'Ana', handle: 'ana', avatar: null, banner: null },
    theme: 'default',
    servers: [
      {
        id: 'srv-1',
        name: 'Mi espacio',
        icon: 'M',
        accent: '#7C3AED',
        channels: [{ id: 'c-1', name: 'general', type: 'text' }],
      },
    ],
    users: { me: { id: 'me', name: 'Ana', handle: 'ana', initials: 'AN', status: 'online', accent: '#fff' } },
    dms: [],
    messages: {
      'c-1': [
        {
          id: 'm-1',
          authorId: 'me',
          content: 'hola',
          createdAt: 1_000,
          reactions: [],
        },
      ],
    },
    readAt: {},
    activeServerId: 'srv-1',
    friends: [],
    friendRequests: [],
    friendOutgoing: [],
  };
}

describe('exportar mis datos', () => {
  it('incluye perfil, espacios, canales y mensajes reales', () => {
    const data = buildLocalExport(emptyState(), 1_700_000_000_000);
    expect(data.mode).toBe('local');
    expect(data.profile?.displayName).toBe('Ana');
    expect(data.spaces).toHaveLength(1);
    expect(data.spaces[0].channels[0].messages[0]).toMatchObject({
      content: 'hola',
      authorName: 'Ana',
      replyToId: null,
    });
    expect(data.truncated).toBe(false);
  });

  it('no inventa espacios cuando no hay ninguno', () => {
    const state = { ...emptyState(), servers: [], messages: {}, activeServerId: '' };
    expect(buildLocalExport(state).spaces).toEqual([]);
  });

  it('el nombre del archivo lleva la fecha', () => {
    expect(exportFilename(Date.UTC(2026, 11, 28))).toBe('ryvak-datos-2026-12-28.json');
  });
});
