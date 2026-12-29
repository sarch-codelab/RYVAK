# Contribuir a RYVAK

Gracias por querer ayudar. Este repositorio acepta issues y pull requests en español o inglés.

## Antes de empezar

- Revisa los issues abiertos para no duplicar trabajo.
- Para cambios grandes (nuevas vistas, cambios en el esquema de Supabase, voz o bots), abre primero un issue y
  acordamos el enfoque.
- Respeta el [Código de conducta](./CODE_OF_CONDUCT.md) y las reglas de marca de [BRAND.md](./BRAND.md).

## Preparar el entorno

```bash
npm install
npm run dev
```

Necesitas Node 20 o superior. Sin variables de entorno la app funciona en modo local; para probar Supabase,
crea un `.env` a partir de `.env.example` como se explica en el [README](./README.md#-empezar).

## Cambios en la base de datos

El esquema vive en `supabase/`:

- `schema.sql` es la foto completa del esquema (incluye lo de `bots.sql`).
- `bots.sql` contiene las tablas, RLS y RPC de RYVAK Developer.
- `voice.sql` contiene lo necesario para la voz.

Si cambias `bots.sql`, mantén `schema.sql` sincronizado (la sección de bots de `schema.sql` debe coincidir con
`bots.sql`) y explica en el pull request qué migración hay que aplicar en Supabase.

## Antes de abrir el pull request

```bash
npm run lint
npm run typecheck
npm test
npm run build
```

El CI de GitHub Actions ejecuta lo mismo. Un pull request con warnings de lint o pruebas en rojo no se fusiona.

- Añade pruebas cuando cambies lógica (hay ejemplos en `src/app/**/*.test.ts(x)`).
- No subas `.env`, claves ni datos reales de usuarios.
- Mantén el texto visible en español y con frases cortas.
- Para cambios visuales, adjunta una captura de escritorio y otra de móvil.

## Estilo

- TypeScript estricto, componentes funcionales y Tailwind con los tokens de tema (`--app-*`).
- Comentarios que expliquen **por qué**, no lo que ya dice el código.
- Prettier: `npm run format`.

## Licencia

Al enviar una contribución aceptas que se publique con la [licencia MIT](./LICENSE) del proyecto.
