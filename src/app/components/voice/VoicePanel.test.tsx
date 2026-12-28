import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { cleanup, render, waitFor } from '@testing-library/react';

const mocks = vi.hoisted(() => ({
  currentSession: vi.fn(),
  upsertVoicePresence: vi.fn(),
  leaveVoicePresence: vi.fn(),
  listVoicePresence: vi.fn(),
  subscribeVoicePresence: vi.fn(),
  join: vi.fn(),
  destroy: vi.fn(),
}));

vi.mock('../../lib/supabaseClient', () => ({
  isBackendConfigured: () => true,
}));

vi.mock('../../lib/backend', () => ({
  currentAccessToken: vi.fn(),
  currentSession: mocks.currentSession,
  leaveVoicePresence: mocks.leaveVoicePresence,
  listVoicePresence: mocks.listVoicePresence,
  sendVoiceSignal: vi.fn(),
  subscribeVoicePresence: vi.fn(),
  subscribeVoiceSignals: vi.fn(),
  upsertVoicePresence: mocks.upsertVoicePresence,
}));

vi.mock('../../lib/sfu', () => ({
  isSfuConfigured: () => false,
}));

vi.mock('../../lib/ringtone', () => ({
  getRingtoneVolume: () => 0.5,
  isRingtoneEnabled: () => true,
  ring: vi.fn(),
  setRingtoneEnabled: vi.fn(),
  setRingtoneVolume: vi.fn(),
  startTone: vi.fn(),
  stopRing: vi.fn(),
}));

vi.mock('../../lib/voice', () => {
  class VoiceEngine {
    setPrefs = vi.fn();
    isMuted = () => false;
    isDeafened = () => false;
    join = mocks.join;
    destroy = mocks.destroy;
    getTransport = () => 'mesh';
    getPeers = () => [];
    getSfuLatency = () => null;
    getScreenStream = () => null;
    getRemoteScreen = () => null;
    isSharingScreen = () => false;
    startScreenShare = async () => false;
    stopScreenShare = async () => undefined;
    toggleMute = () => false;
    toggleDeafen = () => false;
    switchInput = async () => false;
  }

  return {
    DEFAULT_VOICE_PREFS: {
      noiseSuppression: true,
      echoCancellation: true,
      autoGainControl: true,
      outputVolume: 1,
    },
    VoiceEngine,
    isTurnConfigured: () => false,
    isVoiceSupported: () => true,
    listAudioInputs: async () => [],
  };
});

import { VoicePanel } from './VoicePanel';

const USER_ID = '11111111-1111-4111-8111-111111111111';
const ROOM_ID = 'voice:22222222-2222-4222-8222-222222222222';

beforeEach(() => {
  mocks.currentSession.mockResolvedValue({
    id: USER_ID,
    displayName: 'Nombre de perfil',
    email: null,
    handle: 'perfil',
    avatarUrl: null,
  });
  mocks.upsertVoicePresence.mockResolvedValue({ ok: true, data: undefined });
  mocks.leaveVoicePresence.mockResolvedValue(undefined);
  mocks.listVoicePresence.mockResolvedValue({ ok: true, data: [] });
  mocks.subscribeVoicePresence.mockResolvedValue(() => undefined);
  mocks.join.mockResolvedValue(true);
});

afterEach(() => {
  cleanup();
  vi.clearAllMocks();
});

describe('VoicePanel: frontera del fallback mesh', () => {
  it('publica y configura el motor con el UUID de sesión, nunca con el id local "me"', async () => {
    const { unmount } = render(
      <VoicePanel roomId={ROOM_ID} roomName="General" displayName="Tú" onClose={vi.fn()} />,
    );

    await waitFor(() => {
      expect(mocks.upsertVoicePresence).toHaveBeenCalledWith(
        expect.objectContaining({
          roomId: ROOM_ID,
          userId: USER_ID,
          display: 'Nombre de perfil',
        }),
      );
      expect(mocks.join).toHaveBeenCalledWith(expect.objectContaining({ userId: USER_ID }));
    });

    unmount();
    expect(mocks.leaveVoicePresence).toHaveBeenCalledWith(ROOM_ID, USER_ID);
  });

  it('no abre el motor ni pide micrófono cuando RLS niega la presencia', async () => {
    mocks.upsertVoicePresence.mockResolvedValueOnce({ ok: false, error: 'permission denied' });

    const view = render(
      <VoicePanel roomId={ROOM_ID} roomName="General" displayName="Tú" onClose={vi.fn()} />,
    );

    await waitFor(() => {
      expect(view.getByText('No tienes acceso a este canal de voz.')).toBeTruthy();
    });
    expect(mocks.join).not.toHaveBeenCalled();
    expect(mocks.leaveVoicePresence).not.toHaveBeenCalled();
  });
});
