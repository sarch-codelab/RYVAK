import { Suspense, lazy, useEffect } from 'react';
import { Phone, PhoneOff } from 'lucide-react';
import {
  acceptDmCall,
  clearDmCallNotice,
  declineDmCall,
  endDmCall,
  useDmCallState,
} from '../lib/dmCall';

const VoicePanel = lazy(() => import('./voice/VoicePanel').then((m) => ({ default: m.VoicePanel })));

/**
 * Capa global de llamadas 1 a 1.
 *
 * Se monta una sola vez en la app: el aviso de llamada entrante y el panel de
 * voz siguen vivos aunque cambies de canal o de sección.
 */
export function DmCallLayer() {
  const { active, incoming, notice } = useDmCallState();

  useEffect(() => {
    if (!notice) return;
    const timer = window.setTimeout(() => clearDmCallNotice(), 3500);
    return () => window.clearTimeout(timer);
  }, [notice]);

  return (
    <>
      {incoming && !active && (
        <div
          role="alertdialog"
          aria-label={`Llamada entrante de ${incoming.fromName}`}
          className="fixed top-[calc(0.75rem+var(--safe-top,0px))] left-1/2 -translate-x-1/2 z-[90] w-[min(24rem,calc(100vw-1.5rem))] rounded-2xl border border-white/10 bg-(--app-bg-3) shadow-2xl p-3"
        >
          <div className="flex items-center gap-3 min-w-0">
            <span className="relative w-11 h-11 rounded-full bg-[#A3F51E]/15 text-[#A3F51E] flex items-center justify-center flex-shrink-0">
              <Phone className="w-5 h-5 animate-pulse" aria-hidden />
            </span>
            <div className="min-w-0 flex-1">
              <p className="text-[10px] font-bold uppercase tracking-wider text-[#A3F51E]">
                Llamada entrante
              </p>
              <p className="text-base font-bold text-(--app-text) leading-tight break-words">
                {incoming.fromName}
              </p>
              <p className="text-xs text-(--app-text)/55">Llamada de voz</p>
            </div>
          </div>
          <div className="mt-3 grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={declineDmCall}
              className="h-11 rounded-xl bg-[#F04452]/15 border border-[#F04452]/30 text-[#F04452] hover:bg-[#F04452]/25 text-sm font-semibold flex items-center justify-center gap-2"
            >
              <PhoneOff className="w-4 h-4" aria-hidden />
              Rechazar
            </button>
            <button
              type="button"
              onClick={acceptDmCall}
              className="h-11 rounded-xl bg-[#A3F51E] text-[#0A0A0B] hover:bg-[#8fd81a] text-sm font-bold flex items-center justify-center gap-2"
            >
              <Phone className="w-4 h-4" aria-hidden />
              Aceptar
            </button>
          </div>
        </div>
      )}

      {notice && (
        <div
          role="status"
          className="fixed bottom-[calc(4.5rem+env(safe-area-inset-bottom,0px))] md:bottom-4 left-1/2 -translate-x-1/2 z-[90] px-4 py-2.5 rounded-xl border border-white/10 bg-(--app-bg-3) text-xs font-medium text-(--app-text) shadow-xl"
        >
          {notice}
        </div>
      )}

      {active && (
        <Suspense fallback={null}>
          <VoicePanel
            roomId={active.roomId}
            roomName={`Llamada con ${active.peerName}`}
            displayName="Tú"
            onClose={() => endDmCall()}
          />
        </Suspense>
      )}
    </>
  );
}
