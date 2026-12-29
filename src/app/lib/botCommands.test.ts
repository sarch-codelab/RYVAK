import { beforeEach, describe, expect, it, vi } from 'vitest';
import { listSpaceCommands, matchCommands } from './botCommands';
import { createBotCommand } from './developer';

/**
 * Autocompletado de comandos en el chat y mensaje claro si un comando se
 * repite. La base decide qué comandos se ven (RLS); aquí se fija que el
 * cliente pide solo los bots instalados en el servidor y que los errores se
 * traducen a algo que la persona entiende.
 */

const from = vi.fn();

vi.mock('./supabaseClient', () => ({
  getClient: async () => ({ from }),
}));

interface Result {
  data: unknown;
  error: unknown;
}

function fakeTable(result: Result, captured?: { insert?: unknown }) {
  const chain: Record<string, unknown> = {};
  const self = () => chain;
  chain.select = self;
  chain.eq = self;
  chain.in = self;
  chain.order = self;
  chain.limit = self;
  chain.insert = (payload: unknown) => {
    if (captured) captured.insert = payload;
    return chain;
  };
  chain.then = (resolve: (value: unknown) => void) => resolve(result);
  return chain;
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe('comandos del servidor para autocompletar', () => {
  it('lee los comandos de los bots instalados y quita nombres repetidos', async () => {
    from.mockImplementation((table: string) => {
      if (table === 'nx_bot_installations') {
        return fakeTable({ data: [{ bot_id: 'bot-1' }, { bot_id: 'bot-2' }], error: null });
      }
      if (table === 'nx_bot_commands') {
        return fakeTable({
          data: [
            { id: 'c1', bot_id: 'bot-1', name: 'ayuda', description: 'Muestra la ayuda' },
            { id: 'c2', bot_id: 'bot-2', name: 'ayuda', description: 'Otra ayuda' },
            { id: 'c3', bot_id: 'bot-2', name: 'sorteo', description: null },
          ],
          error: null,
        });
      }
      throw new Error(`tabla inesperada: ${table}`);
    });

    const commands = await listSpaceCommands('space-1');
    expect(commands).toEqual([
      { id: 'c1', botId: 'bot-1', name: 'ayuda', description: 'Muestra la ayuda' },
      { id: 'c3', botId: 'bot-2', name: 'sorteo', description: '' },
    ]);
  });

  it('sin bots instalados no consulta comandos y devuelve lista vacía', async () => {
    from.mockImplementation((table: string) => {
      if (table === 'nx_bot_installations') return fakeTable({ data: [], error: null });
      throw new Error(`tabla inesperada: ${table}`);
    });
    expect(await listSpaceCommands('space-1')).toEqual([]);
    expect(from).toHaveBeenCalledWith('nx_bot_installations');
    expect(from).not.toHaveBeenCalledWith('nx_bot_commands');
  });

  it('si la consulta falla devuelve lista vacía sin romper el chat', async () => {
    from.mockReturnValue(fakeTable({ data: null, error: { message: 'permiso denegado' } }));
    expect(await listSpaceCommands('space-1')).toEqual([]);
  });
});

describe('qué sugerencias salen al escribir', () => {
  const commands = [
    { id: 'c1', botId: 'bot-1', name: 'ayuda', description: '' },
    { id: 'c2', botId: 'bot-1', name: 'sorteo', description: '' },
    { id: 'c3', botId: 'bot-1', name: 'saludo', description: '' },
  ];

  it('«/» enseña todos y «/s» filtra por prefijo', () => {
    expect(matchCommands(commands, '/').map((c) => c.name)).toEqual(['ayuda', 'sorteo', 'saludo']);
    expect(matchCommands(commands, '/s').map((c) => c.name)).toEqual(['sorteo', 'saludo']);
    expect(matchCommands(commands, '/SO').map((c) => c.name)).toEqual(['sorteo']);
  });

  it('con argumentos o sin barra no sugiere nada', () => {
    expect(matchCommands(commands, '/sorteo premio')).toEqual([]);
    expect(matchCommands(commands, 'hola /s')).toEqual([]);
    expect(matchCommands(commands, '')).toEqual([]);
  });
});

describe('comando repetido en el panel', () => {
  it('un nombre duplicado muestra un mensaje claro', async () => {
    const captured: { insert?: unknown } = {};
    from.mockImplementation((table: string) => {
      if (table !== 'nx_bot_commands') throw new Error(`tabla inesperada: ${table}`);
      return fakeTable(
        {
          data: null,
          error: {
            code: '23505',
            message: 'duplicate key value violates unique constraint "nx_bot_commands_bot_id_name_key"',
          },
        },
        captured,
      );
    });

    const result = await createBotCommand('bot-1', 'Sorteo', 'Elige a un ganador');
    expect(result).toEqual({
      ok: false,
      error: 'Ya existe un comando /sorteo en este bot. Elige otro nombre.',
    });
    expect(captured.insert).toEqual({ bot_id: 'bot-1', name: 'sorteo', description: 'Elige a un ganador' });
  });

  it('otros errores del servidor se muestran tal cual', async () => {
    from.mockReturnValue(
      fakeTable({ data: null, error: { code: '42501', message: 'permiso denegado' } }),
    );
    const result = await createBotCommand('bot-1', 'sorteo', '');
    expect(result).toEqual({ ok: false, error: 'permiso denegado' });
  });
});
