import { afterEach, describe, expect, it, vi } from 'vitest';
import { cleanup, fireEvent, render } from '@testing-library/react';

const mocks = vi.hoisted(() => ({
  state: {
    active: null as null | { roomId: string; peerId: string; peerName: string },
    incoming: null as null | { roomId: string; peerId: string; fromName: string },
    notice: null as string | null,
  },
  acceptDmCall: vi.fn(),
  declineDmCall: vi.fn(),
  endDmCall: vi.fn(),
  clearDmCallNotice: vi.fn(),
}));

vi.mock('../lib/dmCall', () => ({
  acceptDmCall: mocks.acceptDmCall,
  declineDmCall: mocks.declineDmCall,
  endDmCall: mocks.endDmCall,
  clearDmCallNotice: mocks.clearDmCallNotice,
  useDmCallState: () => mocks.state,
}));

import { DmCallLayer } from './DmCallLayer';

/**
 * El aviso de llamada entrante se veía mal en móvil: el nombre salía
 * cortado ("Sarc…") y "Llamada de voz" se partía en dos líneas. Aquí se fija
 * que el nombre completo esté en pantalla y que los dos botones existan y
 * respondan.
 */
describe('aviso de llamada entrante', () => {
  afterEach(() => {
    cleanup();
    mocks.state.incoming = null;
    mocks.acceptDmCall.mockReset();
    mocks.declineDmCall.mockReset();
  });

  function renderIncoming() {
    mocks.state.incoming = { roomId: 'dmcall:1', peerId: 'u2', fromName: 'Sarch' };
    return render(<DmCallLayer />);
  }

  it('muestra el nombre completo sin truncar y los dos botones', () => {
    const { getByRole, getByText } = renderIncoming();

    const dialog = getByRole('alertdialog', { name: /Llamada entrante de Sarch/ });
    expect(dialog.textContent).toContain('Sarch');
    expect(dialog.textContent).toContain('Llamada de voz');
    expect(getByText('Sarch').className).not.toContain('truncate');
    expect(getByRole('button', { name: 'Rechazar' })).toBeTruthy();
    expect(getByRole('button', { name: 'Aceptar' })).toBeTruthy();
  });

  it('los botones rechazan y aceptan la llamada', () => {
    const { getByRole } = renderIncoming();

    fireEvent.click(getByRole('button', { name: 'Rechazar' }));
    expect(mocks.declineDmCall).toHaveBeenCalledTimes(1);
    fireEvent.click(getByRole('button', { name: 'Aceptar' }));
    expect(mocks.acceptDmCall).toHaveBeenCalledTimes(1);
  });
});
