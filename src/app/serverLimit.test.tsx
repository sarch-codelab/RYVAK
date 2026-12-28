import { afterEach, beforeEach, describe, expect, it } from 'vitest';
import { fireEvent, render, screen, within } from '@testing-library/react';
import { ServerSidebar } from './components/ServerSidebar';
import { actions, getState, mergeRemote, setBackendSession, setRemoteUserId } from './store/store';

/**
 * Regla del producto: un usuario = un solo servidor gratuito.
 *
 * La base lo impone con un trigger (`nx_spaces_limit_one`). Aquí se fija lo que
 * ve la persona: si ya tiene su servidor, el botón "+" explica la regla en vez
 * de abrir un formulario que fallaría, y el store tampoco deja crear el
 * fantasma en la lista.
 */

const ME = 'u-yo';

const baseServer = {
  id: 'srv-1',
  name: 'Mi espacio',
  icon: 'M',
  accent: '#7C3AED',
  channels: [],
  isRemote: true,
};

function renderRail(ownerId: string | null) {
  render(
    <ServerSidebar
      servers={[{ ...baseServer, ownerId }]}
      activeServerId="srv-1"
      activeView="server"
      onHomeClick={() => undefined}
      onServerClick={() => undefined}
    />,
  );
}

beforeEach(() => {
  localStorage.clear();
  actions.resetAll();
  setRemoteUserId(ME);
  setBackendSession(false);
});

afterEach(() => {
  setBackendSession(false);
  setRemoteUserId(null);
});

describe('límite de un servidor gratuito por usuario', () => {
  it('si ya tienes tu servidor, el botón "+" explica la regla y no abre el formulario', async () => {
    renderRail(ME);
    fireEvent.click(screen.getByRole('button', { name: 'Añadir servidor' }));

    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Límite de servidores')).toBeInTheDocument();
    expect(
      within(dialog).getByText(/Cada usuario puede crear un solo servidor gratuito/),
    ).toBeInTheDocument();
    // El nombre de su servidor aparece para que sepa cuál es el que ya tiene.
    expect(within(dialog).getByText('Mi espacio')).toBeInTheDocument();
    expect(screen.queryByPlaceholderText('Mi comunidad')).not.toBeInTheDocument();
  });

  it('si el servidor es de otra persona, el botón "+" sí abre el formulario', async () => {
    renderRail('u-otro');
    fireEvent.click(screen.getByRole('button', { name: 'Añadir servidor' }));

    expect(await screen.findByPlaceholderText('Mi comunidad')).toBeInTheDocument();
    expect(screen.queryByText('Límite de servidores')).not.toBeInTheDocument();
  });

  it('el store no crea un segundo servidor aunque se llame directo', () => {
    mergeRemote({
      servers: [
        {
          id: 'srv-1',
          name: 'Mi espacio',
          slug: 'mi-espacio',
          icon: 'M',
          accent: '#7C3AED',
          isPublic: true,
          ownerId: ME,
        },
      ],
    });
    setBackendSession(true);

    expect(actions.createServer('Segundo servidor')).toBeNull();
    expect(getState().servers).toHaveLength(1);
    expect(getState().servers[0].ownerId).toBe(ME);
  });
});
