import WebSocket from 'ws';
import { createSfuServer, SfuAuthError } from '../server/sfu.mjs';

const ROOM = 'voice:11111111-1111-4111-8111-111111111111';
const CLIENT_ORIGIN = 'https://app.test';
const results = [];
const check = (name, ok, extra = '') => {
  results.push([name, ok, extra]);
  console.log(`${ok ? 'PASS ' : 'FAIL '}${name}${extra ? ` → ${extra}` : ''}`);
};
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/**
 * Simula el contrato del autorizador real sin necesitar secretos ni una base:
 * cada token de prueba representa un usuario miembro del canal de voz.
 */
async function authorize({ accessToken, roomId }) {
  if (roomId !== ROOM) throw new SfuAuthError('forbidden');
  if (!/^test:[a-z0-9-]+$/i.test(accessToken)) throw new SfuAuthError('unauthorized');
  const name = accessToken.slice('test:'.length).slice(0, 40);
  return { userId: `user-${name}`, name };
}

const server = createSfuServer({
  authorize,
  allowedOrigins: new Set([CLIENT_ORIGIN]),
  logger: { error: () => undefined },
});
const address = await server.listen(0, '127.0.0.1');
const URL = `ws://127.0.0.1:${address.port}`;

function connect(room, token) {
  return new Promise((resolve, reject) => {
    const ws = new WebSocket(URL, { origin: CLIENT_ORIGIN });
    const messages = [];
    const timeout = setTimeout(() => {
      ws.close();
      reject(new Error('timeout'));
    }, 4_000);

    ws.on('open', () =>
      ws.send(JSON.stringify({ type: 'auth', roomId: room, accessToken: token })),
    );
    ws.on('message', (data) => {
      const message = JSON.parse(data.toString());
      messages.push(message);
      if (message.type === 'welcome') {
        clearTimeout(timeout);
        resolve({ ws, messages, welcome: message });
      }
      if (message.type === 'error') {
        clearTimeout(timeout);
        reject(new Error(`SFU: ${message.code}`));
      }
    });
    ws.on('error', (error) => {
      clearTimeout(timeout);
      reject(error);
    });
  });
}

function rejectConnection(payload, expectedCode, expectedCloseCode = 1008) {
  return new Promise((resolve) => {
    const ws = new WebSocket(URL, { origin: CLIENT_ORIGIN });
    let received = null;
    ws.on('open', () => ws.send(JSON.stringify(payload)));
    ws.on('message', (data) => {
      const message = JSON.parse(data.toString());
      if (message.type === 'error') received = message.code;
    });
    ws.on('close', (code) => {
      check(
        `rechaza ${expectedCode}`,
        received === expectedCode && code === expectedCloseCode,
        `code ${code}`,
      );
      resolve();
    });
    ws.on('error', () => resolve());
  });
}

function rejectOrigin() {
  return new Promise((resolve) => {
    const ws = new WebSocket(URL, { origin: 'https://ajeno.example' });
    let received = null;
    const timeout = setTimeout(() => {
      ws.close();
      check('rechaza origen ajeno', false, 'timeout');
      resolve();
    }, 4_000);
    ws.on('message', (data) => {
      const message = JSON.parse(data.toString());
      if (message.type === 'error') received = message.code;
    });
    ws.on('close', (code) => {
      clearTimeout(timeout);
      check(
        'rechaza origen ajeno',
        received === 'origin-not-allowed' && code === 1008,
        `code ${code}`,
      );
      resolve();
    });
    ws.on('error', () => undefined);
  });
}

try {
  // 1. Solo el origen configurado puede empezar el handshake.
  await rejectOrigin();

  // 2. El handshake no crea una sala sin un JWT válido.
  await rejectConnection({ type: 'auth', roomId: ROOM, accessToken: 'falso' }, 'unauthorized');
  await rejectConnection(
    { type: 'auth', roomId: 'test-room', accessToken: 'test:ana' },
    'invalid-room',
  );
  await rejectConnection(
    { type: 'auth', roomId: ROOM.replace('voice:', 'VOICE:'), accessToken: 'test:ana' },
    'invalid-room',
  );
  await rejectConnection({ type: 'ping', t: 1 }, 'authentication-required');

  // 2. Dos miembros autorizados comparten señalización, no antes.
  const a = await connect(ROOM, 'test:ana');
  check('welcome con peerId', typeof a.welcome.peerId === 'string' && a.welcome.peerId.length > 10);
  check('sala vacía al entrar', a.welcome.peers.length === 0);
  check('nombre sale del autorizador', a.welcome.roomId === ROOM);

  const b = await connect(ROOM, 'test:beto');
  check(
    'el nuevo ve al anterior',
    b.welcome.peers.length === 1 && b.welcome.peers[0].name === 'ana',
  );
  await wait(120);
  check(
    'A recibe peer-joined',
    a.messages.some((message) => message.type === 'peer-joined' && message.peer.name === 'beto'),
  );

  // 3. Solo se reenvían mensajes de señalización válidos y dirigidos.
  b.ws.send(
    JSON.stringify({
      type: 'sdp',
      to: a.welcome.peerId,
      sdp: { type: 'offer', sdp: 'fake' },
      kind: 'offer',
    }),
  );
  await wait(120);
  const sdp = a.messages.find((message) => message.type === 'sdp');
  check(
    'SDP llega al destinatario',
    Boolean(sdp) && sdp.from === b.welcome.peerId && sdp.kind === 'offer',
  );

  b.ws.send(
    JSON.stringify({ type: 'ice', to: a.welcome.peerId, candidate: { candidate: 'cand' } }),
  );
  await wait(120);
  check(
    'ICE se reenvía',
    a.messages.some((message) => message.type === 'ice'),
  );

  b.ws.send(JSON.stringify({ type: 'mute', muted: true }));
  await wait(120);
  check(
    'estado de mute al resto',
    a.messages.some((message) => message.type === 'peer-muted' && message.muted === true),
  );

  a.messages.length = 0;
  a.ws.send(JSON.stringify({ type: 'ping', t: 123 }));
  await wait(120);
  const pong = a.messages.find((message) => message.type === 'pong');
  check('pong devuelve el mismo t', pong?.t === 123);

  a.ws.send('esto no es json {{{');
  await wait(80);
  a.ws.send(JSON.stringify({ type: 'ping', t: 456 }));
  await wait(120);
  check(
    'basura no rompe el socket',
    a.messages.some((message) => message.type === 'pong' && message.t === 456),
  );

  b.ws.close();
  await wait(150);
  check(
    'A ve la salida de B',
    a.messages.some((message) => message.type === 'peer-left'),
  );
  a.ws.close();
  await wait(100);

  // 4. El límite de sala se conserva después de la autenticación.
  const many = [];
  for (let i = 0; i < 12; i += 1) many.push(await connect(ROOM, `test:p${i}`));
  await rejectConnection(
    { type: 'auth', roomId: ROOM, accessToken: 'test:extra' },
    'room-full',
    1013,
  );
  many.forEach((entry) => entry.ws.close());
} finally {
  await server.close();
}

const failed = results.filter((result) => !result[1]).length;
console.log(`\n${results.length - failed}/${results.length} pruebas OK`);
process.exitCode = failed ? 1 : 0;
