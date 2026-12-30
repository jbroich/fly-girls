import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import type { ChildProcess } from 'node:child_process';
import { createServer } from 'node:http';
import type { AddressInfo } from 'node:net';
import { after, before, test } from 'node:test';
import WebSocket from 'ws';
import type { RoomView, ServerMessage } from '../src/shared/protocol.ts';
import { createResult } from '../src/server/result.ts';

/* The real server against a small stand-in for the Game API. */

const TOKEN = 'local-test-token';
const PORT = 18_431;
const ORIGIN = `http://localhost:${PORT}`;
const calls: { method: string; path: string; authorization: string | undefined }[] = [];
let isHubDown = true;
let game: ChildProcess;

const participants = [
  { playerId: 'p_mia', displayName: 'Mia <b>', host: true },
  { playerId: 'p_jonas', displayName: 'Jonas', host: false },
];

const hub = createServer((request, response) => {
  let body = '';
  request.on('data', (chunk) => (body += chunk));
  request.on('end', () => {
    calls.push({ method: request.method!, path: request.url!, authorization: request.headers.authorization });
    const reply = (status: number, content: unknown): void => {
      response.writeHead(status, { 'Content-Type': 'application/json' });
      response.end(JSON.stringify(content));
    };
    if (request.url === '/v1/session') {
      if (isHubDown) {
        isHubDown = false;
        return reply(503, {});
      }
      return reply(200, { sessionId: 's', players: participants, someFutureField: 1 });
    }
    if (request.url === '/v1/heartbeat') return reply(200, { action: 'CONTINUE' });
    if (request.url === '/v1/tickets/redeem') {
      const { ticket } = JSON.parse(body) as { ticket: string };
      const player = participants.find((candidate) => `ticket-${candidate.playerId}` === ticket);
      return player ? reply(200, player) : reply(422, { code: 'TICKET_INVALID' });
    }
    return reply(404, {});
  });
});

before(async () => {
  await new Promise<void>((resolve) => hub.listen(0, resolve));
  const hubPort = (hub.address() as AddressInfo).port;
  game = spawn(process.execPath, ['src/server/main.ts'], {
    stdio: 'inherit',
    env: {
      ...process.env, PORT: String(PORT), GAMEHUB_API_URL: `http://localhost:${hubPort}/v1`, GAMEHUB_INSTANCE_TOKEN: TOKEN,
      GAMEHUB_SESSION_ID: 's', GAMEHUB_PUBLIC_URL: ORIGIN, GAMEHUB_RETURN_URL: 'http://localhost:1/lobby',
    },
  });
});

after(() => {
  game.kill();
  hub.close();
});

async function waitForHealth(): Promise<number[]> {
  const statuses: number[] = [];
  const deadline = Date.now() + 10_000;
  while (Date.now() < deadline) {
    const status = await fetch(`${ORIGIN}/health`).then((response) => response.status, () => 0);
    statuses.push(status);
    if (status === 200) return statuses;
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
  throw new Error('The game does not get ready');
}

function join(ticket: string, origin = ORIGIN): Promise<Response> {
  return fetch(`${ORIGIN}/join`, { method: 'POST', headers: { 'Content-Type': 'application/json', Origin: origin }, body: JSON.stringify({ ticket }) });
}

function connect(cookie: string, origin: string): Promise<ServerMessage | number> {
  return new Promise((resolve, reject) => {
    const socket = new WebSocket(`ws://localhost:${PORT}/ws`, { headers: { Cookie: cookie, Origin: origin } });
    socket.on('message', (content) => {
      resolve(JSON.parse(content.toString()) as ServerMessage);
      socket.close();
    });
    socket.on('unexpected-response', (_, response) => resolve(response.statusCode!));
    socket.on('error', reject);
  });
}

test('the game is only healthy once it knows the participants, also after an outage', async () => {
  const statuses = await waitForHealth();
  assert.ok(statuses.includes(503));
  assert.ok(calls.every((call) => call.authorization === `Bearer ${TOKEN}`));
  assert.ok(calls.some((call) => call.path === '/v1/heartbeat'));
});

test('a valid ticket leads into the game, everything else is refused', async () => {
  await waitForHealth();
  assert.equal((await join('ticket-p_mia', 'https://another-game.example.com')).status, 403);
  assert.equal((await join('wrong')).status, 422);
  const joined = await join('ticket-p_mia');
  assert.equal(joined.status, 204);
  const header = joined.headers.get('set-cookie')!;
  assert.match(header, /^__Host-player=[\w-]{40,}; Path=\/; Secure; HttpOnly; SameSite=Lax$/);
  const cookie = header.split(';')[0]!;

  assert.equal(await connect(cookie, 'https://another-game.example.com'), 403);
  assert.equal(await connect('__Host-player=guessed', ORIGIN), 401);
  const welcome = await connect(cookie, ORIGIN);
  assert.ok(typeof welcome === 'object' && welcome.type === 'welcome');
  const pilot = welcome.room.pilots.find((candidate) => candidate.id === welcome.pilotId)!;
  assert.equal(pilot.name, 'Mia <b>');
  assert.ok(pilot.isHost);
  assert.ok(!JSON.stringify(welcome).includes('p_mia'));
});

test('files outside the pages are not served', async () => {
  await waitForHealth();
  assert.equal((await fetch(`${ORIGIN}/..%2fpackage.json`)).status, 404);
  assert.equal((await fetch(`${ORIGIN}/%2e%2e/package.json`)).status, 404);
});

test('the result names every participant once', () => {
  const pilotIds = new Map([['p_mia', 1], ['p_jonas', 2]]);
  const room = {
    settings: { plan: 'day', crowd: 0 }, runCount: 1,
    pilots: [{ id: 1, points: 10 }, { id: 2, points: 12 }],
  } as unknown as RoomView;
  assert.deepEqual(createResult(participants, pilotIds, new Set(['p_mia']), room), {
    outcome: 'COMPLETED',
    players: [
      { playerId: 'p_mia', placement: 2, score: 10 },
      { playerId: 'p_jonas', placement: 1, score: 12, finished: false },
    ],
  });
  const drawn = { ...room, pilots: room.pilots.map((pilot) => ({ ...pilot, points: 12 })) } as RoomView;
  const result = createResult(participants, pilotIds, new Set(['p_mia', 'p_jonas']), drawn);
  assert.ok(result.outcome === 'COMPLETED' && result.players.every((player) => player.placement === 1), 'the same feathers share the place');
  assert.equal(createResult(participants, pilotIds, new Set(), { ...room, runCount: 0 }).outcome, 'ABORTED');
});
