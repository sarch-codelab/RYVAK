import { describe, expect, it, vi } from 'vitest';
import { createSupabaseAuthorizer, parseAllowedOrigins, voiceChannelIdFromRoom } from './sfu.mjs';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const OTHER_ID = '22222222-2222-4222-8222-222222222222';
const CHANNEL_ID = '33333333-3333-4333-8333-333333333333';
const SPACE_ID = '44444444-4444-4444-8444-444444444444';
const ROOM = `voice:${CHANNEL_ID}`;

function fakeClient(fixture = {}) {
  const getUser = vi.fn(async () => ({
    data: {
      user:
        fixture.user === undefined
          ? { id: USER_ID, email: 'ana@example.test', user_metadata: {} }
          : fixture.user,
    },
    error: null,
  }));

  const from = vi.fn((table) => {
    const chain = {
      select: () => chain,
      eq: () => chain,
      maybeSingle: async () => {
        if (table === 'nx_channels') {
          return {
            data:
              fixture.channelKind === 'missing'
                ? null
                : { space_id: SPACE_ID, kind: fixture.channelKind ?? 'voice' },
            error: null,
          };
        }
        if (table === 'nx_members') {
          return { data: fixture.member ? { user_id: USER_ID } : null, error: null };
        }
        if (table === 'nx_spaces') {
          return { data: { owner_id: fixture.ownerId ?? OTHER_ID }, error: null };
        }
        if (table === 'nx_profiles') {
          return { data: { display_name: '  Ana   servidor  ' }, error: null };
        }
        return { data: null, error: null };
      },
    };
    return chain;
  });

  return { auth: { getUser }, from };
}

function authorizerFor(fixture = {}) {
  const client = fakeClient(fixture);
  const authorize = createSupabaseAuthorizer(
    {
      SUPABASE_URL: 'https://project.supabase.co',
      SUPABASE_SERVICE_ROLE_KEY: 'server-only-secret',
    },
    () => client,
  );
  return { authorize, client };
}

describe('autorizador de producción del SFU', () => {
  it('solo devuelve la identidad/nombre que obtiene del servidor para un miembro', async () => {
    const { authorize } = authorizerFor({ member: true });

    await expect(authorize({ accessToken: 'jwt', roomId: ROOM })).resolves.toEqual({
      userId: USER_ID,
      name: 'Ana servidor',
    });
  });

  it('acepta al dueño de un espacio aunque falte su fila de miembro antigua', async () => {
    const { authorize } = authorizerFor({ ownerId: USER_ID });

    await expect(authorize({ accessToken: 'jwt', roomId: ROOM })).resolves.toMatchObject({
      userId: USER_ID,
    });
  });

  it('rechaza un usuario autenticado ajeno al espacio', async () => {
    const { authorize } = authorizerFor();

    await expect(authorize({ accessToken: 'jwt', roomId: ROOM })).rejects.toMatchObject({
      code: 'forbidden',
    });
  });

  it('rechaza canales que no son de voz aunque la cuenta sea miembro', async () => {
    const { authorize } = authorizerFor({ member: true, channelKind: 'text' });

    await expect(authorize({ accessToken: 'jwt', roomId: ROOM })).rejects.toMatchObject({
      code: 'forbidden',
    });
  });

  it('valida la forma de la sala antes de consultar el JWT', async () => {
    const { authorize, client } = authorizerFor({ member: true });

    await expect(
      authorize({ accessToken: 'jwt', roomId: 'voice:no-es-un-uuid' }),
    ).rejects.toMatchObject({
      code: 'invalid-room',
    });
    expect(client.auth.getUser).not.toHaveBeenCalled();
  });
});

describe('fronteras de formato del SFU', () => {
  it('acepta solamente room IDs canónicos voice:<uuid>', () => {
    expect(voiceChannelIdFromRoom(ROOM)).toBe(CHANNEL_ID);
    expect(voiceChannelIdFromRoom(ROOM.toUpperCase())).toBeNull();
    expect(voiceChannelIdFromRoom('voice:no-es-un-uuid')).toBeNull();
  });

  it('normaliza orígenes exactos y rechaza rutas o comodines', () => {
    expect([...parseAllowedOrigins(' https://app.example, http://localhost:5173 ')].sort()).toEqual(
      ['http://localhost:5173', 'https://app.example'],
    );
    expect(() => parseAllowedOrigins('https://app.example/path')).toThrow();
    expect(() => parseAllowedOrigins('https://*.example')).toThrow();
  });
});
