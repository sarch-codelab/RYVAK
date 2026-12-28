import { describe, expect, it, vi } from 'vitest';
import { createPerformanceHandler, resolvePerformanceOrigin } from '../../../api/rendimiento.js';

/** El endpoint abre Chromium: estas pruebas no lo lanzan, inyectan la medición. */
function makeResponse() {
  const response = {
    statusCode: 200,
    headers: {} as Record<string, string>,
    body: undefined as unknown,
    setHeader(name: string, value: string) {
      response.headers[name] = value;
    },
    status(code: number) {
      response.statusCode = code;
      return response;
    },
    json(body: unknown) {
      response.body = body;
    },
  };
  return response;
}

describe('origen de la medición remota', () => {
  it('prioriza un origen configurado y normaliza las variables de Vercel', () => {
    expect(
      resolvePerformanceOrigin({
        RYVAK_PERFORMANCE_ORIGIN: 'https://medicion.ryvak.example/ruta-que-no-se-usa',
        VERCEL_PROJECT_PRODUCTION_URL: 'otro.ryvak.example',
      }),
    ).toBe('https://medicion.ryvak.example');
    expect(resolvePerformanceOrigin({ VERCEL_PROJECT_PRODUCTION_URL: 'ryvak.example' })).toBe(
      'https://ryvak.example',
    );
    expect(resolvePerformanceOrigin({ VERCEL_URL: 'preview-123.vercel.app' })).toBe(
      'https://preview-123.vercel.app',
    );
  });

  it('rechaza orígenes inseguros o con credenciales', () => {
    expect(
      resolvePerformanceOrigin({ RYVAK_PERFORMANCE_ORIGIN: 'http://medicion.example' }),
    ).toBeNull();
    expect(
      resolvePerformanceOrigin({
        RYVAK_PERFORMANCE_ORIGIN: 'https://user:secret@medicion.example',
      }),
    ).toBeNull();
    expect(resolvePerformanceOrigin({ RYVAK_PERFORMANCE_ORIGIN: 'no es una url' })).toBeNull();
  });

  it('solo permite HTTP local durante desarrollo explícito', () => {
    expect(
      resolvePerformanceOrigin({
        NODE_ENV: 'development',
        RYVAK_PERFORMANCE_ORIGIN: 'http://localhost:3000',
      }),
    ).toBe('http://localhost:3000');
    expect(
      resolvePerformanceOrigin({
        NODE_ENV: 'development',
        RYVAK_PERFORMANCE_ORIGIN: 'http://otra-maquina.local',
      }),
    ).toBeNull();
  });
});

describe('endpoint de rendimiento', () => {
  const env = { RYVAK_PERFORMANCE_ORIGIN: 'https://ryvak.example' };
  const metrics = { escritorio: { interactiveMs: 120 }, movil: { interactiveMs: 190 } };

  it('no usa el Host de la petición para elegir el destino de Chromium', async () => {
    const measure = vi.fn(async () => metrics);
    const handler = createPerformanceHandler({ env, measure });
    const response = makeResponse();

    await handler({ method: 'GET', headers: { host: 'attacker.example' } }, response);

    expect(measure).toHaveBeenCalledOnce();
    expect(measure).toHaveBeenCalledWith('https://ryvak.example');
    expect(response.statusCode).toBe(200);
  });

  it('no lanza Chromium sin un origen de despliegue configurado', async () => {
    const measure = vi.fn(async () => metrics);
    const handler = createPerformanceHandler({ env: {}, measure });
    const response = makeResponse();

    await handler({ method: 'GET', headers: { host: 'attacker.example' } }, response);

    expect(response.statusCode).toBe(503);
    expect(measure).not.toHaveBeenCalled();
  });

  it('solo admite GET', async () => {
    const measure = vi.fn(async () => metrics);
    const handler = createPerformanceHandler({ env, measure });
    const response = makeResponse();

    await handler({ method: 'POST' }, response);

    expect(response.statusCode).toBe(405);
    expect(response.headers.allow).toBe('GET');
    expect(measure).not.toHaveBeenCalled();
  });

  it('comparte el Chromium en vuelo y reutiliza el resultado durante la ventana de caché', async () => {
    let timestamp = 1_000;
    let finishMeasurement: ((value: typeof metrics) => void) | undefined;
    const measurement = new Promise<typeof metrics>((resolve) => {
      finishMeasurement = resolve;
    });
    const measure = vi.fn(() => measurement);
    const handler = createPerformanceHandler({ env, measure, now: () => timestamp });
    const first = makeResponse();
    const second = makeResponse();

    const firstRequest = handler({ method: 'GET' }, first);
    const secondRequest = handler({ method: 'GET' }, second);
    await Promise.resolve();
    expect(measure).toHaveBeenCalledOnce();

    if (!finishMeasurement) throw new Error('La medición debió iniciar');
    finishMeasurement(metrics);
    await Promise.all([firstRequest, secondRequest]);

    expect((first.body as { cached: boolean }).cached).toBe(false);
    expect((second.body as { cached: boolean }).cached).toBe(false);

    timestamp += 1_000;
    const cached = makeResponse();
    await handler({ method: 'GET' }, cached);
    expect(measure).toHaveBeenCalledOnce();
    expect((cached.body as { cached: boolean }).cached).toBe(true);
  });
});
