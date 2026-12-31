// Plays through the real server without a browser: node tools/autopilot.ts http://localhost:8081/play/2 [more links]
// With HOSTS=1, the host starts once everybody is there and ends the session after ROUNDS rounds, one by default.
// With an address of the game itself instead of a player link, it joins without a hub. COPIES=50 joins that often.
import WebSocket from 'ws';
import { STEP, createBody, stepBody } from '../src/shared/body.ts';
import type { Body, Neighbor } from '../src/shared/body.ts';
import { createBot, steerBot } from '../src/shared/bot.ts';
import { applyChange } from '../src/shared/change.ts';
import { NeighborGrid, createMotion, readNeighbor } from '../src/shared/flock.ts';
import type { Level, LevelState } from '../src/shared/level.ts';
import { LEVELS } from '../src/shared/levels/index.ts';
import type { ClientMessage, RoomView, ServerMessage } from '../src/shared/protocol.ts';
import { decodeMotions } from '../src/shared/wire.ts';

async function play(link: string): Promise<void> {
  const visit = await fetch(link, { redirect: 'manual' });
  const address = new URL(visit.headers.get('location') ?? link, link);
  const ticket = new URLSearchParams(address.hash.slice(1)).get('gamehub_ticket');
  let cookie = '';
  if (ticket) {
    const joined = await fetch(new URL('/join', address), {
      method: 'POST', headers: { 'Content-Type': 'application/json', Origin: address.origin }, body: JSON.stringify({ ticket }),
    });
    if (!joined.ok) throw new Error(`Joining failed with ${joined.status}`);
    cookie = joined.headers.get('set-cookie')!.split(';')[0]!;
  }
  const socket = new WebSocket(`ws://${address.host}/ws`, { headers: { Origin: address.origin, Cookie: cookie } });
  const send = (message: ClientMessage): void => socket.send(JSON.stringify(message));
  let room: RoomView | null = null;
  let pilotId = 0;
  let offset = 0;
  let body: Body | null = null;
  let level: Level = LEVELS.morning;
  let state: LevelState = level.createState(1, 2);
  let simulated = 0;
  let bot = createBot(Math.random);
  let everybody: Neighbor[] = [];
  let others = new NeighborGrid<{ neighbor: Neighbor }>([]);
  const getScore = (id: number): number => room?.pilots.find((pilot) => pilot.id === id)?.score ?? 0;

  function prepareRound(view: RoomView): void {
    const own = view.pilots.find((pilot) => pilot.id === pilotId)!;
    level = LEVELS[view.level];
    state = level.createState(view.seed, view.groupSize);
    bot = createBot(Math.random);
    body = own.isIn ? createBody(level, state, own.place) : null;
    simulated = 0;
  }

  function actAsHost({ pilots, phase, runCount }: RoomView): void {
    if (!process.env.HOSTS || !pilots.find((pilot) => pilot.id === pilotId)?.isHost) return;
    if (phase === 'lobby' && pilots.every((pilot) => pilot.isOnline)) send({ type: 'start' });
    if (phase === 'results' && runCount >= Number(process.env.ROUNDS ?? 1)) send({ type: 'close' });
  }

  socket.on('message', (content: Buffer, isBinary) => {
    const message = isBinary ? decodeMotions(new Uint8Array(content).buffer) : (JSON.parse(content.toString()) as ServerMessage);
    if (message.type === 'welcome') {
      pilotId = message.pilotId;
      offset = message.now - Date.now();
      room = message.room;
      // Whoever joins last is not told about any change afterwards.
      actAsHost(room);
    } else if (message.type === 'change' && room) {
      const next = applyChange(room, message.change);
      if (next.phase === 'countdown' && (room.phase !== 'countdown' || room.startsAt !== next.startsAt)) prepareRound(next);
      if (next.phase !== room.phase && pilotId === Math.min(...next.pilots.filter((pilot) => !pilot.isBot).map((pilot) => pilot.id))) console.log(next.phase, next.level, `${next.groupSize} fly, ${next.reserve} get further in any case`);
      room = next;
      if (room.phase === 'closed') socket.close();
      actAsHost(room);
    } else if (message.type === 'touch') state.touches[message.index] = message.courseTime;
    else if (message.type === 'state') Object.assign(state, message.change);
    else if (message.type === 'motions') {
      everybody = message.motions.map(([id, ...motion]) => readNeighbor({ id, motion, score: getScore(id) }));
      others = new NeighborGrid(everybody.map((neighbor) => ({ neighbor })));
    }
  });
  const timer = setInterval(() => {
    if (!room || room.phase !== 'running') return;
    const { place, isIn, finishedAfter, outAfter } = room.pilots.find((pilot) => pilot.id === pilotId)!;
    if (outAfter !== null && Math.random() < 0.02) send({ type: 'puff' });
    const pilot = body;
    if (!pilot || !isIn || finishedAfter !== null || outAfter !== null) return;
    const courseTime = (Date.now() + offset - room.startsAt) / 1000;
    while (simulated + STEP <= courseTime) {
      simulated += STEP;
      const neighbors = others.find(pilot.position.x, pilot.position.z, pilotId);
      stepBody(level, pilot, steerBot({ level, state, bot, body: pilot, pilotId, place, courseTime: simulated, score: getScore(pilotId), neighbors, everybody }), simulated, state, neighbors);
      for (const index of pilot.touched) send({ type: 'touch', index });
    }
    send({ type: 'motion', motion: createMotion(pilot) });
  }, 50);
  socket.on('close', () => clearInterval(timer));
}

const links = process.argv.slice(2).flatMap((link) => Array.from({ length: Number(process.env.COPIES ?? 1) }, () => link));
await Promise.all(links.map(play));
