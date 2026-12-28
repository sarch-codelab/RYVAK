# SFU — voz para grupos grandes

Cómo funciona el servidor de voz de RYVAK, cuándo usarlo y cómo desplegarlo.
La malla P2P (ver [VOZ.md](VOZ.md)) sigue existiendo; el SFU entra encima para
salas grandes.

---

## 1. Por qué existe

En la malla, cada persona abre una conexión con **cada** persona. Eso significa
que si estás en una sala de 10, subes tu audio 9 veces.

| Personas | Subidas por persona (malla) | Subidas totales | Subidas por persona (SFU) |
| -------- | --------------------------: | --------------: | ------------------------: |
| 2        |                           1 |               2 |                         1 |
| 4        |                           3 |              12 |                         1 |
| 6        |                           5 |              30 |                         1 |
| 10       |                           9 |              90 |                         1 |

La consecuencia práctica: en malla, con 6 personas, una conexión de subida
doméstica (10–20 Mbps reales) empieza a sufrir y el CPU del navegador sube por
los codificadores. Con SFU subes **una** copia sin importar cuántos haya.

Límite actual del servidor: **12 personas por sala**. Por encima de eso el
cuello pasa a ser el servidor y el ancho de banda de bajada de cada cliente.

---

## 2. Cómo se elige el transporte

Automático, sin que el usuario decida:

```
¿Existe VITE_SFU_URL?
├── Sí  → conecta al SFU
│         └── si falla (8 s sin respuesta) → cae a la malla y avisa
└── No  → malla P2P por Supabase
          └── si tampoco hay Supabase → solo prueba de micrófono
```

La degradación es intencionada: es mejor una llamada por malla que no tener
voz. En la interfaz se ve el transporte activo junto al estado del canal
(`SFU · 24 ms` o `Malla P2P`).

---

## 3. Protocolo

WebSocket con JSON. Una conexión por persona, no por par.

### Cliente → servidor

| Mensaje                         | Para qué                                  |
| ------------------------------- | ----------------------------------------- |
| `{type:'ready'}`                | Ya monté el `RTCPeerConnection`           |
| `{type:'sdp', to, sdp, kind}`   | Oferta o respuesta, dirigida a una persona |
| `{type:'ice', to, candidate}`   | Candidato ICE, dirigido a una persona      |
| `{type:'mute', muted}`          | Estado de silencio, visible para todos     |
| `{type:'speaking', level}`      | Nivel 0–1, para el indicador de voz        |
| `{type:'ping', t}`              | Medir latencia                             |

### Servidor → cliente

| Mensaje                              | Cuándo                                   |
| ------------------------------------ | ---------------------------------------- |
| `{type:'welcome', peerId, peers}`    | Al entrar: tu id y quién más está         |
| `{type:'peers', peers}`              | Lista actualizada                         |
| `{type:'peer-joined' / 'peer-left'}` | Alguien entra o sale                      |
| `{type:'peer-ready'}`                | Ese par ya puede recibir ofertas          |
| `{type:'peer-muted' / 'peer-speaking'}` | Estado y nivel de otra persona         |
| `{type:'sdp' / 'ice'}`               | Señalización reenviada                    |
| `{type:'pong', t}`                   | Respuesta al ping                         |
| `{type:'error', code}`               | `room-full`, `server-shutdown`            |

### Conexión autenticada

La URL no lleva ni el nombre, ni la sala, ni el JWT: los proxies suelen guardar
las query strings. El cliente abre el WebSocket y su **primer** mensaje es:

```json
{
  "type": "auth",
  "roomId": "voice:<uuid-del-canal>",
  "accessToken": "<jwt-actual-de-supabase>"
}
```

El SFU valida el JWT con Supabase, comprueba que el canal existe y es de voz, y
solo entonces verifica que la cuenta es miembro (o propietaria) del espacio. El
nombre visible se toma del perfil del servidor, no del cliente. Una conexión
sin autenticación, con token inválido o para un canal ajeno recibe un error y
se cierra antes de crear una sala.

El `roomId` usa el mismo identificador lógico que la malla (`voice:<id-canal>`),
pero solo admite UUIDs de canales reales.

---

## 4. Quién ofrece y quién responde

Regla fija para evitar ofertas cruzadas (el clásico "both polite" que rompe la
negociación):

- **Quien llega ofrece** a los que ya están.
- Un par que recibe `peer-ready` ofrece a ese par.

Nunca los dos a la vez en el mismo par.

---

## 5. Correr en local

El proceso de voz no puede arrancar sin su configuración privada. Exporta las
variables en la terminal donde corre el SFU (no tienen prefijo `VITE_`):

```bash
export SUPABASE_URL=https://tu-proyecto.supabase.co
export SUPABASE_SERVICE_ROLE_KEY=tu_service_role_key_solo_servidor
export SFU_ALLOWED_ORIGINS=http://localhost:5173
npm run sfu
```

En otra terminal:

```bash
npm run dev        # http://localhost:5173/app/
```

Y en `.env` de Vite:

```
VITE_SFU_URL=/sfu
```

La ruta relativa la proxya Vite a `127.0.0.1:8787`. Así el navegador se conecta
al mismo origen y el JWT se manda dentro del WebSocket, no en la URL.

Comprobación rápida:

```bash
curl http://localhost:8787/health
# {"service":"ryvak-sfu","status":"ok","rooms":0,"peers":0,...}
```

### Pruebas

```bash
npm run test:sfu
npx vitest run src/app/lib/sfu.test.ts
```

`test:sfu` levanta un servidor aislado con un autorizador de prueba y lo cierra
al terminar; no necesita secretos ni un proceso manual previo. Cubre el rechazo
sin JWT, de salas inválidas y de usuarios no autorizados, además de handshake,
reenvío de SDP/ICE, mute, ping/pong, mensajes corruptos, salida y sala llena.

---

## 6. Desplegar

El servidor es un solo archivo con una dependencia (`ws`). Cualquier host que
acepte WebSocket sirve.

### Fly.io (recomendado: tiene región en Miami, cerca del público objetivo)

```bash
fly launch --config fly.sfu.toml --no-deploy
fly deploy --config fly.sfu.toml
# queda en wss://ryvak-sfu.fly.dev
```

### Docker / Railway / Render

```bash
docker build -f Dockerfile.sfu -t ryvak-sfu .
docker run -p 8787:8787 ryvak-sfu
```

En Railway/Render: apuntar el servicio al `Dockerfile.sfu`, puerto 8787, health
check en `/health` y definir estas variables **solo en ese servicio**:

```text
SUPABASE_URL=https://tu-proyecto.supabase.co
SUPABASE_SERVICE_ROLE_KEY=<service-role privada>
SFU_ALLOWED_ORIGINS=https://ryvak-app.vercel.app
```

`SFU_ALLOWED_ORIGINS` admite varios orígenes separados por comas (por ejemplo,
producción y un preview controlado). No admite comodines ni rutas. Si falta,
el proceso se niega a arrancar en vez de exponer una sala abierta.

### Conectar la app

```
VITE_SFU_URL=wss://ryvak-sfu.fly.dev
```

Sin barra final. La app acepta `wss://`, `ws://` y rutas relativas; rechaza
`https://` porque el esquema de WebSocket es propio.

---

## 7. Producción: controles y límites

| Tema              | Estado                   | Nota                                                                    |
| ----------------- | ------------------------ | ----------------------------------------------------------------------- |
| TLS               | Lo pone el host          | La app debe usar `wss://` en producción.                                |
| Autenticación     | ✅ JWT de Supabase       | Se valida antes de crear una sala.                                      |
| Autorización      | ✅ Membresía del espacio | El servidor consulta el canal y `nx_members`; no basta conocer el UUID. |
| Origen            | ✅ Lista explícita       | `SFU_ALLOWED_ORIGINS` evita WebSocket cross-site.                       |
| Abuso de mensajes | ✅ Básico                | Handshake de 5 s, payload máximo de 64 KB y señalización validada.      |
| Escalado          | Una instancia            | Varias instancias necesitan afinidad de salas o un backend compartido.  |
| Límite por IP     | Pendiente                | Conviene añadirlo en el proxy/host para mitigar conexiones masivas.     |
| Grabación         | No                       | El proceso no descodifica ni conserva audio.                            |
| Métricas          | `/health` con contadores | Prometheus si hace falta un panel.                                      |

La service role se usa únicamente dentro del proceso del SFU para comprobar
identidad y pertenencia. Nunca se configura con `VITE_`, nunca se envía al
navegador y nunca se registra.

---

## 8. Archivos

| Archivo                          | Qué es                                        |
| -------------------------------- | --------------------------------------------- |
| `server/sfu.mjs`                 | Servidor: salas, reenvío, mute, ping           |
| `scripts/test-sfu.mjs`           | Pruebas contra sockets reales y autorizador aislado |
| `src/app/lib/sfu.ts`             | Cliente: conexión, mensajes, latencia          |
| `src/app/lib/sfu.test.ts`        | Pruebas del cliente y del adaptador            |
| `src/app/lib/voice.ts`           | Elige transporte y negocia (SFU o malla)       |
| `src/app/components/voice/VoicePanel.tsx` | Participantes, niveles, transporte     |
| `Dockerfile.sfu`                 | Imagen mínima                                  |
| `fly.sfu.toml`                   | Configuración de Fly                          |
| `vite.config.ts`                 | Proxy `/sfu` en desarrollo                     |
