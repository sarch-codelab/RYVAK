import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { setBackendSession, setRemoteUserId } from '../store/store';

/**
 * Llamadas 1 a 1: el botón de llamar del chat privado no hacía nada.
 * Aquí se fija el flujo de avisos: llamar manda la señal, aceptar entra en la
 * misma sala, rechazar y colgar avisan al otro lado.
 */

const deps = vi.hoisted(() => ({
  sendVoiceSignal: vi.fn(async (..._args: unknown[]) => ({ ok: true as const, data: undefined })),
  incomingHandler: null as null | ((signal: {
    roomId: string;
    fromUser: string;
    toUser: string;
    kind: string;
    payload: unknown;
  }) => void),
  ring: vi.fn(async () => undefined),
  stopRing: vi.fn(),
}));

vi.mock('./backend', async () => {
  const actual = await vi.importActual<typeof import('./backend')>('./backend');
  return {
    ...actual,
    sendVoiceSignal: deps.sendVoiceSignal,
    subscribeIncomingVoiceSignals: async (
      _userId: string,
      handler: (signal: {
        roomId: string;
        fromUser: string;
        toUser: string;
        kind: string;
        payload: unknown;
      }) => void,
    ) => {
      deps.incomingHandler = handler;
      return () => {
        deps.incomingHandler = null;
      };
    },
  };
});

vi.mock('./ringtone', () => ({
  ring: deps.ring,
  stopRing: deps.stopRing,
  isRingtoneEnabled: () => true,
}));

vi.mock('./supabaseClient', async () => {
  const actual = await vi.importActual<typeof import('./supabaseClient')>('./supabaseClient');
  return { ...actual, isBackendConfigured: () => true };
});

import {
  acceptDmCall,
  declineDmCall,
  endDmCall,
  getDmCallState,
  initDmCallListener,
  resetDmCallForTests,
  startDmCall,
} from './dmCall';

const ME = 'u-yo';
const PEER = { id: 'u-otro', name: 'Otro' };

beforeEach(() => {
  vi.clearAllMocks();
  resetDmCallForTests();
  setRemoteUserId(ME);
  setBackendSession(true);
  deps.incomingHandler = null;
});

afterEach(() => {
  setBackendSession(false);
  setRemoteUserId(null);
});

describe('llamada 1 a 1', () => {
  it('sin sesión no llama ni finge: solo avisa', () => {
    setBackendSession(false);
    expect(startDmCall('dm:abc', PEER)).toBe(false);
    expect(getDmCallState().active).toBeNull();
    expect(getDmCallState().notice).toMatch(/Inicia sesión/);
    expect(deps.sendVoiceSignal).not.toHaveBeenCalled();
  });

  it('llamar abre la sala de la conversación y avisa al otro usuario', () => {
    expect(startDmCall('dm:abc', PEER)).toBe(true);
    const active = getDmCallState().active;
    expect(active).toMatchObject({
      roomId: 'dmcall:dm:abc',
      conversationId: 'dm:abc',
      peerId: PEER.id,
      peerName: PEER.name,
    });
    expect(deps.sendVoiceSignal).toHaveBeenCalledWith({
      roomId: 'dmcall:dm:abc',
      fromUser: ME,
      toUser: PEER.id,
      kind: 'join',
      payload: { dmCall: true, ring: true, display: expect.any(String) },
    });
  });

  it('una llamada entrante suena y aceptar entra en la misma sala', async () => {
    await initDmCallListener();
    deps.incomingHandler?.({
      roomId: 'dmcall:dm:abc',
      fromUser: PEER.id,
      toUser: ME,
      kind: 'join',
      payload: { dmCall: true, ring: true, display: 'Otro' },
    });
    expect(getDmCallState().incoming).toMatchObject({
      roomId: 'dmcall:dm:abc',
      conversationId: 'dm:abc',
      peerId: PEER.id,
      fromName: 'Otro',
    });
    expect(deps.ring).toHaveBeenCalled();

    acceptDmCall();
    expect(getDmCallState().incoming).toBeNull();
    expect(getDmCallState().active).toMatchObject({
      roomId: 'dmcall:dm:abc',
      peerId: PEER.id,
      peerName: 'Otro',
    });
    expect(deps.stopRing).toHaveBeenCalled();
  });

  it('rechazar avisa a quien llamó con una señal de salida', async () => {
    await initDmCallListener();
    deps.incomingHandler?.({
      roomId: 'dmcall:dm:abc',
      fromUser: PEER.id,
      toUser: ME,
      kind: 'join',
      payload: { dmCall: true, ring: true, display: 'Otro' },
    });
    declineDmCall();
    expect(getDmCallState().incoming).toBeNull();
    expect(deps.sendVoiceSignal).toHaveBeenCalledWith({
      roomId: 'dmcall:dm:abc',
      fromUser: ME,
      toUser: PEER.id,
      kind: 'leave',
      payload: { dmCall: true, declined: true },
    });
  });

  it('colgar cierra la llamada y avisa al otro lado', () => {
    startDmCall('dm:abc', PEER);
    deps.sendVoiceSignal.mockClear();
    endDmCall();
    expect(getDmCallState().active).toBeNull();
    expect(deps.sendVoiceSignal).toHaveBeenCalledWith({
      roomId: 'dmcall:dm:abc',
      fromUser: ME,
      toUser: PEER.id,
      kind: 'leave',
      payload: { dmCall: true, ended: true },
    });
  });

  it('si el otro rechaza o cuelga, el panel se cierra con aviso', async () => {
    await initDmCallListener();
    startDmCall('dm:abc', PEER);
    deps.incomingHandler?.({
      roomId: 'dmcall:dm:abc',
      fromUser: PEER.id,
      toUser: ME,
      kind: 'leave',
      payload: { dmCall: true, declined: true },
    });
    expect(getDmCallState().active).toBeNull();
    expect(getDmCallState().notice).toBe('Llamada rechazada');
  });

  it('las señales normales de voz no se confunden con una llamada', async () => {
    await initDmCallListener();
    deps.incomingHandler?.({
      roomId: 'voice:canal-1',
      fromUser: PEER.id,
      toUser: ME,
      kind: 'join',
      payload: { display: 'Otro' },
    });
    expect(getDmCallState().incoming).toBeNull();
    expect(deps.ring).not.toHaveBeenCalled();
  });
});
