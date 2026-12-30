// Plays through the real server without a browser: node tools/autopilot.ts http://localhost:8081/play/2 [more links]
// With HOSTS=1, the host starts once everybody is there and ends the session after ROUNDS rounds, one by default.
// With an address of the game itself instead of a player link, it joins without a hub.
import WebSocket from 'ws';
import { STEP, createBody, stepBody } from '../src/shared/body.ts';
import type { Body, Neighbor } from '../src/shared/body.ts';
import { createBot, steerBot } from '../src/shared/bot.ts';
import type { Level, LevelState } from '../src/shared/level.ts';
import { getPace } from '../src/shared/levels/evening.ts';
import { LEVELS } from '../src/shared/levels/index.ts';
import type { ClientMessage, RoomView, ServerMessage } from '../src/shared/protocol.ts';
import { createMotion, readNeighbor } from '../src/shared/room.ts';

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
  const bot = createBot(Math.random);
  const others = new Map<number, Neighbor>();

  function prepareRound(view: RoomView): void {
    const own = view.pilots.find((pilot) => pilot.id === pilotId)!;
    level = LEVELS[view.level];
    state = level.createState(view.seed, view.groupSize);
    body = createBody(level, state, own.place, own.spares);
    simulated = 0;
  }

  socket.on('message', (content) => {
    const message = JSON.parse(content.toString()) as ServerMessage;
    if (message.type === 'welcome') {
      pilotId = message.pilotId;
      offset = message.now - Date.now();
      room = message.room;
    } else if (message.type === 'room') {
      if (message.room.phase === 'countdown' && room?.phase !== 'countdown') prepareRound(message.room);
      if (message.room.phase !== room?.phase) console.log(link, message.room.phase, message.room.level);
      room = message.room;
      if (room.phase === 'closed') socket.close();
      const own = room.pilots.find((pilot) => pilot.id === pilotId);
      if (process.env.HOSTS && own?.isHost) {
        if (room.phase === 'lobby' && room.pilots.every((pilot) => pilot.isOnline)) send({ type: 'start' });
        if (room.phase === 'results' && room.runCount >= Number(process.env.ROUNDS ?? 1)) send({ type: 'close' });
      }
    } else if (message.type === 'cushion') state.cushionTouches[message.index] = message.courseTime;
    else if (message.type === 'state') Object.assign(state, message.change);
    else if (message.type === 'motions') {
      others.clear();
      for (const [id, ...motion] of message.motions) if (id !== pilotId) others.set(id, readNeighbor(id, motion));
    }
    else if (message.type === 'news' && message.pilotId === pilotId) console.log(link, message.about, message.worth);
  });
  const timer = setInterval(() => {
    if (!room || room.phase !== 'running') return;
    // Whoever joins after the countdown has begun flies along as well.
    if (!body) prepareRound(room);
    const pilot = body!;
    const courseTime = (Date.now() + offset - room.startsAt) / 1000;
    const place = room.pilots.find((pilot) => pilot.id === pilotId)!.place;
    while (simulated + STEP <= courseTime) {
      simulated += STEP;
      const neighbors = [...others.values()];
      pilot.pace = getPace(state, pilotId);
      stepBody(level, pilot, steerBot({ level, state, bot, body: pilot, pilotId, place, courseTime: simulated, neighbors }), simulated, state, neighbors);
      for (const index of pilot.touchedCushions) send({ type: 'cushion', index });
    }
    if (pilot.isOut && Math.random() < 0.02) send({ type: 'puff' });
    send({ type: 'motion', motion: createMotion(pilot) });
  }, 50);
  socket.on('close', () => clearInterval(timer));
}

await Promise.all(process.argv.slice(2).map(play));
