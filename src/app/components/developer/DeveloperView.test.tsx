import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

const mocks = vi.hoisted(() => ({
  listBotApps: vi.fn(),
  listAdminSpaces: vi.fn(),
  createBotApp: vi.fn(),
  installBotOnSpace: vi.fn(),
  regenerateBotToken: vi.fn(),
  updateBotApp: vi.fn(),
  setBotEnabled: vi.fn(),
  renameBot: vi.fn(),
  uninstallBotFromSpace: vi.fn(),
  getBotTokenInfo: vi.fn(),
  listBotWebhooks: vi.fn(),
  listBotAudit: vi.fn(),
  createBotWebhook: vi.fn(),
  deleteBotWebhook: vi.fn(),
  listBotCommands: vi.fn(),
  createBotCommand: vi.fn(),
  deleteBotCommand: vi.fn(),
}));

vi.mock('../../lib/developer', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../lib/developer')>();
  return {
    ...actual,
    listBotApps: mocks.listBotApps,
    listAdminSpaces: mocks.listAdminSpaces,
    createBotApp: mocks.createBotApp,
    installBotOnSpace: mocks.installBotOnSpace,
    regenerateBotToken: mocks.regenerateBotToken,
    updateBotApp: mocks.updateBotApp,
    setBotEnabled: mocks.setBotEnabled,
    renameBot: mocks.renameBot,
    uninstallBotFromSpace: mocks.uninstallBotFromSpace,
    getBotTokenInfo: mocks.getBotTokenInfo,
    listBotWebhooks: mocks.listBotWebhooks,
    listBotAudit: mocks.listBotAudit,
    createBotWebhook: mocks.createBotWebhook,
    deleteBotWebhook: mocks.deleteBotWebhook,
    listBotCommands: mocks.listBotCommands,
    createBotCommand: mocks.createBotCommand,
    deleteBotCommand: mocks.deleteBotCommand,
  };
});

import { DeveloperView } from './DeveloperView';
import { parseHash, routeToHash } from '../../store/router';
import type { BotApp } from '../../lib/developer';

const existingApp: BotApp = {
  id: 'app-1',
  name: 'BotDev App',
  description: null,
  createdAt: '2026-12-28T20:00:00.000Z',
  updatedAt: '2026-12-28T20:00:00.000Z',
  bot: {
    id: 'bot-1',
    appId: 'app-1',
    userId: 'bot-user-1',
    name: 'BotDev',
    permissions: ['read_messages', 'send_messages'],
    enabled: true,
    lastUsedAt: null,
  },
  installations: [],
};

const adminSpace = { id: 'space-1', name: 'Mi servidor', icon: 'M', ownerId: 'owner-1' };

beforeEach(() => {
  mocks.getBotTokenInfo.mockResolvedValue({
    ok: true,
    data: { prefix: 'ryv_abc1', createdAt: '2026-12-28T20:00:00.000Z' },
  });
  mocks.listBotWebhooks.mockResolvedValue({ ok: true, data: [] });
  mocks.listBotAudit.mockResolvedValue({ ok: true, data: [] });
  mocks.listBotCommands.mockResolvedValue({ ok: true, data: [] });
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('panel RYVAK Developer', () => {
  it('lista apps, muestra General y Bot, y añade el bot al servidor', async () => {
    const installedApp: BotApp = {
      ...existingApp,
      installations: [
        {
          spaceId: 'space-1',
          spaceName: 'Mi servidor',
          spaceIcon: 'M',
          permissions: ['read_messages', 'send_messages'],
          createdAt: '2026-12-28T20:05:00.000Z',
        },
      ],
    };
    mocks.listBotApps
      .mockResolvedValueOnce({ ok: true, data: [existingApp] })
      .mockResolvedValueOnce({ ok: true, data: [installedApp] });
    mocks.listAdminSpaces.mockResolvedValue({ ok: true, data: [adminSpace] });
    mocks.installBotOnSpace.mockResolvedValue({
      ok: true,
      data: { spaceId: 'space-1', botId: 'bot-1', permissions: ['read_messages', 'send_messages'] },
    });

    render(<DeveloperView />);

    // Lista y pestaña General con los datos reales de la app.
    expect(await screen.findByRole('button', { name: /BotDev App/ })).toBeTruthy();
    expect(screen.getByRole('tab', { name: 'General' }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByText('app-1')).toBeTruthy();
    expect(screen.getAllByText('Leer mensajes').length).toBeGreaterThan(0);

    // Pestaña Bot: sin token visible (solo se muestra al crear) y con selector de servidor.
    fireEvent.click(screen.getByRole('tab', { name: 'Bot' }));
    expect(screen.getByRole('button', { name: /Añadir a servidor/ })).toBeTruthy();
    expect(screen.queryByTestId('bot-token')).toBeNull();
    const select = screen.getByLabelText('Servidor') as HTMLSelectElement;
    expect(select.value).toBe('space-1');

    fireEvent.click(screen.getByRole('button', { name: /Añadir a servidor/ }));

    await waitFor(() =>
      expect(mocks.installBotOnSpace).toHaveBeenCalledWith('bot-1', 'space-1', [
        'read_messages',
        'send_messages',
      ]),
    );
    expect(await screen.findByText(/Bot añadido a Mi servidor/)).toBeTruthy();
    expect(await screen.findByText('Instalado')).toBeTruthy();
  });

  it('crea una app desde el diálogo y muestra el token una sola vez', async () => {
    const createdApp: BotApp = {
      id: 'app-2',
      name: 'Bot Nuevo',
      description: null,
      createdAt: '2026-12-28T21:00:00.000Z',
      updatedAt: '2026-12-28T21:00:00.000Z',
      bot: {
        id: 'bot-2',
        appId: 'app-2',
        userId: 'bot-user-2',
        name: 'Ayudante',
        permissions: ['read_messages', 'send_messages'],
        enabled: true,
        lastUsedAt: null,
      },
      installations: [],
    };
    mocks.listBotApps
      .mockResolvedValueOnce({ ok: true, data: [] })
      .mockResolvedValueOnce({ ok: true, data: [createdApp] });
    mocks.listAdminSpaces.mockResolvedValue({ ok: true, data: [adminSpace] });
    mocks.createBotApp.mockResolvedValue({
      ok: true,
      data: {
        appId: 'app-2',
        botId: 'bot-2',
        userId: 'bot-user-2',
        token: 'ryv_token_secreto_de_prueba_123456',
      },
    });

    render(<DeveloperView />);

    expect(await screen.findByText('Crea tu primera aplicación')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Nueva aplicación' }));

    const dialog = await screen.findByRole('dialog', { name: 'Nueva aplicación' });
    fireEvent.change(screen.getByLabelText('Nombre de la aplicación'), {
      target: { value: 'Bot Nuevo' },
    });
    fireEvent.change(screen.getByLabelText(/Nombre del bot/), {
      target: { value: 'Ayudante' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Crear bot' }));

    await waitFor(() =>
      expect(mocks.createBotApp).toHaveBeenCalledWith({ name: 'Bot Nuevo', botName: 'Ayudante' }),
    );
    expect(dialog.isConnected).toBe(false);
    expect((await screen.findByTestId('bot-token')).textContent).toBe(
      'ryv_token_secreto_de_prueba_123456',
    );
    expect(screen.getByRole('tab', { name: 'Bot' }).getAttribute('aria-selected')).toBe('true');
    expect(screen.getByRole('button', { name: 'Copiar token' })).toBeTruthy();
  });

  it('regenera el token desde la pestaña Bot y lo muestra una sola vez', async () => {
    mocks.listBotApps.mockResolvedValue({ ok: true, data: [existingApp] });
    mocks.listAdminSpaces.mockResolvedValue({ ok: true, data: [adminSpace] });
    mocks.regenerateBotToken.mockResolvedValue({
      ok: true,
      data: { botId: 'bot-1', token: 'ryv_token_nuevo_de_prueba_654321' },
    });

    render(<DeveloperView />);
    fireEvent.click(await screen.findByRole('tab', { name: 'Bot' }));
    expect(screen.queryByTestId('bot-token')).toBeNull();

    fireEvent.click(screen.getByRole('button', { name: /Regenerar token/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Regenerar token' });
    expect(dialog.textContent).toMatch(/dejará de funcionar/);
    fireEvent.click(within(dialog).getByRole('button', { name: 'Regenerar token' }));

    await waitFor(() => expect(mocks.regenerateBotToken).toHaveBeenCalledWith('bot-1'));
    expect((await screen.findByTestId('bot-token')).textContent).toBe(
      'ryv_token_nuevo_de_prueba_654321',
    );
    expect(screen.getByRole('button', { name: 'Copiar token' })).toBeTruthy();
    expect(dialog.isConnected).toBe(false);
  });

  it('edita el nombre y la descripción desde General', async () => {
    mocks.listBotApps.mockResolvedValue({ ok: true, data: [existingApp] });
    mocks.listAdminSpaces.mockResolvedValue({ ok: true, data: [adminSpace] });
    mocks.updateBotApp.mockResolvedValue({
      ok: true,
      data: { name: 'BotDev Pro', description: 'Ayuda en el servidor' },
    });

    render(<DeveloperView />);
    fireEvent.click(await screen.findByRole('button', { name: /Editar/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Editar aplicación' });
    fireEvent.change(screen.getByLabelText('Nombre de la aplicación'), {
      target: { value: 'BotDev Pro' },
    });
    fireEvent.change(screen.getByLabelText(/Descripción/), {
      target: { value: 'Ayuda en el servidor' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Guardar cambios' }));

    await waitFor(() =>
      expect(mocks.updateBotApp).toHaveBeenCalledWith('app-1', {
        name: 'BotDev Pro',
        description: 'Ayuda en el servidor',
      }),
    );
    expect(await screen.findByText('Ayuda en el servidor')).toBeTruthy();
    expect(screen.getAllByText('BotDev Pro').length).toBeGreaterThan(0);
  });

  it('desactiva el bot, muestra el prefijo del token y lo quita del servidor', async () => {
    const installedApp: BotApp = {
      ...existingApp,
      installations: [
        {
          spaceId: 'space-1',
          spaceName: 'Mi servidor',
          spaceIcon: 'M',
          permissions: ['read_messages', 'send_messages'],
          createdAt: '2026-12-28T20:05:00.000Z',
        },
      ],
    };
    mocks.listBotApps
      .mockResolvedValueOnce({ ok: true, data: [installedApp] })
      .mockResolvedValueOnce({ ok: true, data: [existingApp] });
    mocks.listAdminSpaces.mockResolvedValue({ ok: true, data: [adminSpace] });
    mocks.setBotEnabled.mockResolvedValue({ ok: true, data: { botId: 'bot-1', enabled: false } });
    mocks.uninstallBotFromSpace.mockResolvedValue({
      ok: true,
      data: { botId: 'bot-1', spaceId: 'space-1' },
    });
    vi.spyOn(window, 'confirm').mockReturnValue(true);

    render(<DeveloperView />);
    fireEvent.click(await screen.findByRole('tab', { name: 'Bot' }));

    expect(await screen.findByText('ryv_abc1…')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: /Desactivar bot/ }));
    await waitFor(() => expect(mocks.setBotEnabled).toHaveBeenCalledWith('bot-1', false));
    expect(await screen.findByText('Bot desactivado. No podrá usar la API.')).toBeTruthy();
    expect(screen.getByRole('button', { name: /Activar bot/ })).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Quitar bot de Mi servidor' }));
    await waitFor(() => expect(mocks.uninstallBotFromSpace).toHaveBeenCalledWith('bot-1', 'space-1'));
    expect(await screen.findByText('Bot quitado de Mi servidor.')).toBeTruthy();
  });

  it('renombra el bot desde el diálogo de editar', async () => {
    mocks.listBotApps.mockResolvedValue({ ok: true, data: [existingApp] });
    mocks.listAdminSpaces.mockResolvedValue({ ok: true, data: [adminSpace] });
    mocks.updateBotApp.mockResolvedValue({
      ok: true,
      data: { name: 'BotDev App', description: null },
    });
    mocks.renameBot.mockResolvedValue({ ok: true, data: { botId: 'bot-1', name: 'NuevoBot' } });

    render(<DeveloperView />);
    fireEvent.click(await screen.findByRole('button', { name: /Editar/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Editar aplicación' });
    fireEvent.change(screen.getByLabelText('Nombre del bot'), {
      target: { value: 'NuevoBot' },
    });
    fireEvent.click(within(dialog).getByRole('button', { name: 'Guardar cambios' }));

    await waitFor(() => expect(mocks.renameBot).toHaveBeenCalledWith('bot-1', 'NuevoBot'));
    expect(screen.getAllByText('NuevoBot').length).toBeGreaterThan(0);
  });

  it('registra comandos de barra, los lista y los borra', async () => {
    const existing = {
      id: 'cmd-1',
      botId: 'bot-1',
      name: 'ayuda',
      description: 'Muestra la ayuda',
      createdAt: '2026-12-29T12:00:00.000Z',
    };
    const created = {
      id: 'cmd-2',
      botId: 'bot-1',
      name: 'sorteo',
      description: 'Elige a un ganador',
      createdAt: '2026-12-29T12:05:00.000Z',
    };
    mocks.listBotApps.mockResolvedValue({ ok: true, data: [existingApp] });
    mocks.listAdminSpaces.mockResolvedValue({ ok: true, data: [adminSpace] });
    mocks.listBotCommands
      .mockResolvedValueOnce({ ok: true, data: [existing] })
      .mockResolvedValueOnce({ ok: true, data: [existing, created] });
    mocks.createBotCommand.mockResolvedValue({ ok: true, data: created });
    mocks.deleteBotCommand.mockResolvedValue({ ok: true, data: { id: 'cmd-1' } });
    vi.spyOn(window, 'confirm').mockReturnValue(true);

    render(<DeveloperView />);
    fireEvent.click(await screen.findByRole('tab', { name: 'Comandos' }));

    expect(await screen.findByText('/ayuda')).toBeTruthy();
    expect(screen.getByText('Muestra la ayuda')).toBeTruthy();

    fireEvent.change(screen.getByLabelText('Nombre'), { target: { value: 'Sorteo' } });
    fireEvent.change(screen.getByLabelText(/Descripción/), {
      target: { value: 'Elige a un ganador' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Añadir comando' }));

    await waitFor(() =>
      expect(mocks.createBotCommand).toHaveBeenCalledWith('bot-1', 'Sorteo', 'Elige a un ganador'),
    );
    expect(await screen.findByText('Comando /sorteo añadido.')).toBeTruthy();
    expect(await screen.findByText('/sorteo')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Borrar comando /ayuda' }));
    await waitFor(() => expect(mocks.deleteBotCommand).toHaveBeenCalledWith('cmd-1'));
    expect(await screen.findByText('Comando /ayuda borrado.')).toBeTruthy();
  });

  it('muestra webhooks, añade uno nuevo y lista la actividad', async () => {
    const hook = {
      id: 'hook-1',
      botId: 'bot-1',
      url: 'https://hooks.ejemplo.com/ryvak',
      secret: 'secreto_de_prueba_1234567890',
      events: ['message.created'],
      enabled: true,
      createdAt: '2026-12-29T10:00:00.000Z',
    };
    const newHook = {
      ...hook,
      id: 'hook-2',
      url: 'https://hooks.ejemplo.com/nuevo',
      events: ['message.created', 'message.deleted'],
    };
    mocks.listBotApps.mockResolvedValue({ ok: true, data: [existingApp] });
    mocks.listAdminSpaces.mockResolvedValue({ ok: true, data: [adminSpace] });
    mocks.listBotWebhooks
      .mockResolvedValueOnce({ ok: true, data: [hook] })
      .mockResolvedValueOnce({ ok: true, data: [newHook, hook] });
    mocks.listBotAudit.mockResolvedValue({
      ok: true,
      data: [
        {
          id: 2,
          action: 'POST /channels/abc/messages',
          detail: { ok: true },
          ok: true,
          createdAt: '2026-12-29T10:05:00.000Z',
        },
        {
          id: 1,
          action: 'webhook.message.created',
          detail: { ok: false, error: 'Error de prueba' },
          ok: false,
          createdAt: '2026-12-29T10:00:00.000Z',
        },
      ],
    });
    mocks.createBotWebhook.mockResolvedValue({ ok: true, data: newHook });
    mocks.deleteBotWebhook.mockResolvedValue({ ok: true, data: { id: 'hook-1' } });
    vi.spyOn(window, 'confirm').mockReturnValue(true);

    render(<DeveloperView />);
    fireEvent.click(await screen.findByRole('tab', { name: 'Eventos' }));

    expect(await screen.findByText('https://hooks.ejemplo.com/ryvak')).toBeTruthy();
    expect(screen.getByText('secreto_de_prueba_1234567890')).toBeTruthy();
    expect(screen.getByText('POST /channels/abc/messages')).toBeTruthy();
    expect(screen.getByText(/Error de prueba/)).toBeTruthy();

    fireEvent.change(screen.getByLabelText('URL del webhook'), {
      target: { value: 'https://hooks.ejemplo.com/nuevo' },
    });
    fireEvent.click(screen.getByLabelText('Mensaje borrado'));
    fireEvent.click(screen.getByRole('button', { name: 'Añadir webhook' }));

    await waitFor(() =>
      expect(mocks.createBotWebhook).toHaveBeenCalledWith('bot-1', 'https://hooks.ejemplo.com/nuevo', [
        'message.created',
        'message.deleted',
      ]),
    );
    expect(await screen.findByText('Webhook añadido.')).toBeTruthy();
    expect(await screen.findByText('https://hooks.ejemplo.com/nuevo')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Borrar webhook https://hooks.ejemplo.com/ryvak' }));
    await waitFor(() => expect(mocks.deleteBotWebhook).toHaveBeenCalledWith('hook-1'));
    expect(await screen.findByText('Webhook borrado.')).toBeTruthy();
  });

  it('muestra el error si el servidor rechaza la invitación', async () => {
    mocks.listBotApps.mockResolvedValue({ ok: true, data: [existingApp] });
    mocks.listAdminSpaces.mockResolvedValue({ ok: true, data: [adminSpace] });
    mocks.installBotOnSpace.mockResolvedValue({
      ok: false,
      error: 'Solo el dueño o un administrador puede añadir bots',
    });

    render(<DeveloperView />);
    fireEvent.click(await screen.findByRole('tab', { name: 'Bot' }));
    fireEvent.click(screen.getByRole('button', { name: /Añadir a servidor/ }));

    expect(
      await screen.findByText('Solo el dueño o un administrador puede añadir bots'),
    ).toBeTruthy();
  });
});

describe('ruta del panel', () => {
  it('acepta #/developer y /app/developer como sección developer', () => {
    expect(parseHash('#/developer')).toEqual({ name: 'section', section: 'developer' });
    expect(parseHash('#/developers')).toEqual({ name: 'section', section: 'developer' });
    expect(routeToHash({ name: 'section', section: 'developer' })).toBe('#/developer');
  });
});
