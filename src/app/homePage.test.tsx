import { describe, expect, it, vi } from 'vitest';
import { render, screen, fireEvent } from '@testing-library/react';
import { HomePage } from './components/HomePage';
import type { AppState } from './types';

function baseState(): AppState {
  return {
    version: 2,
    profile: { name: 'Sarch', handle: 'sarch', avatar: null, banner: null },
    theme: 'default',
    servers: [
      {
        id: 'srv-1',
        name: 'Mi espacio',
        icon: 'M',
        accent: '#7C3AED',
        channels: [
          { id: 'c-1', name: 'general', type: 'text' },
          { id: 'v-1', name: 'General', type: 'voice' },
        ],
      },
    ],
    users: {
      me: { id: 'me', name: 'Sarch', handle: 'sarch', initials: 'SA', status: 'online', accent: '#fff' },
    },
    dms: [],
    messages: {
      'c-1': [{ id: 'm-1', authorId: 'me', content: 'Hola canal', createdAt: Date.now(), reactions: [] }],
    },
    readAt: {},
    activeServerId: 'srv-1',
    friends: [],
    friendRequests: [],
    friendOutgoing: [],
  };
}

function renderHome(state: AppState, onOpenChannel = vi.fn()) {
  render(
    <HomePage
      servers={state.servers}
      users={state.users}
      dms={state.dms}
      friends={state.friends}
      messages={state.messages}
      unread={{}}
      profileName={state.profile.name}
      profileAvatar={null}
      musicVisible={false}
      onToggleMusic={() => undefined}
      onOpenDm={() => undefined}
      onOpenChannel={onOpenChannel}
    />,
  );
  return onOpenChannel;
}

describe('Inicio', () => {
  it('no cuenta al propio usuario como amigo en línea y usa plural correcto', () => {
    renderHome(baseState());
    const stats = screen.getByRole('region', { name: 'Estadísticas' });
    expect(stats).toHaveTextContent('Amigos en línea');
    expect(stats).toHaveTextContent('Servidor');
    expect(stats).toHaveTextContent('Mensaje');
    expect(stats).not.toHaveTextContent('Amigos en líneaX');
    expect(stats.textContent).not.toContain('Amigos en líneas');
    // El propio usuario está en `online`; antes se contaba a sí mismo.
    const firstValue = stats.querySelector('p')?.textContent;
    expect(firstValue).toBe('0');
    expect(screen.queryByText('Amigos en línea')).toBeInTheDocument();
    expect(screen.queryByText('Servidores')).not.toBeInTheDocument();
    expect(screen.queryByText('Mensajes')).not.toBeInTheDocument();
  });

  it('muestra canales con mensajes en Conversaciones recientes y abre el canal', () => {
    const onOpenChannel = renderHome(baseState());
    expect(screen.queryByText('Aún no hay conversaciones.')).not.toBeInTheDocument();
    const recent = screen.getByRole('region', { name: 'Conversaciones recientes' });
    expect(recent.textContent).toContain('#general');
    expect(recent.textContent).toContain('Hola canal');
    fireEvent.click(screen.getByRole('button', { name: /Ver mis mensajes/ }));
    expect(onOpenChannel).toHaveBeenCalledWith('srv-1', 'c-1');
  });

  it('no deja botones de cabecera que no hacen nada', () => {
    renderHome(baseState());
    expect(screen.queryByRole('button', { name: 'Notificaciones' })).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Explorar servidores' })).not.toBeInTheDocument();
  });
});
