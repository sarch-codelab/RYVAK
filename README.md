<p align="center">
  <img src="docs/screenshots/hero.png" alt="RYVAK — Built for players. Sin lag." width="100%" />
</p>

<h1 align="center">RYVAK</h1>

<p align="center">
  <strong>Chat de comunidades para gamers</strong> con servidores, canales, mensajes directos, voz WebRTC,
  búsqueda de squad, torneos con bracket, seguridad para menores y bots con API, webhooks y comandos de barra.
</p>

<p align="center">
  <a href="https://github.com/sarch-codelab/RYVAK/actions/workflows/ci.yml"><img src="https://img.shields.io/github/actions/workflow/status/sarch-codelab/RYVAK/ci.yml?branch=main&label=CI&style=flat-square" alt="Estado de CI" /></a>
  <a href="./LICENSE"><img src="https://img.shields.io/badge/license-MIT-A3F51E?style=flat-square" alt="Licencia MIT" /></a>
  <img src="https://img.shields.io/badge/React-18-7C3AED?style=flat-square&logo=react&logoColor=white" alt="React 18" />
  <img src="https://img.shields.io/badge/TypeScript-5.6-3178C6?style=flat-square&logo=typescript&logoColor=white" alt="TypeScript" />
  <img src="https://img.shields.io/badge/Vite-6-646CFF?style=flat-square&logo=vite&logoColor=white" alt="Vite" />
  <img src="https://img.shields.io/badge/Supabase-opcional-3ECF8E?style=flat-square&logo=supabase&logoColor=white" alt="Supabase" />
  <img src="https://img.shields.io/badge/PWA-instalable-A3F51E?style=flat-square" alt="PWA" />
</p>

<p align="center">
  <a href="https://ryvak-app.vercel.app"><strong>Probar RYVAK →</strong></a>
  &nbsp;·&nbsp;
  <a href="./ESTRATEGIA-GAMER.md">Estrategia de producto</a>
  &nbsp;·&nbsp;
  <a href="./docs/comparativa-discord.md">Comparativa</a>
  &nbsp;·&nbsp;
  <a href="./BRAND.md">Marca</a>
</p>

---

## ¿Qué es RYVAK?

**RYVAK** (se pronuncia «raivak») es una aplicación web de chat para comunidades y jugadores, pensada como
alternativa propia a Discord: **ligera, con identidad gamer y sin que te baje los FPS**. Funciona en el
navegador, se instala como PWA y puede arrancar **sin backend** en modo local para probarla al instante.

No es solo una maqueta: los mensajes, reacciones, llamadas de voz, torneos, perfiles y bots hablan con una
base de datos real (**Supabase** con Row Level Security) cuando hay backend configurado.

| | |
|---|---|
| 🌐 **Demo** | [ryvak-app.vercel.app](https://ryvak-app.vercel.app) |
| 🧩 **App** | [ryvak-app.vercel.app/app](https://ryvak-app.vercel.app/app/) |
| 📜 **Licencia** | [MIT](./LICENSE) |
| 🛠️ **Stack** | React 18 · TypeScript · Vite · Tailwind CSS 4 · Supabase · WebRTC · Node |
| 🎮 **Keywords** | chat para gamers, alternativa a Discord, servidores, voz WebRTC, LFG, torneos, bots, webhooks, comandos `/`, Supabase, PWA |

## 📸 Capturas

<p align="center">
  <img src="docs/screenshots/landing.jpg" alt="Landing de RYVAK" width="100%" />
</p>

<table>
  <tr>
    <td width="50%"><img src="docs/screenshots/chat.jpg" alt="Chat de canal con bot y etiqueta BOT" width="100%" /></td>
    <td width="50%"><img src="docs/screenshots/commands.jpg" alt="Autocompletado de comandos de barra con /" width="100%" /></td>
  </tr>
  <tr>
    <td width="50%"><img src="docs/screenshots/developer-events.jpg" alt="Panel RYVAK Developer: webhooks y actividad" width="100%" /></td>
    <td width="50%"><img src="docs/screenshots/developer-commands.jpg" alt="Panel RYVAK Developer: comandos de barra" width="100%" /></td>
  </tr>
</table>

<p align="center">
  <img src="docs/screenshots/mobile.jpg" alt="RYVAK en móvil con los comandos de barra" width="300" />
</p>

## ✨ Funciones

### Chat y comunidades
- **Servidores y canales** de texto y voz, con URL compartible (`#/c/:servidor/:canal`).
- **Mensajes** con edición, borrado, respuestas citadas, reacciones, adjuntos y scroll infinito.
- **Mensajes directos** con contador de no leídos.
- **Roles** (dueño, admin, miembro), invitaciones y lista de miembros en vivo.
- **Tiempo real** con Supabase Realtime y reconciliación de mensajes optimistas.
- **Perfil** con avatar, banner, color de acento y personalización gamer.

### Capa gamer
- **Buscar grupo (LFG)**: matchmaking por juego, región, rango, roles y horario.
- **Torneos con bracket**: equipos, inscripción, resultados y avance automático.
- **Voz WebRTC real**: malla P2P para grupos pequeños y SFU propio para grupos grandes, con medidor de
  micrófono, mute, ensordecer y supresión de ruido. Ver [VOZ.md](./VOZ.md) y [SFU.md](./SFU.md).
- **Seguridad**: mensajes directos solo de amigos por defecto, modo menor, aviso de enlaces de estafa,
  reportes y dominio bloqueados.
- **Rendimiento medible**: modo liviano automático, medición de FPS y memoria en `#/rendimiento`.
- **Acceso**: correo y contraseña (entrada inmediata), Discord por OAuth y **cuenta de InfiniHon**
  (Edge Function `infinihon-auth`; ver [AUTH-GUIA.md](./AUTH-GUIA.md#6-acceso-con-infinihon)).

### RYVAK Developer (bots para todos)
Un portal propio, como Discord Developer, donde cualquier usuario crea sus apps y bots:

- **Apps y bots** con cuenta técnica, token `ryv_…` (se muestra una vez y se guarda solo como hash SHA-256) y
  regeneración de token.
- **Invitación a servidores** con permisos por bot: `read_messages`, `send_messages`, `manage_messages`,
  `add_reactions`, `read_members`.
- **API de bots** por RPC (`nx_bot_api`): leer espacios y canales, leer y enviar mensajes, editar y borrar los
  propios, y añadir o quitar reacciones.
- **Límite de uso**: 120 llamadas por minuto y por bot.
- **Webhooks firmados**: eventos `message.created`, `message.deleted` y `command.invoked`, con firma
  `X-RYVAK-Signature: sha256=<HMAC-SHA256>` y entrega con `pg_net`.
- **Registro de actividad**: últimas llamadas a la API y envíos de webhooks.
- **Comandos de barra (`/`)**: se registran en el panel, se autocompletan al escribir «/» en el chat y avisan
  al webhook del bot cuando alguien los usa.

```bash
# Ejemplo: un bot envía un mensaje a un canal
curl -X POST "$SUPABASE_URL/rest/v1/rpc/nx_bot_api" \
  -H "apikey: $SUPABASE_ANON_KEY" \
  -H "Content-Type: application/json" \
  -d '{
    "p_token": "ryv_...",
    "p_method": "POST",
    "p_path": "channels/<channel_id>/messages",
    "p_body": { "content": "Hola desde mi bot" }
  }'
```

Las reglas, tablas y funciones SQL viven en [`supabase/bots.sql`](./supabase/bots.sql) y están incluidas en
[`supabase/schema.sql`](./supabase/schema.sql).

## 🏗️ Stack y arquitectura

| Capa | Tecnología |
|---|---|
| Interfaz | React 18, TypeScript 5.6, Tailwind CSS 4, lucide-react |
| Estado | Store propio con `useSyncExternalStore` (sin librería externa) |
| Build | Vite 6 · salida estática · PWA con service worker |
| Backend opcional | Supabase (Postgres + RLS + Realtime + Auth) |
| Voz | WebRTC (malla P2P y SFU propio con `ws` y JWT de Supabase) |
| Servicios auxiliares | `api/imagen.js` (banner por enlace), `api/rendimiento.js`, `server/push.mjs` (web push) |
| Pruebas | Vitest · Testing Library · Playwright para comprobaciones de build |

```
.
├── src/app/                  # Aplicación React
│   ├── components/           # Chat, canales, DM, developer, LFG, torneos, perfil, voz…
│   ├── lib/                  # Backend, Supabase, bots, voz, rendimiento, utilidades
│   ├── store/                # Estado, router por hash, datos iniciales
│   └── types/                # Modelo de datos
├── public/                   # Landing estática, manifest, service worker, marca e imágenes OG
├── supabase/                 # schema.sql, bots.sql, voice.sql (tablas, RLS, RPC y triggers)
├── server/                   # SFU de voz y servidor de notificaciones push
├── api/                      # Funciones serverless de Vercel
├── docs/                     # Capturas, comparativa y auditoría
├── scripts/                  # Build, logo, audio, pruebas de bundle y SFU
└── .github/                  # CI, plantillas de issues y pull requests
```

**Decisiones clave**
- **Sin librería de estado**: el store propio usa `useSyncExternalStore`.
- **Router por hash**: los enlaces funcionan incluso abriendo el HTML con `file://`.
- **Temas con variables CSS**: cambiar de tema no re-renderiza React.
- **El backend es opcional**: sin variables de entorno la app arranca en modo local y no finge tener cuenta.
- **Seguridad en la base**: RLS en todas las tablas; los tokens de bots solo se guardan como hash y no son
  legibles desde el navegador.

## 🚀 Empezar

Requiere **Node 20 o superior**.

```bash
git clone https://github.com/sarch-codelab/RYVAK.git
cd RYVAK
npm install
npm run dev          # http://localhost:5173
```

Sin configurar nada más ya puedes usar la app en modo local. Para activar cuentas, tiempo real y bots:

```bash
cp .env.example .env
# completa VITE_SUPABASE_URL y VITE_SUPABASE_ANON_KEY con los datos de tu proyecto
```

1. Crea un proyecto en [supabase.com](https://supabase.com).
2. En **SQL Editor** ejecuta, en este orden: [`supabase/schema.sql`](./supabase/schema.sql) y
   [`supabase/voice.sql`](./supabase/voice.sql). Son idempotentes. El esquema incluye `bots.sql`.
3. Para los webhooks, activa **Database → Extensions → pg_net** (o el botón *Database Webhooks*, que lo
   habilita).
4. En **Authentication → Providers** configura el acceso por correo (y Discord si lo quieres usar; no viene
   activado por defecto).
5. Copia la URL y la llave `anon`/`publishable` al `.env` y reinicia.

### Scripts

| Comando | Qué hace |
|---|---|
| `npm run dev` | Servidor de desarrollo |
| `npm run build` | Typecheck + build de producción (landing en `/` y app en `/app/`) |
| `npm run serve` | Sirve `dist/` igual que en producción |
| `npm run typecheck` | `tsc --noEmit` |
| `npm run lint` | ESLint sin warnings permitidos |
| `npm test` | Pruebas con Vitest |
| `npm run test:bundle` | Comprueba el bundle de producción y la landing |
| `npm run sfu` | Servidor de voz SFU autenticado |
| `npm run test:sfu` | Pruebas del SFU con sockets reales |
| `npm run build:standalone` | Genera `preview.html` en un solo archivo |
| `npm run gen:logo` | Regenera los trazados React desde `wordmark.svg` |

El CI de GitHub Actions (`.github/workflows/ci.yml`) ejecuta typecheck, lint, pruebas y build en cada push y
pull request a `main`.

## 📚 Documentación

- [ESTRATEGIA-GAMER.md](./ESTRATEGIA-GAMER.md) — por qué existe RYVAK y a quién sirve.
- [INFORME-TECNICO.md](./INFORME-TECNICO.md) — arquitectura, decisiones y fases.
- [docs/comparativa-discord.md](./docs/comparativa-discord.md) — RYVAK frente a Discord.
- [VOZ.md](./VOZ.md) · [SFU.md](./SFU.md) · [TURN.md](./TURN.md) — voz WebRTC, SFU y TURN.
- [AUTH-GUIA.md](./AUTH-GUIA.md) · [VERCEL.md](./VERCEL.md) · [PUSH.md](./PUSH.md) — autenticación, despliegue y
  notificaciones push.
- [BRAND.md](./BRAND.md) — reglas de marca y uso del logo.
- [docs/auditoria-rendimiento.md](./docs/auditoria-rendimiento.md) — rendimiento medido.
- [CONTRIBUTING.md](./CONTRIBUTING.md) · [SECURITY.md](./SECURITY.md) · [CODE_OF_CONDUCT.md](./CODE_OF_CONDUCT.md)

## 🤝 Contribuir

Las contribuciones son bienvenidas. Lee [CONTRIBUTING.md](./CONTRIBUTING.md) y el
[Código de conducta](./CODE_OF_CONDUCT.md) antes de abrir un pull request. Para reportar una vulnerabilidad,
sigue [SECURITY.md](./SECURITY.md) y no la publiques en un issue.

## 🙏 Créditos

- Iconos de [lucide](https://lucide.dev/).
- Componentes inspirados en [shadcn/ui](https://ui.shadcn.com/) (MIT).
- Algunas fotos de [Unsplash](https://unsplash.com) usadas en perfiles y fondos (ver
  [ATTRIBUTIONS.md](./ATTRIBUTIONS.md)).
- Nació del diseño de [Figma Make](https://www.figma.com/design/3KA4tKZkmM45YBzuaPg6rt/Interfaz-premium-estilo-Discord),
  reescrito para que todo lo que se ve funcione de verdad.
- RYVAK no está afiliado a Discord. Su estética se inspira en esa categoría de producto.

## 📄 Licencia

[MIT](./LICENSE) © 2026 InfiniHon y colaboradores de RYVAK.
