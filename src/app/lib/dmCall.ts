/**
 * Llamadas de voz 1 a 1 desde un mensaje directo.
 *
 * Antes los botones de llamar y videollamar del chat privado no tenían
 * `onClick`: se pulsaban y no pasaba nada. Aquí está el flujo real:
 *
 *  1. Quien llama abre el panel de voz en la sala `dmcall:<conversación>` y
 *     manda una señal de aviso al otro usuario por `nx_voice_signals`.
 *  2. El otro recibe el aviso en vivo (escucha global, sin estar en la sala),
 *     acepta y entra en la misma sala con `VoicePanel`.
 *  3. A partir de ahí suena el WebRTC de siempre (malla o SFU): audio real.
 *  4. Rechazar o colgar manda una señal para cerrar el panel del otro lado.
 */
import { useSyncExternalStore } from 'react';
import { getRemoteUserId, getState, hasBackendSession } from '../store/store';
import { isBackendConfigured } from './supabaseClient';
import { sendVoiceSignal, subscribeIncomingVoiceSignals } from './backend';
import { ring, stopRing } from './ringtone';
import { playCallSound } from './callSounds';

export interface DmCall {
  roomId: string;
  conversationId: string;
  /** A quién se llama (o de quién viene la llamada). */
  peerId: string;
  peerName: string;
}

export interface DmCallState {
  active: DmCall | null;
  incoming: (DmCall & { fromName: string }) | null;
  notice: string | null;
}

let state: DmCallState = { active: null, incoming: null, notice: null };
const listeners = new Set<() => void>();

function setState(updater: (prev: DmCallState) => DmCallState): void {
  state = updater(state);
  listeners.forEach((l) => l());
}

export function subscribeDmCall(callback: () => void): () => void {
  listeners.add(callback);
  return () => listeners.delete(callback);
}

export function getDmCallState(): DmCallState {
  return state;
}

export function useDmCallState(): DmCallState {
  return useSyncExternalStore(subscribeDmCall, getDmCallState, getDmCallState);
}

export function resetDmCallForTests(): void {
  state = { active: null, incoming: null, notice: null };
  listeners.forEach((l) => l());
}

export function clearDmCallNotice(): void {
  if (state.notice === null) return;
  setState((s) => ({ ...s, notice: null }));
}

export function dmCallRoomId(conversationId: string): string {
  return `dmcall:${conversationId}`;
}

function myId(): string | null {
  if (!isBackendConfigured() || !hasBackendSession()) return null;
  return getRemoteUserId();
}

/**
 * Empieza una llamada. Devuelve `false` si no hay sesión real: sin cuenta no
 * hay a quién avisar y no se finge una llamada.
 */
export function startDmCall(conversationId: string, peer: { id: string; name: string }): boolean {
  const me = myId();
  if (!me || !conversationId.startsWith('dm:')) {
    setState((s) => ({
      ...s,
      notice: 'Inicia sesión con tu cuenta para llamar a otro usuario.',
    }));
    return false;
  }
  const roomId = dmCallRoomId(conversationId);
  const call: DmCall = { roomId, conversationId, peerId: peer.id, peerName: peer.name };
  setState((s) => ({ ...s, active: call, incoming: null, notice: null }));
  playCallSound('dial');

  const display = getState().profile.name || 'Alguien';
  void sendVoiceSignal({
    roomId,
    fromUser: me,
    toUser: peer.id,
    kind: 'join',
    payload: { dmCall: true, ring: true, display },
  });
  return true;
}

/** Acepta la llamada entrante: entra en la misma sala que quien llamó. */
export function acceptDmCall(): void {
  const incoming = state.incoming;
  if (!incoming) return;
  stopRing();
  playCallSound('connect');
  setState((s) => ({
    ...s,
    active: {
      roomId: incoming.roomId,
      conversationId: incoming.conversationId,
      peerId: incoming.peerId,
      peerName: incoming.fromName,
    },
    incoming: null,
    notice: null,
  }));
}

/** Rechaza la llamada entrante y avisa a quien llamó. */
export function declineDmCall(): void {
  const incoming = state.incoming;
  if (!incoming) return;
  stopRing();
  playCallSound('decline');
  const me = myId();
  if (me) {
    void sendVoiceSignal({
      roomId: incoming.roomId,
      fromUser: me,
      toUser: incoming.peerId,
      kind: 'leave',
      payload: { dmCall: true, declined: true },
    });
  }
  setState((s) => ({ ...s, incoming: null, notice: null }));
}

/** Cuelga la llamada activa y avisa al otro lado. */
export function endDmCall(message: string | null = null): void {
  const active = state.active;
  const me = myId();
  if (active && me) {
    void sendVoiceSignal({
      roomId: active.roomId,
      fromUser: me,
      toUser: active.peerId,
      kind: 'leave',
      payload: { dmCall: true, ended: true },
    });
  }
  stopRing();
  playCallSound('hangup');
  setState((s) => ({ ...s, active: null, notice: message }));
}

/**
 * Escucha avisos de llamada de mensajes directos. La app la llama al iniciar
 * sesión; devuelve la limpieza.
 */
export async function initDmCallListener(): Promise<() => void> {
  const me = myId();
  if (!me) return () => undefined;

  return subscribeIncomingVoiceSignals(me, (signal) => {
    if (signal.fromUser === me) return;
    const payload = (signal.payload ?? {}) as {
      dmCall?: boolean;
      ring?: boolean;
      declined?: boolean;
      ended?: boolean;
      display?: string;
    };
    if (!payload.dmCall) return;

    if (signal.kind === 'join' && payload.ring) {
      const conversationId = signal.roomId.replace(/^dmcall:/, '');
      const fromName = payload.display?.trim() || 'Alguien';
      // Si ya estoy hablando con esa persona, no suena otra vez.
      if (state.active && state.active.roomId === signal.roomId) return;
      setState((s) => ({
        ...s,
        incoming: {
          roomId: signal.roomId,
          conversationId,
          peerId: signal.fromUser,
          peerName: fromName,
          fromName,
        },
      }));
      void ring();
      return;
    }

    if (signal.kind === 'leave' && (payload.declined || payload.ended)) {
      if (state.incoming && state.incoming.peerId === signal.fromUser) {
        stopRing();
        playCallSound('hangup');
        setState((s) => ({ ...s, incoming: null }));
      }
      if (state.active && state.active.peerId === signal.fromUser) {
        stopRing();
        playCallSound(payload.declined ? 'decline' : 'hangup');
        setState((s) => ({
          ...s,
          active: null,
          notice: payload.declined ? 'Llamada rechazada' : 'Llamada finalizada',
        }));
      }
    }
  });
}
