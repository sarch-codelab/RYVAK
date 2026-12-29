# Autenticación: guía paso a paso

Respuesta corta: **no necesitas Google Cloud**, y el proyecto de Supabase de InfiniHon
**no se toca**. RYVAK va con su propia base. Abajo está el paso a paso.

> **Estado comprobado (29 de diciembre de 2026):** el proyecto **RYVAK** existe
> en Supabase (`vvqxzpjfrsanlhtoemya`, us-east-2) con el esquema aplicado.
>
> - **Site URL** = `https://ryvak-app.vercel.app` (antes apuntaba a
>   `ryvak-gg.vercel.app`, que no es la app).
> - **Correo y contraseña**: funcionan al instante. `mailer_autoconfirm` está
>   activo, así que crear cuenta entra directo, sin esperar un correo de
>   confirmación (el SMTP gratuito de Supabase limita a 2 correos por hora y solo
>   llega a miembros del proyecto).
> - **Discord**: proveedor activo con Client ID y Secret. El botón redirige a
>   Discord; comprueba que el portal de Discord tenga registrado
>   `https://vvqxzpjfrsanlhtoemya.supabase.co/auth/v1/callback` como Redirect URI.
> - **InfiniHon**: botón «Entrar con InfiniHon» y Edge Function `infinihon-auth`
>   desplegada (ver sección 6). El proyecto de Supabase de InfiniHon
>   (`jcizfmpagprxyhvzuymx`) no resuelve hoy (dominio inexistente), así que el
>   botón responde «El acceso con InfiniHon no está disponible ahora mismo»
>   hasta que su backend vuelva o se configure uno nuevo por secretos.
> - **Recuperar contraseña**: falta configurar un SMTP propio (Resend, Brevo…).
>   Sin eso los correos de recuperación no llegan a usuarios reales.
>
> El ERP (`portal pilot app`, `ugadesptdtbrzczxjtdx`) **no se toca**.

---

## 1. Por qué no hace falta Google Cloud

Lo que tienes en `infinihon.vercel.app/auth` es un portal de acceso propio (Google + Microsoft +
correo). Para montar la auth de *esta* app no necesitas crear credenciales de OAuth a mano en
Google Cloud: **Supabase ya te da los botones de Google y Discord** con solo pegar un Client ID
y un Secret, y funciona con una configuración de 5 minutos.

Google Cloud solo entraría si quisieras un flujo OAuth totalmente propio, y eso es trabajo
de más para la etapa en la que estás.

| Opción | Qué cuesta | Cuándo usarla |
|---|---|---|
| **Email + contraseña** | 0 config | Ya funciona. Sirve para probar hoy |
| **Enlace mágico** | 0 config | Cero contraseñas, ideal para gamers |
| **Google** | Client ID en Google Cloud (10 min) | Cuando quieras conversión real |
| **Discord** | Client ID en Discord Dev Portal | **La prioritaria en RYVAK** ✅ |

### Por qué Discord va primero en RYVAK

La persona ya tiene cuenta ahí, ve el botón, entra en un clic. No hay que convencerla de crear
otra contraseña. El logo de Discord se respeta en su azul de marca: es un **proveedor**, no una
acción del producto.

El flujo es exactamente el que ya conoce:

1. Toca **Continuar con Discord**.
2. Autoriza en Discord (una pantalla, dos clics).
3. Vuelve a RYVAK ya con sesión.

### Configurar Discord (10 minutos)

1. [discord.com/developers/applications](https://discord.com/developers/applications) → *New Application*
   (nombre: `RYVAK`; el icono puede ser el mark de `src/assets/brand/mark.png`).
2. **OAuth2** → copia *Client ID* y *Client Secret* (botón *Reset Secret* la primera vez).
3. En *Redirects*, añade **exactamente** esta URL, con el ref de RYVAK:

   ```
   https://vvqxzpjfrsanlhtoemya.supabase.co/auth/v1/callback
   ```

   Sin barra final y sin espacios. Si se escribe mal, Discord devuelve
   `Invalid OAuth2 redirect_uri` y el login se queda en bucle.
4. En Supabase → Authentication → Providers → **Discord**: pégalos y activa el
   interruptor *Enable Sign In with Discord*.
5. Scopes: deja los que ya pide la app (`identify email`). No hace falta `guilds`.

Puedes comprobarlo sin adivinar: Supabase → Authentication → URL Configuration
ya tiene `https://ryvak-app.vercel.app` como *Site URL* y los dominios de Vercel
más `localhost:5173` y `localhost:4173` en *Redirect URLs*.

> El secreto de Discord **solo** vive en Supabase. Nunca en el frontend ni en el repo.

## 2. Por qué RYVAK usa un Supabase propio

`infinihon.vercel.app` tiene su propio proyecto de Supabase (distinto del de Portal Pilot).
Compartirlo con RYVAK traería tres problemas:

- **Mezcla de identidades**: los jugadores de RYVAK y el personal de InfiniHon acabarían en el
  mismo `auth.users`. Un usuario del chat podría intentar entrar al portal corporativo.
- **Redirects compartidos**: habría que meter los dominios de RYVAK en la lista de URLs
  permitidas de InfiniHon, abriendo superficie de ataque.
- **Un fallo de RYVAK rompería InfiniHon**: si algo se desconfigura en la demo, se cae el
  acceso de la empresa.

**Decisión:** proyecto `ryvak` independiente. Cuesta $0 y aísla el riesgo por completo. Si
mañana RYVAK necesita SSO corporativo, se habla entonces.

## 3. Configuración mínima (5 minutos)

```bash
cp .env.example .env
```

**En Supabase → Authentication → Providers:**

| Proveedor | Configuración |
|---|---|
| **Discord** | El único social. Client ID + Secret de Discord Developer Portal |
| **Email** | Opcional, para pruebas internas. Desactiva *Confirm email* mientras pruebas |

**Google no se usa.** Se retiró a propósito: menos botones y el público objetivo
no lo pide. Si algún día vuelve, es una línea en `AuthDialog.tsx` y otra en el panel.

**En Authentication → URL Configuration:**

- *Site URL*: `http://localhost:5173`
- *Redirect URLs*: `http://localhost:5173/**`

Cuando lo publiques, añade el dominio de producción a la vez (Vercel, Netlify, Cloudflare Pages).

## 4. El orden correcto para probar

1. **Solo email**: verifica que registrarse y entrar funciona. Sin proveedores externos.
2. **Añade Discord**: es el que más van a usar tus usuarios.
3. **Añade Google**: para quien no quiera dar su cuenta de Discord.

No configures los tres a la vez: si algo falla no sabrás cuál es.

## 5. Seguridad que ya viene puesta

- **RLS activado en todas las tablas** (`supabase/schema.sql`). Sin esto, la llave `anon` deja
  leer todo. Es el error más común y el más grave.
- **La llave `anon` es pública por diseño**; la que nunca debe salir de Supabase es la
  `service_role`. Esta app no la usa en ningún sitio.
- **El perfil se crea solo** con un trigger al registrarse, con handle único garantizado.
- **Menores**: la app trae un modo con protecciones reforzadas. La verificación de edad real
  (documento o tarjeta) es un paso posterior y requiere un proveedor externo.

> Un detalle legal importante: si vas a abrir esto en LATAM a menores, la edad mínima y el
> consentimiento parental **cambian por país** (13 en varios, 14 en otros). Antes de abrir el
> registro público conviene fijar una política y publicarla. La demanda de Florida contra
> Discord justamente atacó la falta de verificación de edad.

## 6. Cuando tengas el Supabase nuevo

1. Ejecuta `supabase/schema.sql` en el SQL Editor.
2. Rellena `.env`.
3. `npm run dev`.
4. Ajustes → *Cuenta y Sync* → debe decir **Conectado a Supabase**.
5. Abre dos navegadores, regístrate en cada uno y habla en el mismo canal: los mensajes deben
   aparecer en el otro **sin recargar**.

Si el paso 5 funciona, el backend está bien montado.

---

## 6. Acceso con InfiniHon

RYVAK tiene un método extra para quien ya usa **InfiniHon**: el botón
**«Entrar con InfiniHon»** de la pantalla de acceso (`#/auth`) y del diálogo de
cuenta.

Cómo funciona:

1. La persona escribe el correo y la contraseña de su cuenta de InfiniHon en
   RYVAK.
2. El navegador los envía a la Edge Function **`infinihon-auth`** del proyecto
   de RYVAK (código en `supabase/functions/infinihon-auth/index.ts`). La
   contraseña no se guarda en ningún sitio.
3. La función comprueba la cuenta contra la API de Auth de InfiniHon
   (`/auth/v1/token?grant_type=password` y luego `/auth/v1/user`).
4. Si es válida, busca o crea el usuario en RYVAK con ese correo, le pone el
   nombre y el @, y devuelve una sesión de RYVAK (`generate_link` + `verify`).
5. El navegador instala la sesión con `setSession`. Desde ahí todo funciona
   igual que con una cuenta normal.

Quien no tenga cuenta de InfiniHon puede crearla en
`https://infinihon.vercel.app/auth` (enlace «Crear cuenta en InfiniHon»).

### Configuración

La función usa tres secretos del proyecto de Supabase de RYVAK
(**Edge Functions → Secrets**):

| Secreto | Valor actual | Para qué |
|---|---|---|
| `INFINIHON_SUPABASE_URL` | `https://jcizfmpagprxyhvzuymx.supabase.co` | Proyecto de Supabase que autentica las cuentas de InfiniHon |
| `INFINIHON_SUPABASE_KEY` | Llave publicable de InfiniHon | Llave pública (`sb_publishable_…`), la misma que usa la web de InfiniHon en el navegador |
| `INFINIHON_SUPABASE_URL` / `INFINIHON_SUPABASE_KEY` | — | Si InfiniHon cambia de proyecto, cambia estos dos valores y no hace falta tocar el frontend |

`SUPABASE_URL`, `SUPABASE_SERVICE_ROLE_KEY` y `SUPABASE_ANON_KEY` los pone
Supabase solo en la función. La llave de servicio nunca sale de ahí.

Para redesplegar desde el repo:

```bash
supabase functions deploy infinihon-auth --no-verify-jwt --project-ref vvqxzpjfrsanlhtoemya
```

> **Aviso sobre InfiniHon:** su repositorio (`sarch-codelab/infinihon`) guarda
> una llave de SQLite Cloud en el HTML y compara contraseñas en texto plano, y
> su proyecto actual de Supabase no resuelve. Conviene arreglar eso en InfiniHon:
> RYVAK no copia esas prácticas; aquí las contraseñas viajan solo por HTTPS a la
> función y nunca se almacenan.

## Lo que falta después

La app ya tiene el cliente de auth y de mensajes listo. Lo que todavía no está conectado a
Supabase son las **secciones gamer** (LFG, torneos, seguridad): hoy viven en localStorage con
sus tablas ya creadas en el esquema. Conectarlas es el siguiente paso natural, y el esquema ya
está preparado para ello.
