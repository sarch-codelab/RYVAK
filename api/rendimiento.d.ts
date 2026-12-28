/** Tipos públicos de la función de medición de rendimiento de Vercel. */
export interface PerformanceEnvironment {
  [name: string]: string | undefined;
}

export type PerformanceMeasurement = Record<string, unknown>;
export type PerformanceMeasure = (origin: string) => Promise<PerformanceMeasurement>;

export interface PerformanceHandlerOptions {
  env?: PerformanceEnvironment;
  measure?: PerformanceMeasure;
  now?: () => number;
}

export function resolvePerformanceOrigin(env?: PerformanceEnvironment): string | null;
export function createPerformanceHandler(
  options?: PerformanceHandlerOptions,
): (req: unknown, res: unknown) => Promise<void>;

declare const handler: (req: unknown, res: unknown) => Promise<void>;
export default handler;
