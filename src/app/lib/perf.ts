/**
 * Capa de rendimiento.
 *
 * Objetivo del producto: ser medible-mente más liviano que la competencia.
 * Aquí se mide y se recorta el trabajo del cliente:
 *
 *  - Perfiles explícitos (máxima potencia / normal / alto rendimiento):
 *    menos blur, animaciones y trabajo visual cuando se necesita.
 *  - Lectura de hardware: `navigator.hardwareConcurrency`, `deviceMemory`,
 *    ahorro de batería y `prefers-reduced-motion` para informar y migrar la
 *    preferencia anterior, nunca para ocultar la elección de la persona.
 *  - Telemetría local de frames (FPS) y de memoria (Performance API).
 *
 * No hay dependencias: todo usa APIs estándar del navegador y degrada
 * sin lanzar excepciones si no existen.
 */

import { useSyncExternalStore } from 'react';

/**
 * Tres perfiles explícitos. No hay un modo que baje los FPS a propósito:
 * «alto rendimiento» es el que reduce trabajo para equipos modestos.
 */
export type PerfMode = 'power' | 'normal' | 'performance';
export type ResolvedPerf = PerfMode;

const PERF_MODE_KEY = 'app-perf-mode';
const PERF_LEVEL_KEY = 'app-perf-level';

export const PERF_MODE_LABEL: Record<PerfMode, string> = {
  power: 'Máxima potencia',
  normal: 'Normal',
  performance: 'Alto rendimiento',
};

export const PERF_MODE_HINT: Record<PerfMode, string> = {
  power: 'Todos los efectos, animaciones y experiencia visual completa',
  normal: 'Equilibrio para el uso diario',
  performance: 'Reduce efectos y nodos para priorizar fluidez y batería',
};

/* -------------------------------------------------------------------------- */
/* Detección de hardware                                                      */
/* -------------------------------------------------------------------------- */

interface NavigatorHints {
  hardwareConcurrency?: number;
  deviceMemory?: number;
  connection?: { saveData?: boolean };
}

export interface HardwareProfile {
  cores: number;
  memoryGb: number;
  reducedMotion: boolean;
  saveData: boolean;
  lowEnd: boolean;
}

/** Perfil de hardware. Todo opcional: si falta un dato se asume media. */
export function detectHardware(): HardwareProfile {
  const nav: NavigatorHints =
    typeof navigator === 'undefined' ? {} : (navigator as unknown as NavigatorHints);
  const cores = nav.hardwareConcurrency ?? 4;
  const memoryGb = nav.deviceMemory ?? 4;
  const reducedMotion =
    typeof window !== 'undefined' && typeof window.matchMedia === 'function'
      ? window.matchMedia('(prefers-reduced-motion: reduce)').matches
      : false;
  const saveData = Boolean(nav.connection?.saveData);

  // Umbral conservador: un móvil de gama media declara 4 núcleos y 2-4 GB.
  const lowEnd = cores <= 4 || memoryGb <= 2;

  return { cores, memoryGb, reducedMotion, saveData, lowEnd };
}

/* -------------------------------------------------------------------------- */
/* Store externo del modo de rendimiento (sin React en el módulo)             */
/* -------------------------------------------------------------------------- */

let currentMode: PerfMode = 'normal';
let currentResolved: ResolvedPerf = 'normal';
const perfListeners = new Set<() => void>();

function readStored(key: string): string | null {
  try {
    return localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStored(key: string, value: string): void {
  try {
    localStorage.setItem(key, value);
  } catch {
    /* almacenamiento no disponible: se mantiene en memoria */
  }
}

function resolve(mode: PerfMode): ResolvedPerf {
  return mode;
}

/**
 * Conserva la preferencia de instalaciones anteriores sin dejar un selector
 * fantasma de «automático»: elige una vez el equivalente más prudente.
 */
function migrateStoredMode(stored: string | null, hw: HardwareProfile): PerfMode | null {
  if (stored === 'power' || stored === 'normal' || stored === 'performance') return stored;
  if (stored === 'balanced') return 'normal';
  if (stored === 'max') return 'performance';
  if (stored === 'auto') {
    return hw.reducedMotion || hw.saveData || hw.lowEnd ? 'performance' : 'normal';
  }
  return null;
}

function applyToDocument(resolved: ResolvedPerf, hw: HardwareProfile) {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  root.setAttribute('data-perf', resolved);
  root.setAttribute('data-hardware', hw.lowEnd ? 'low' : 'high');
  root.style.setProperty(
    '--perf-blur',
    resolved === 'performance' ? '0px' : resolved === 'power' ? '16px' : '10px',
  );
}

function notify() {
  perfListeners.forEach((listener) => listener());
}

function recompute(hw: HardwareProfile = detectHardware()) {
  currentResolved = resolve(currentMode);
  applyToDocument(currentResolved, hw);
  writeStored(PERF_LEVEL_KEY, currentResolved);
  notify();
}

/** Carga inicial. Seguro de llamar más de una vez. */
export function initPerf(): void {
  const hw = detectHardware();
  const migrated = migrateStoredMode(readStored(PERF_MODE_KEY), hw);
  if (migrated) currentMode = migrated;
  // Escribe también la migración, para que no se evalúe cada vez que se abre.
  writeStored(PERF_MODE_KEY, currentMode);
  recompute(hw);
}

export function getPerfMode(): PerfMode {
  return currentMode;
}

export function getResolvedPerf(): ResolvedPerf {
  return currentResolved;
}

export function setPerfMode(mode: PerfMode): void {
  currentMode = mode;
  writeStored(PERF_MODE_KEY, mode);
  recompute();
}

export function subscribePerf(callback: () => void): () => void {
  perfListeners.add(callback);
  return () => perfListeners.delete(callback);
}

/** Hook: modo elegido + modo efectivo. */
export function usePerf(): { mode: PerfMode; resolved: ResolvedPerf } {
  const mode = useSyncExternalStore(subscribePerf, getPerfMode, getPerfMode);
  const resolved = useSyncExternalStore(subscribePerf, getResolvedPerf, getResolvedPerf);
  return { mode, resolved };
}

/* -------------------------------------------------------------------------- */
/* Medición de FPS (requestAnimationFrame, ventana de 1 s)                    */
/* -------------------------------------------------------------------------- */

export interface FpsSample {
  fps: number;
  /** ms del frame más lento de la ventana. */
  worstFrame: number;
}

/**
 * Mide FPS durante `durationMs`. Devuelve una promesa que se resuelve con la
 * media y el peor frame. Sirve para el panel de rendimiento y para comparar
 * contra la competencia con datos propios.
 */
export function measureFps(durationMs = 1000): Promise<FpsSample> {
  return new Promise((resolveSample) => {
    if (typeof requestAnimationFrame !== 'function') {
      resolveSample({ fps: 0, worstFrame: 0 });
      return;
    }
    let frames = 0;
    let worst = 0;
    let last = performance.now();
    const start = last;

    const tick = (now: number) => {
      const delta = now - last;
      last = now;
      if (delta > worst && frames > 0) worst = delta;
      frames += 1;
      if (now - start < durationMs) {
        requestAnimationFrame(tick);
      } else {
        const seconds = (now - start) / 1000;
        resolveSample({
          fps: Math.round(frames / seconds),
          worstFrame: Math.round(worst * 10) / 10,
        });
      }
    };
    requestAnimationFrame(tick);
  });
}

/* -------------------------------------------------------------------------- */
/* Memoria (solo Chromium; en el resto devuelve null)                         */
/* -------------------------------------------------------------------------- */

interface ChromiumMemory {
  usedJSHeapSize: number;
  jsHeapSizeLimit: number;
}

export function readHeapMb(): number | null {
  const perf = performance as Performance & { memory?: ChromiumMemory };
  if (!perf.memory) return null;
  return Math.round((perf.memory.usedJSHeapSize / 1024 / 1024) * 10) / 10;
}

/* -------------------------------------------------------------------------- */
/* Presupuesto de render de listas                                            */
/* -------------------------------------------------------------------------- */

/**
 * Recorta la lista de mensajes al presupuesto de nodos del perfil elegido.
 * El historial sigue disponible mediante «cargar anteriores»; solo se limita
 * el DOM vivo para cuidar memoria y layout.
 */
export function pageBudget(resolved: ResolvedPerf, requested: number): number {
  if (resolved === 'performance') return Math.min(requested, 20);
  if (resolved === 'normal') return Math.min(requested, 30);
  return requested;
}

/** ¿Conviene animar? Base para decisiones de UI sin consultar el DOM. */
export function canAnimate(resolved: ResolvedPerf): boolean {
  return resolved !== 'performance';
}
