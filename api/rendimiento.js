/**
 * Medición de rendimiento real, en Chrome de verdad.
 *
 * ## Por qué vive en el servidor
 *
 * Medir «cuánto tarda en abrir» desde una laptop rápida es mentira. Aquí se
 * abre la app en Chromium dentro de una función de Vercel, con CPU y memoria de
 * servidor y red real, y se recogen las métricas que el navegador ya calcula:
 * tiempo hasta el primer píxel, hasta poder pintar, hasta que la app responde,
 * y —lo que de verdad se nota— cuánto tarda en dejar de ser un spinner.
 *
 * ## Qué NO mide
 *
 * No es Lighthouse: no hay throttling de red ni de CPU, y el número de memoria
 * es `performance.memory` de Chromium, que es una estimación del heap de JS, no
 * la RAM total del proceso. Se dice en cada respuesta para no vender humo.
 *
 * Se ejecuta bajo demanda (`/api/rendimiento`) y se cachea 10 minutos: es una
 * medición de referencia, no una sonda permanente.
 */

import chromium from '@sparticuz/chromium';
import puppeteer from 'puppeteer-core';

const CACHE_MS = 10 * 60 * 1000;

/**
 * Obtiene un origen de una configuración de despliegue, nunca de una petición.
 *
 * `Host` es un encabezado que el cliente puede falsificar. Si se usara para
 * Puppeteer, un visitante podría hacer que la función navegara a otro destino.
 * Primero se respeta el valor explícito; los dos siguientes son variables de
 * entorno de confianza que Vercel rellena para el proyecto o el despliegue.
 */
export function resolvePerformanceOrigin(env = process.env) {
  const raw = [
    env.RYVAK_PERFORMANCE_ORIGIN,
    env.VERCEL_PROJECT_PRODUCTION_URL,
    env.VERCEL_URL,
  ].find((value) => typeof value === 'string' && value.trim());
  if (!raw) return null;

  try {
    const source = raw.trim();
    const url = new URL(/^https?:\/\//i.test(source) ? source : `https://${source}`);
    const localDevelopment =
      env.NODE_ENV === 'development' &&
      url.protocol === 'http:' &&
      ['localhost', '127.0.0.1', '[::1]'].includes(url.hostname);

    if (url.username || url.password || (!localDevelopment && url.protocol !== 'https:'))
      return null;
    return url.origin;
  } catch {
    return null;
  }
}

const run = async (origin) => {
  const executablePath = await chromium.executablePath();
  const browser = await puppeteer.launch({
    args: [...chromium.args, '--disable-gpu', '--no-zygote'],
    defaultViewport: { width: 1440, height: 900, deviceScaleFactor: 1 },
    executablePath,
    headless: true,
  });

  try {
    const page = await browser.newPage();
    // Un móvil no es una pantalla chica, es otra red: se mide también a 375 px.
    const results = {};

    for (const [label, viewport] of Object.entries({
      escritorio: { width: 1440, height: 900, deviceScaleFactor: 1 },
      movil: { width: 375, height: 812, deviceScaleFactor: 2, isMobile: true, hasTouch: true },
    })) {
      await page.setViewport(viewport);
      const client = await page.createCDPSession();
      await client.send('Performance.enable');

      const started = Date.now();
      await page.goto(`${origin}/app/`, { waitUntil: 'networkidle2', timeout: 45000 });

      /*
       * Hasta que la app deja de ser un spinner.
       *
       * Sin sesión esto es la pantalla de acceso (el `<main>` no se pinta), así
       * que se espera a cualquiera de las dos: lo que se mide es «cuánto tarda
       * en haber algo con lo que interactuar», no un selector concreto.
       */
      await page.waitForFunction(
        () =>
          document.querySelector('main, [role="main"]') ||
          document.querySelector('[data-app-ready]') ||
          // Pantalla de acceso: el campo de correo o el botón de entrar.
          document.querySelector(
            'input[type="email"], input[autocomplete="username"], button[type="submit"]',
          ),
        { timeout: 30000 },
      );
      const interactiveMs = Date.now() - started;

      const nav = await page.evaluate(() => {
        const [entry] = performance.getEntriesByType('navigation');
        const paint = performance.getEntriesByType('paint');
        const fcp = paint.find((p) => p.name === 'first-contentful-paint');
        return {
          ttfb: entry ? Math.round(entry.responseStart - entry.requestStart) : null,
          domContentLoaded: entry ? Math.round(entry.domContentLoadedEventEnd) : null,
          load: entry ? Math.round(entry.loadEventEnd) : null,
          firstPaint: paint[0] ? Math.round(paint[0].startTime) : null,
          firstContentfulPaint: fcp ? Math.round(fcp.startTime) : null,
        };
      });

      const metrics = await client.send('Performance.getMetrics');
      const metric = (name) => {
        const found = metrics.metrics.find((m) => m.name === name);
        return found ? found.value : null;
      };

      const heapMb = await page.evaluate(() =>
        performance.memory ? Math.round(performance.memory.usedJSHeapSize / 1024 / 1024) : null,
      );
      const resources = await page.evaluate(() => {
        const entries = performance.getEntriesByType('resource');
        return {
          count: entries.length,
          bytes: Math.round(
            entries.reduce((total, entry) => total + (entry.transferSize || 0), 0) / 1024,
          ),
        };
      });

      results[label] = {
        /** Lo que se siente: de la petición a la primera interacción posible. */
        interactiveMs,
        ...nav,
        /** Trabajo real del motor: menos es mejor. */
        jsHeapMb: heapMb,
        nodes: metric('Nodes'),
        jsEventListeners: metric('JSEventListeners'),
        /** Documentos y scripts descargados. */
        requests: resources.count,
        transferKb: resources.bytes,
      };
    }

    return results;
  } finally {
    await browser.close().catch(() => undefined);
  }
};

/**
 * Construye el handler con caché y trabajo en vuelo propios de una instancia.
 *
 * Si veinte usuarios llegan cuando expira la caché, todos esperan la misma
 * medición: se abre un solo Chromium en lugar de veinte. El CDN conserva la
 * respuesta entre instancias durante diez minutos mediante `s-maxage`.
 */
export function createPerformanceHandler({
  env = process.env,
  measure = run,
  now = () => Date.now(),
} = {}) {
  let cache = null;
  let pending = null;

  const payload = (value, cached) => ({
    ...value,
    cached,
    measuredAt: new Date(now()).toISOString(),
    runtime: process.version,
    /** Avisos para que nadie lea de más. */
    notes: [
      'Chromium real en Vercel, sin throttling de CPU ni de red.',
      'jsHeapMb es el heap de JavaScript del motor, no la RAM del proceso.',
      'interactiveMs = de la petición al primer elemento con el que se puede interactuar.',
    ],
  });

  return async function handler(req, res) {
    if (req.method && req.method !== 'GET') {
      res.setHeader('cache-control', 'no-store');
      res.setHeader('allow', 'GET');
      res.status(405).json({ error: 'Método no permitido' });
      return;
    }

    // Se mide solo un origen configurado por el despliegue, nunca req.headers.host.
    const origin = resolvePerformanceOrigin(env);
    if (!origin) {
      res.setHeader('cache-control', 'no-store');
      res.status(503).json({
        error: 'La medición no está configurada. Define RYVAK_PERFORMANCE_ORIGIN en el despliegue.',
      });
      return;
    }

    res.setHeader('cache-control', 's-maxage=600, stale-while-revalidate=60');
    if (cache && now() - cache.at < CACHE_MS) {
      res.status(200).json(payload(cache.value, true));
      return;
    }

    if (!pending) {
      pending = Promise.resolve()
        .then(() => measure(origin))
        .then((value) => {
          cache = { at: now(), value };
          return value;
        })
        .finally(() => {
          pending = null;
        });
    }

    try {
      const value = await pending;
      // Puede haber compartido una medición en vuelo, pero no es un resultado
      // viejo de caché: representa el mismo recorrido recién ejecutado.
      res.status(200).json(payload(value, false));
    } catch (error) {
      res.status(500).json({ error: error instanceof Error ? error.message : 'Falló la medición' });
    }
  };
}

export default createPerformanceHandler();
