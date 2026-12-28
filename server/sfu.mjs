/**
 * RYVAK SFU — señalización autenticada para voz.
 *
 * El audio sigue viajando por WebRTC; este proceso mantiene las salas y
 * reenvía SDP/ICE. Por eso el handshake es una frontera de seguridad: nadie
 * puede elegir una sala ni recibir señalización hasta que el servidor validó
 * su JWT de Supabase y comprobó que pertenece al espacio del canal de voz.
 */

import { createServer } from 'node:http';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { resolve } from 'node:path';
import { createClient } from '@supabase/supabase-js';
import { WebSocket, WebSocketServer } from 'ws';

const DEFAULT_PORT = 8787;
const MAX_PEERS_PER_ROOM = 12;
const ROOM_TTL_MS = 30_000;
const AUTH_TIMEOUT_MS = 5_000;
const MAX_MESSAGE_BYTES = 64 * 1024;
const MAX_ACCESS_TOKEN_LENGTH = 8_192;
const VOICE_ROOM =
  /^voice:([0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12})$/;

export class SfuAuthError extends Error {
  constructor(code = 'unauthorized') {
    super(code);
    this.code = code;
  }
}

/** Solo se aceptan salas vinculadas a un canal UUID de voz. */
export function voiceChannelIdFromRoom(roomId) {
  if (typeof roomId !== 'string' || roomId.length > 64) return null;
  return VOICE_ROOM.exec(roomId)?.[1] ?? null;
}

/**
 * Orígenes exactos permitidos para el WebSocket. No se admiten comodines: un
 * JWT no debe viajar desde una página ajena mediante un WebSocket cruzado.
 */
export function parseAllowedOrigins(raw) {
  if (!raw || !raw.trim()) return new Set();

  const origins = new Set();
  for (const value of raw.split(',')) {
    const source = value.trim();
    if (!source) continue;
    let url;
    try {
      url = new URL(source);
    } catch {
      throw new Error(`SFU_ALLOWED_ORIGINS contiene una URL inválida: ${source}`);
    }
    if (url.protocol !== 'http:' && url.protocol !== 'https:') {
      throw new Error(`SFU_ALLOWED_ORIGINS solo admite http(s): ${source}`);
    }
    if (url.username || url.password || url.hostname.includes('*')) {
      throw new Error(`SFU_ALLOWED_ORIGINS no admite credenciales ni comodines: ${source}`);
    }
    if (url.pathname !== '/' || url.search || url.hash) {
      throw new Error(`SFU_ALLOWED_ORIGINS debe contener solo orígenes: ${source}`);
    }
    origins.add(url.origin);
  }
  return origins;
}

function isAllowedOrigin(origin, origins, allowAnyOrigin) {
  if (allowAnyOrigin) return true;
  return typeof origin === 'string' && origins.has(origin);
}

function displayNameOf(user, profile) {
  const candidates = [
    profile?.display_name,
    user?.user_metadata?.display_name,
    user?.user_metadata?.full_name,
    user?.user_metadata?.name,
    typeof user?.email === 'string' ? user.email.split('@')[0] : null,
  ];
  const value = candidates.find((candidate) => typeof candidate === 'string' && candidate.trim());
  return String(value ?? 'Jugador')
    .replace(/\s+/g, ' ')
    .trim()
    .slice(0, 40);
}

/**
 * Autorizador de producción. Usa la service role exclusivamente en el proceso
 * del SFU: valida el JWT recibido y consulta canal/membresía sin exponer la
 * clave al navegador.
 */
export function createSupabaseAuthorizer(env = process.env, makeClient = createClient) {
  const url = env.SUPABASE_URL?.trim();
  const serviceRoleKey = env.SUPABASE_SERVICE_ROLE_KEY?.trim();
  if (!url || !serviceRoleKey) {
    throw new Error('Faltan SUPABASE_URL o SUPABASE_SERVICE_ROLE_KEY para autenticar el SFU');
  }

  const supabase = makeClient(url, serviceRoleKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });

  return async function authorize({ accessToken, roomId }) {
    const channelId = voiceChannelIdFromRoom(roomId);
    if (!channelId) throw new SfuAuthError('invalid-room');
    if (
      typeof accessToken !== 'string' ||
      !accessToken ||
      accessToken.length > MAX_ACCESS_TOKEN_LENGTH
    ) {
      throw new SfuAuthError('unauthorized');
    }

    const {
      data: { user },
      error: userError,
    } = await supabase.auth.getUser(accessToken);
    if (userError || !user) throw new SfuAuthError('unauthorized');

    const { data: channel, error: channelError } = await supabase
      .from('nx_channels')
      .select('space_id, kind')
      .eq('id', channelId)
      .maybeSingle();
    if (channelError || !channel || channel.kind !== 'voice') throw new SfuAuthError('forbidden');

    const { data: member, error: memberError } = await supabase
      .from('nx_members')
      .select('user_id')
      .eq('space_id', channel.space_id)
      .eq('user_id', user.id)
      .maybeSingle();

    // Las instalaciones antiguas pueden tener dueños creados antes del trigger
    // que los añade a nx_members. El propietario también puede entrar, pero
    // nadie más obtiene ese privilegio por conocer el id del canal.
    let allowed = !memberError && Boolean(member);
    if (!allowed) {
      const { data: space, error: spaceError } = await supabase
        .from('nx_spaces')
        .select('owner_id')
        .eq('id', channel.space_id)
        .maybeSingle();
      allowed = !spaceError && space?.owner_id === user.id;
    }
    if (!allowed) throw new SfuAuthError('forbidden');

    // El nombre visible también sale del servidor. El perfil es opcional para
    // que un usuario recién creado no pierda la llamada si el trigger tarda.
    const { data: profile } = await supabase
      .from('nx_profiles')
      .select('display_name')
      .eq('id', user.id)
      .maybeSingle();

    return { userId: user.id, name: displayNameOf(user, profile) };
  };
}

class Peer {
  constructor({ id, userId, ws, roomId, name, muted = false }) {
    this.id = id;
    this.userId = userId;
    this.ws = ws;
    this.roomId = roomId;
    this.name = name;
    this.muted = muted;
    this.joinedAt = Date.now();
    this.ready = false;
  }

  send(type, data = {}) {
    if (this.ws.readyState !== WebSocket.OPEN) return;
    try {
      this.ws.send(JSON.stringify({ type, ...data }));
    } catch {
      /* la conexión se cayó entre la comprobación y el envío */
    }
  }

  toJSON() {
    return { id: this.id, name: this.name, muted: this.muted, joinedAt: this.joinedAt };
  }
}

function parseClientMessage(raw) {
  if (typeof raw !== 'string' && !Buffer.isBuffer(raw)) return null;
  try {
    const value = JSON.parse(raw.toString());
    return value && typeof value === 'object' && !Array.isArray(value) ? value : null;
  } catch {
    return null;
  }
}

function isSdp(message) {
  return (
    typeof message.to === 'string' &&
    (message.kind === 'offer' || message.kind === 'answer') &&
    message.sdp &&
    typeof message.sdp === 'object' &&
    typeof message.sdp.type === 'string' &&
    typeof message.sdp.sdp === 'string'
  );
}

function isIce(message) {
  return (
    typeof message.to === 'string' &&
    message.candidate &&
    typeof message.candidate === 'object' &&
    typeof message.candidate.candidate === 'string'
  );
}

function closeWithError(ws, code, closeCode = 1008) {
  if (ws.readyState === WebSocket.OPEN) {
    try {
      ws.send(JSON.stringify({ type: 'error', code }));
    } catch {
      /* el cierre posterior es suficiente */
    }
  }
  try {
    ws.close(closeCode, code);
  } catch {
    /* ya estaba cerrado */
  }
}

/**
 * Crea un servidor aislable para producción y pruebas. El factory no escucha
 * puertos hasta llamar a `listen`, por lo que la suite puede inyectar un
 * autorizador falso sin abrir una excepción de seguridad en el binario real.
 */
export function createSfuServer({
  env = process.env,
  authorize = createSupabaseAuthorizer(env),
  allowedOrigins = parseAllowedOrigins(env.SFU_ALLOWED_ORIGINS),
  allowAnyOrigin = false,
  maxPeersPerRoom = MAX_PEERS_PER_ROOM,
  logger = console,
} = {}) {
  const rooms = new Map();
  const stats = { rooms: 0, peers: 0, messages: 0, startedAt: Date.now() };

  const getRoom = (roomId) => {
    let room = rooms.get(roomId);
    if (!room) {
      room = { id: roomId, peers: new Map(), emptySince: null, createdAt: Date.now() };
      rooms.set(roomId, room);
    }
    return room;
  };

  const countPeers = () => {
    let count = 0;
    for (const room of rooms.values()) count += room.peers.size;
    return count;
  };

  const roomPeers = (roomId, exceptId) => {
    const room = rooms.get(roomId);
    if (!room) return [];
    return [...room.peers.values()].filter((peer) => peer.id !== exceptId);
  };

  const broadcast = (roomId, type, data, exceptId = null) => {
    for (const peer of roomPeers(roomId, exceptId)) peer.send(type, data);
  };

  const leaveRoom = (peer) => {
    const room = rooms.get(peer.roomId);
    if (!room || !room.peers.delete(peer.id)) return;

    if (room.peers.size === 0) {
      room.emptySince = Date.now();
    } else {
      broadcast(peer.roomId, 'peer-left', { peerId: peer.id, name: peer.name }, peer.id);
      broadcast(
        peer.roomId,
        'peers',
        { peers: [...room.peers.values()].map((other) => other.toJSON()) },
        peer.id,
      );
    }
    stats.peers = countPeers();
  };

  const sweep = setInterval(() => {
    const now = Date.now();
    for (const [roomId, room] of rooms) {
      if (room.peers.size === 0 && room.emptySince && now - room.emptySince > ROOM_TTL_MS) {
        rooms.delete(roomId);
      }
    }
    stats.rooms = rooms.size;
  }, 10_000);
  sweep.unref();

  const http = createServer((req, res) => {
    if (req.url === '/health' || req.url === '/') {
      res.writeHead(200, {
        'content-type': 'application/json; charset=utf-8',
        'cache-control': 'no-store',
      });
      res.end(
        JSON.stringify({
          service: 'ryvak-sfu',
          status: 'ok',
          rooms: rooms.size,
          peers: countPeers(),
          maxPeersPerRoom,
          uptimeSeconds: Math.round((Date.now() - stats.startedAt) / 1000),
        }),
      );
      return;
    }
    res.writeHead(404, { 'content-type': 'text/plain; charset=utf-8' });
    res.end('RYVAK SFU: usa /health o conéctate por WebSocket');
  });

  const wss = new WebSocketServer({
    server: http,
    maxPayload: MAX_MESSAGE_BYTES,
    perMessageDeflate: false,
  });

  wss.on('connection', (ws, req) => {
    // `ws` emite `error` para frames inválidos o payloads que superan el
    // límite. Sin listener sería un EventEmitter sin controlar y un cliente
    // podría tumbar el proceso mandando un único frame malformado.
    ws.on('error', () => undefined);

    if (!isAllowedOrigin(req.headers.origin, allowedOrigins, allowAnyOrigin)) {
      closeWithError(ws, 'origin-not-allowed');
      return;
    }

    let peer = null;
    let authenticating = false;
    const authTimeout = setTimeout(() => closeWithError(ws, 'auth-timeout'), AUTH_TIMEOUT_MS);

    const addAuthenticatedPeer = (roomId, identity) => {
      if (ws.readyState !== WebSocket.OPEN) return;
      const room = getRoom(roomId);
      if (room.peers.size >= maxPeersPerRoom) {
        closeWithError(ws, 'room-full', 1013);
        return;
      }

      peer = new Peer({
        id: randomUUID(),
        userId: identity.userId,
        ws,
        roomId,
        name: identity.name,
      });
      room.peers.set(peer.id, peer);
      room.emptySince = null;
      stats.rooms = rooms.size;
      stats.peers = countPeers();
      clearTimeout(authTimeout);

      peer.send('welcome', {
        peerId: peer.id,
        roomId,
        peers: [...room.peers.values()]
          .filter((other) => other.id !== peer.id)
          .map((other) => other.toJSON()),
      });
      broadcast(roomId, 'peer-joined', { peer: peer.toJSON() }, peer.id);
      broadcast(
        roomId,
        'peers',
        { peers: [...room.peers.values()].map((other) => other.toJSON()) },
        peer.id,
      );
    };

    const authenticate = async (message) => {
      if (authenticating) return;
      authenticating = true;
      const roomId = typeof message.roomId === 'string' ? message.roomId : '';
      const accessToken = typeof message.accessToken === 'string' ? message.accessToken : '';

      if (!voiceChannelIdFromRoom(roomId)) {
        closeWithError(ws, 'invalid-room');
        return;
      }
      if (!accessToken || accessToken.length > MAX_ACCESS_TOKEN_LENGTH) {
        closeWithError(ws, 'unauthorized');
        return;
      }

      try {
        const identity = await authorize({ accessToken, roomId });
        if (!identity?.userId || !identity.name) throw new SfuAuthError('unauthorized');
        addAuthenticatedPeer(roomId, identity);
      } catch (error) {
        const code = error instanceof SfuAuthError ? error.code : 'auth-unavailable';
        closeWithError(ws, code);
      }
    };

    ws.on('message', (raw) => {
      const message = parseClientMessage(raw);
      if (!message || typeof message.type !== 'string') return;

      if (!peer) {
        if (message.type !== 'auth') {
          closeWithError(ws, 'authentication-required');
          return;
        }
        void authenticate(message);
        return;
      }

      stats.messages += 1;
      switch (message.type) {
        case 'ready':
          peer.ready = true;
          broadcast(peer.roomId, 'peer-ready', { peerId: peer.id }, peer.id);
          break;

        case 'sdp': {
          if (!isSdp(message)) return;
          const target = rooms.get(peer.roomId)?.peers.get(message.to);
          if (!target || target.id === peer.id) return;
          target.send('sdp', { from: peer.id, sdp: message.sdp, kind: message.kind });
          break;
        }

        case 'ice': {
          if (!isIce(message)) return;
          const target = rooms.get(peer.roomId)?.peers.get(message.to);
          if (!target || target.id === peer.id) return;
          target.send('ice', { from: peer.id, candidate: message.candidate });
          break;
        }

        case 'mute':
          if (typeof message.muted !== 'boolean') return;
          peer.muted = message.muted;
          broadcast(peer.roomId, 'peer-muted', { peerId: peer.id, muted: peer.muted }, peer.id);
          break;

        case 'speaking': {
          if (typeof message.level !== 'number' || !Number.isFinite(message.level)) return;
          const level = Math.max(0, Math.min(1, message.level));
          broadcast(peer.roomId, 'peer-speaking', { peerId: peer.id, level }, peer.id);
          break;
        }

        case 'ping':
          if (typeof message.t === 'number' && Number.isFinite(message.t))
            peer.send('pong', { t: message.t });
          break;

        default:
          break;
      }
    });

    ws.on('close', () => {
      clearTimeout(authTimeout);
      if (peer) leaveRoom(peer);
    });
  });

  http.on('error', (error) => {
    logger.error?.('SFU error:', error.message);
  });

  return {
    http,
    wss,
    rooms,
    stats,
    async listen(port = Number(env.PORT ?? DEFAULT_PORT), host = '0.0.0.0') {
      await new Promise((resolve, reject) => {
        const onError = (error) => {
          http.off('error', onError);
          reject(error);
        };
        http.once('error', onError);
        http.listen(port, host, () => {
          http.off('error', onError);
          resolve();
        });
      });
      const address = http.address();
      return typeof address === 'object' && address ? address : { port, address: host };
    },
    async close() {
      clearInterval(sweep);
      for (const client of wss.clients) client.close(1001, 'Servidor apagándose');
      await new Promise((resolve) => wss.close(() => resolve()));
      if (http.listening) await new Promise((resolve) => http.close(() => resolve()));
    },
  };
}

async function main() {
  const origins = parseAllowedOrigins(process.env.SFU_ALLOWED_ORIGINS);
  if (origins.size === 0) {
    throw new Error(
      'Define SFU_ALLOWED_ORIGINS con el origen HTTPS de la app antes de exponer el SFU',
    );
  }

  const server = createSfuServer({ allowedOrigins: origins });
  const address = await server.listen();
  console.log(`  RYVAK SFU escuchando en 0.0.0.0:${address.port}`);
  console.log(`  salas max ${MAX_PEERS_PER_ROOM} personas · JWT y membresía obligatorios`);
  console.log(`  salud: http://localhost:${address.port}/health`);

  const shutdown = (signal) => {
    console.log(`\n  cerrando SFU (${signal})…`);
    void server.close().finally(() => process.exit(0));
  };
  process.once('SIGINT', () => shutdown('SIGINT'));
  process.once('SIGTERM', () => shutdown('SIGTERM'));
}

if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  main().catch((error) => {
    console.error('  SFU fatal:', error.message);
    process.exit(1);
  });
}
