import { randomBytes } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import type { IncomingMessage, ServerResponse } from 'node:http';
import { extname, join, normalize, sep } from 'node:path';
import { fileURLToPath } from 'node:url';
import { WebSocketServer } from 'ws';
import type { WebSocket } from 'ws';
import { readClientMessage } from '../shared/protocol.ts';
import type { ServerMessage } from '../shared/protocol.ts';
import { DEFAULT_SETTINGS, Room } from '../shared/room.ts';
import { encodeMotions } from '../shared/wire.ts';
import { HubConnection } from './hub.ts';
import type { Participant } from './hub.ts';
import { createResult } from './result.ts';

/*
 * One process is one group. With the variables of the GameHub it follows the Game Contract,
 * without them everybody who opens the address plays along, for trying it out in a local network.
 */

const port = Number(process.env.PORT ?? 8080);
const pagesFolder = process.env.DIST ?? fileURLToPath(new URL('../dist', import.meta.url));
const publicUrl = process.env.GAMEHUB_PUBLIC_URL;
const publicOrigin = publicUrl ? new URL(publicUrl).origin : null;
const returnUrl = process.env.GAMEHUB_RETURN_URL ?? null;
const hub = process.env.GAMEHUB_API_URL && process.env.GAMEHUB_INSTANCE_TOKEN
  ? new HubConnection(process.env.GAMEHUB_API_URL, process.env.GAMEHUB_INSTANCE_TOKEN)
  : null;
if (hub && !publicOrigin) throw new Error('GAMEHUB_PUBLIC_URL is missing');

const COOKIE_NAME = '__Host-player';
const EMPTY_ROOM_MILLISECONDS = 90_000;
const RESULTS_MILLISECONDS = 90_000;
const NOBODY_CAME_MILLISECONDS = 4 * 60_000;
const MESSAGES_PER_SECOND = 90;

let isReady = false;
let isOver = false;
let participants: Participant[] = [];
/** Player of the hub to pilot. */
const pilotIds = new Map<string, number>();
const playedIds = new Set<string>();
/** Value of the cookie to player of the hub. */
const playerSessions = new Map<string, string>();
const sockets = new Map<number, WebSocket>();

/** The same message goes to everybody, so it is only encoded for the first one. */
let lastSent: { message: ServerMessage; content: string | Uint8Array } | null = null;
function encodeMessage(message: ServerMessage): string | Uint8Array {
  if (lastSent?.message !== message) lastSent = { message, content: message.type === 'motions' ? encodeMotions(message) : JSON.stringify(message) };
  return lastSent.content;
}

const room = new Room({
  now: () => Date.now(),
  random: Math.random,
  hasHub: hub !== null,
  returnUrl,
  settings: DEFAULT_SETTINGS,
  send(pilotId, message) {
    const socket = sockets.get(pilotId);
    // A line that cannot keep up gets fewer movements instead of an ever longer queue.
    if (socket?.readyState !== 1 || (message.type === 'motions' && socket.bufferedAmount > 30_000)) return;
    socket.send(encodeMessage(message));
  },
  onClose: () => void endSession(),
});

async function endSession(): Promise<void> {
  if (!hub || isOver) return;
  isOver = true;
  await hub.submitResult(createResult(participants, pilotIds, playedIds, room.createView()));
  hub.stopHeartbeat();
}

// ---------------------------------------------------------------- HTTP

const CONTENT_TYPES: Record<string, string> = {
  '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.css': 'text/css', '.woff2': 'font/woff2',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.webp': 'image/webp', '.mp3': 'audio/mpeg',
};

function readBody(request: IncomingMessage): Promise<string> {
  return new Promise((resolve, reject) => {
    let body = '';
    request.setEncoding('utf8');
    request.on('data', (chunk: string) => {
      body += chunk;
      if (body.length > 4096) reject(new Error('The body is too large'));
    });
    request.on('end', () => resolve(body));
    request.on('error', reject);
  });
}

function hasAllowedOrigin(request: IncomingMessage): boolean {
  if (publicOrigin) return request.headers.origin === publicOrigin;
  try {
    return new URL(request.headers.origin ?? '').host === request.headers.host;
  } catch {
    return false;
  }
}

function answer(response: ServerResponse, status: number, body?: unknown, headers: Record<string, string> = {}): void {
  response.writeHead(status, { 'Cache-Control': 'no-store', ...(body === undefined ? {} : { 'Content-Type': 'application/json' }), ...headers });
  response.end(body === undefined ? undefined : JSON.stringify(body));
}

async function joinWithTicket(request: IncomingMessage, response: ServerResponse): Promise<void> {
  if (!hub) return answer(response, 404);
  if (!hasAllowedOrigin(request)) return answer(response, 403);
  let ticket: unknown;
  try {
    ticket = (JSON.parse(await readBody(request)) as { ticket?: unknown }).ticket;
  } catch {
    return answer(response, 400);
  }
  if (typeof ticket !== 'string' || ticket.length > 512) return answer(response, 400);
  const player = await hub.redeemTicket(ticket);
  if (!player || !pilotIds.has(player.playerId)) return answer(response, 422, { returnUrl });
  const sessionKey = randomBytes(32).toString('base64url');
  playerSessions.set(sessionKey, player.playerId);
  answer(response, 204, undefined, { 'Set-Cookie': `${COOKIE_NAME}=${sessionKey}; Path=/; Secure; HttpOnly; SameSite=Lax` });
}

/** What has been read stays in memory once, or a hundred pilots loading the music together would need it a hundred times. */
const pages = new Map<string, Promise<Buffer>>();
function readPage(file: string): Promise<Buffer> {
  const known = pages.get(file);
  if (known) return known;
  const content = readFile(file);
  pages.set(file, content);
  // Only files that exist, so that nobody can fill the memory with other addresses.
  content.catch(() => pages.delete(file));
  return content;
}

async function sendPage(path: string, response: ServerResponse): Promise<void> {
  const file = normalize(join(pagesFolder, path === '/' ? 'index.html' : path));
  if (!file.startsWith(normalize(pagesFolder) + sep)) return answer(response, 404);
  try {
    const content = await readPage(file);
    response.writeHead(200, {
      'Content-Type': CONTENT_TYPES[extname(file)] ?? 'application/octet-stream',
      'Cache-Control': path.startsWith('/assets/') ? 'public, max-age=31536000, immutable' : 'no-cache',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'no-referrer',
    });
    response.end(content);
  } catch {
    answer(response, 404);
  }
}

const server = createServer((request, response) => {
  const { pathname } = new URL(request.url ?? '/', 'http://game');
  const handle = async (): Promise<void> => {
    if (pathname === '/health') return answer(response, isReady ? 200 : 503);
    if (pathname === '/join' && request.method === 'POST') return joinWithTicket(request, response);
    if (pathname === '/setup') return answer(response, 200, { hasHub: hub !== null, returnUrl });
    if (request.method === 'GET') return sendPage(decodeURIComponent(pathname), response);
    return answer(response, 405);
  };
  handle().catch(() => {
    if (!response.headersSent) answer(response, 400);
  });
});

// ---------------------------------------------------------------- WebSocket

const socketServer = new WebSocketServer({ noServer: true, maxPayload: 2048 });

function findPilotOf(request: IncomingMessage): number | null {
  if (!hub) return room.addPilot('Pilotin', false);
  const cookie = request.headers.cookie?.split('; ').find((part) => part.startsWith(`${COOKIE_NAME}=`));
  const playerId = playerSessions.get(cookie?.slice(COOKIE_NAME.length + 1) ?? '');
  if (playerId === undefined) return null;
  playedIds.add(playerId);
  return pilotIds.get(playerId) ?? null;
}

server.on('upgrade', (request, socket, head) => {
  const refuse = (status: string): void => {
    socket.end(`HTTP/1.1 ${status}\r\nConnection: close\r\nContent-Length: 0\r\n\r\n`);
  };
  if (!request.url?.startsWith('/ws') || !hasAllowedOrigin(request)) return refuse('403 Forbidden');
  const pilotId = findPilotOf(request);
  if (pilotId === null) return refuse('401 Unauthorized');
  socketServer.handleUpgrade(request, socket, head, (webSocket) => connect(webSocket, pilotId));
});

function connect(socket: WebSocket, pilotId: number): void {
  // The same player on a second device or after reloading: the newer page continues.
  sockets.get(pilotId)?.close(4001, 'Woanders geöffnet');
  sockets.set(pilotId, socket);
  let messagesLeft = MESSAGES_PER_SECOND;
  let isAlive = true;
  const refill = setInterval(() => (messagesLeft = MESSAGES_PER_SECOND), 1000);
  const check = setInterval(() => {
    if (!isAlive) return socket.terminate();
    isAlive = false;
    socket.ping();
  }, 10_000);
  socket.on('pong', () => (isAlive = true));
  socket.on('error', () => socket.terminate());
  socket.on('message', (content, isBinary) => {
    if (isBinary || messagesLeft-- <= 0) return;
    const message = readClientMessage(content.toString());
    if (message) room.receive(pilotId, message);
  });
  socket.on('close', () => {
    clearInterval(refill);
    clearInterval(check);
    if (sockets.get(pilotId) !== socket) return;
    sockets.delete(pilotId);
    if (hub) room.disconnectPilot(pilotId);
    else room.removePilot(pilotId);
  });
  room.connectPilot(pilotId);
}

// ---------------------------------------------------------------- Start and end

setInterval(() => room.update(), 50);

let lastSomeoneAt = Date.now();
let hasSomeoneCome = false;
let resultsSince = 0;
if (hub) {
  setInterval(() => {
    const now = Date.now();
    if (room.countOnline() > 0) {
      lastSomeoneAt = now;
      hasSomeoneCome = true;
    }
    resultsSince = room.getPhase() === 'results' ? resultsSince || now : 0;
    const patience = hasSomeoneCome ? EMPTY_ROOM_MILLISECONDS : NOBODY_CAME_MILLISECONDS;
    if (now - lastSomeoneAt > patience || (resultsSince > 0 && now - resultsSince > RESULTS_MILLISECONDS)) room.closeByServer();
  }, 1000);
  hub.startHeartbeat(() => {
    isOver = true;
    room.closeByServer();
    hub.stopHeartbeat();
  });
}

server.listen(port, () => console.log(`Fly Girls on port ${port}, ${hub ? 'with the GameHub' : 'without a hub'}`));

if (hub) {
  participants = await hub.loadParticipants();
  for (const participant of participants) {
    const pilotId = room.addPilot(participant.displayName, participant.host, false);
    if (pilotId !== null) pilotIds.set(participant.playerId, pilotId);
  }
}
isReady = true;

for (const signal of ['SIGTERM', 'SIGINT'] as const) process.on(signal, () => process.exit(0));
