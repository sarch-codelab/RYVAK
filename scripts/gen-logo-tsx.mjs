/**
 * Genera `src/app/components/brand/wordmarkPaths.ts` desde el SVG canónico.
 *
 * El path del wordmark estuvo copiado a mano en dos sitios (la landing y este
 * componente) y en cada uno se quedó una versión distinta. Mantener el SVG
 * como fuente única evita que la app vuelva a pintar un trazado obsoleto.
 *
 * Uso: `npm run gen:logo`
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const svgPath = join(root, 'src/assets/brand/wordmark.svg');
const outPath = join(root, 'src/app/components/brand/wordmarkPaths.ts');

const svg = readFileSync(svgPath, 'utf8');
const paths = [...svg.matchAll(/<path\b[^>]*>/g)].map(([tag]) => tag);

function attribute(tag, name) {
  return tag.match(new RegExp(`\\b${name}="([^"]+)"`))?.[1];
}

function pathWithFill(fill) {
  const tag = paths.find((candidate) => attribute(candidate, 'fill') === fill);
  const d = tag && attribute(tag, 'd');

  if (!tag || !d) {
    throw new Error(`wordmark.svg no tiene un path con fill="${fill}" y atributo d`);
  }

  return { tag, d };
}

const letters = pathWithFill('currentColor');
const triangle = pathWithFill('#A3F51E');
const number = '[-+]?(?:\\d+\\.?\\d*|\\.\\d+)';
const translation = triangle.tag.match(
  new RegExp(`\\btransform="translate\\(\\s*(${number})[\\s,]+(${number})\\s*\\)"`),
);

if (!translation) {
  throw new Error('el triángulo de wordmark.svg debe usar transform="translate(x y)"');
}

const triangleOrigin = { x: Number(translation[1]), y: Number(translation[2]) };
if (!Number.isFinite(triangleOrigin.x) || !Number.isFinite(triangleOrigin.y)) {
  throw new Error('la posición del triángulo de wordmark.svg no es válida');
}

if (
  attribute(letters.tag, 'fill-rule') !== 'evenodd' ||
  attribute(triangle.tag, 'fill-rule') !== 'evenodd'
) {
  throw new Error('los paths de wordmark.svg deben conservar fill-rule="evenodd"');
}

// El trazado viejo empezaba con el contorno del marco completo. Si vuelve a
// colarse, se detecta al regenerar y no en producción.
if (letters.d.trimStart().startsWith('M 0 82')) {
  throw new Error('wordmark.svg tiene el trazado invertido (marco completo en vez de letras)');
}

const file = `/**
 * GENERADO — no editar a mano.
 *
 * Origen: src/assets/brand/wordmark.svg
 * Regenerar: npm run gen:logo
 *
 * El wordmark es un trazado propio, no una tipografía. Las letras toman el
 * color del contenedor (\`currentColor\`) y el triángulo de la A lleva su verde.
 */

/** Letras RYVAK, en el espacio de 1200x164 del arte original. */
export const WORDMARK_LETTERS =
  '${letters.d}';

/** Triángulo verde de la A. Se dibuja con un desplazamiento a su posición. */
export const WORDMARK_TRIANGLE =
  '${triangle.d}';

/** Dónde va el triángulo dentro del lienzo de 1200x164. */
export const TRIANGLE_ORIGIN = { x: ${triangleOrigin.x}, y: ${triangleOrigin.y} } as const;

/** Proporción alto/ancho del wordmark, para reservar espacio sin saltos. */
export const WORDMARK_RATIO = 164 / 1200;
`;

writeFileSync(outPath, file);
console.log(`  wordmarkPaths.ts: ${(Buffer.byteLength(file) / 1024).toFixed(1)} KB`);
console.log(`  letras: ${letters.d.length} caracteres`);
