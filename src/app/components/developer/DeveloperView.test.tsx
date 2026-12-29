import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';

const mocks = vi.hoisted(() => ({
  listBotApps: vi.fn(),
  listAdminSpaces: vi.fn(),
  createBotApp: vi.fn(),
  installBotOnSpace: vi.fn(),
  regenerateBotToken: vi.fn(),
  updateBotApp: vi.fn(),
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
