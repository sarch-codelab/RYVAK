/**
 * Sonidos cortos de una llamada: marcar, aceptar, rechazar, colgar, silenciar.
 *
 * Se sintetizan con Web Audio (osciladores), así que no hacen falta archivos
 * nuevos ni descargas. El tono de llamada entrante sigue siendo el WAV de
 * `ringtone.ts`.
 *
 * En iPhone el audio no suena hasta que hay un toque en la pantalla. Por eso
 * `installCallAudioUnlock` se engancha al primer toque/tecla: desbloquea el
 * AudioContext y reproduce un silencio corto para que el navegador permita
 * después el tono de llamada y los avisos sin gesto.
 */
import { isRingtoneEnabled } from './ringtone';

export type CallCue = 'dial' | 'connect' | 'decline' | 'hangup' | 'mute' | 'unmute';

let ctx: AudioContext | null = null;
let unlocked = false;
/** Silencio de 20 ms en WAV: desbloquea el audio de iOS dentro del gesto. */
const SILENCE =
  'data:audio/wav;base64,UklGRiQAAABXQVZFZm10IBAAAAABAAEAQB8AAEAfAAABAAgAZGF0YQAAAAA=';

type Tone = { f: number; at: number; dur: number };

const PATTERNS: Record<CallCue, Tone[]> = {
  // Marcar: dos pitidos suaves.
  dial: [
    { f: 440, at: 0, dur: 0.12 },
    { f: 440, at: 0.18, dur: 0.12 },
  ],
  // Entrar/aceptar: tres notas que suben.
  connect: [
    { f: 523, at: 0, dur: 0.12 },
    { f: 659, at: 0.12, dur: 0.12 },
    { f: 784, at: 0.24, dur: 0.2 },
  ],
  // Rechazar: dos notas que bajan, secas.
  decline: [
    { f: 392, at: 0, dur: 0.14 },
    { f: 294, at: 0.14, dur: 0.22 },
  ],
  // Colgar: tono grave, más largo.
  hangup: [
    { f: 330, at: 0, dur: 0.14 },
    { f: 247, at: 0.15, dur: 0.28 },
  ],
  mute: [{ f: 330, at: 0, dur: 0.14 }],
  unmute: [{ f: 660, at: 0, dur: 0.14 }],
};

function getContext(): AudioContext | null {
  if (typeof window === 'undefined') return null;
  try {
    if (!ctx) {
      const Ctor =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctor) return null;
      ctx = new Ctor();
    }
    return ctx;
  } catch {
    return null;
  }
}

function prefersSilence(): boolean {
  try {
    return (
      window.matchMedia?.('(prefers-reduced-motion: reduce)').matches === true ||
      window.matchMedia?.('(prefers-reduced-audio: reduce)').matches === true
    );
  } catch {
    return false;
  }
}

/** Desbloquea el audio dentro de un gesto del usuario. Se puede llamar varias veces. */
export async function unlockCallAudio(): Promise<void> {
  try {
    const context = getContext();
    if (context && context.state === 'suspended') await context.resume();
    if (!unlocked && typeof Audio !== 'undefined') {
      unlocked = true;
      try {
        const silent = new Audio(SILENCE);
        silent.volume = 0.01;
        await silent.play();
        silent.pause();
      } catch {
        unlocked = false;
      }
    }
  } catch {
    /* sin audio disponible: se ignora */
  }
}

/**
 * Escucha el primer toque o tecla de la app y desbloquea el audio. Devuelve la
 * limpieza (los oyentes se quitan solos al primer gesto).
 */
export function installCallAudioUnlock(): () => void {
  if (typeof window === 'undefined') return () => undefined;
  const events: (keyof WindowEventMap)[] = ['pointerdown', 'touchstart', 'keydown'];
  let removed = false;
  const remove = () => {
    if (removed) return;
    removed = true;
    for (const name of events) window.removeEventListener(name, handler, true);
  };
  const handler = () => {
    void unlockCallAudio();
    remove();
  };
  for (const name of events) window.addEventListener(name, handler, { capture: true, passive: true });
  return remove;
}

/** Reproduce un aviso corto. Nunca lanza y respeta el silencio del tono. */
export function playCallSound(cue: CallCue): void {
  if (!isRingtoneEnabled() || prefersSilence()) return;
  const context = getContext();
  if (!context) return;

  const run = () => {
    try {
      const now = context.currentTime;
      for (const tone of PATTERNS[cue]) {
        const osc = context.createOscillator();
        const gain = context.createGain();
        osc.type = 'sine';
        osc.frequency.value = tone.f;
        gain.gain.setValueAtTime(0.0001, now + tone.at);
        gain.gain.linearRampToValueAtTime(0.16, now + tone.at + 0.012);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + tone.at + tone.dur);
        osc.connect(gain).connect(context.destination);
        osc.start(now + tone.at);
        osc.stop(now + tone.at + tone.dur + 0.03);
      }
    } catch {
      /* audio bloqueado o cerrado: silencio */
    }
  };

  if (context.state === 'suspended') {
    void context
      .resume()
      .then(run)
      .catch(() => undefined);
  } else {
    run();
  }
}

/** Solo para pruebas. */
export function __resetCallSoundsForTests(): void {
  ctx = null;
  unlocked = false;
}
