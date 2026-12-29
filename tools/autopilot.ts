// Plays through the real server without a browser: node tools/autopilot.ts http://localhost:8081/play/2 [more links]
// With HOSTS=1, the host starts once everybody is there and ends the session after one run.
// With an address of the game itself instead of a player link, it joins without a hub.
import WebSocket from 'ws';
import { ACTIONS, STEP, createBody, stepBody } from '../src/shared/body.ts';
import type { Body, Neighbor } from '../src/shared/body.ts';
import { createBot, steerBot } from '../src/shared/bot.ts';
import { createCourseState } from '../src/shared/course.ts';
import type { ClientMessage, RoomView, ServerMessage } from '../src/shared/protocol.ts';
import { createMotion } from '../src/shared/room.ts';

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
  let course = createCourseState();
  let simulated = 0;
  const bot = createBot(Math.random);
  const others = new Map<number, Neighbor>();

  socket.on('message', (content) => {
    const message = JSON.parse(content.toString()) as ServerMessage;
    if (message.type === 'welcome') {
      pilotId = message.pilotId;
      offset = message.now - Date.now();
      room = message.room;
    } else if (message.type === 'room') {
      if (message.room.phase === 'countdown' && room?.phase !== 'countdown') {
        body = createBody(message.room.pilots.find((pilot) => pilot.id === pilotId)!.place);
        course = createCourseState();
        simulated = 0;
      }
      if (message.room.phase !== room?.phase) console.log(link, message.room.phase);
      room = message.room;
      if (room.phase === 'closed') socket.close();
      const own = room.pilots.find((pilot) => pilot.id === pilotId);
      if (process.env.HOSTS && own?.isHost) {
        if (room.phase === 'lobby' && room.pilots.every((pilot) => pilot.isOnline)) send({ type: 'start' });
        if (room.phase === 'results') send({ type: 'close' });
      }
    } else if (message.type === 'cushion') course.cushionTouches[message.index] = message.courseTime;
    else if (message.type === 'bridge') course.bridge = message.bridge;
    else if (message.type === 'motions') {
      for (const [id, x, y, z, velocityX, velocityY, velocityZ, facing, action] of message.motions) {
        others.set(id, { position: { x, y, z }, velocity: { x: velocityX, y: velocityY, z: velocityZ }, facing, action: ACTIONS[action] ?? 'move' });
      }
    }
    else if (message.type === 'finish') console.log(link, 'finish of pilot', message.pilotId, 'rank', message.rank);
  });
  const timer = setInterval(() => {
    if (!room || room.phase !== 'running') return;
    // Whoever joins after the countdown has begun flies along as well.
    body ??= createBody(room.pilots.find((pilot) => pilot.id === pilotId)!.place);
    const courseTime = (Date.now() + offset - room.startsAt) / 1000;
    const place = room.pilots.find((pilot) => pilot.id === pilotId)!.place;
    while (simulated + STEP <= courseTime) {
      simulated += STEP;
      stepBody(body, steerBot(bot, body, place, simulated, course), simulated, course, [...others].filter(([id]) => id !== pilotId).map(([, other]) => other));
      for (const index of body.touchedCushions) send({ type: 'cushion', index });
    }
    send({ type: 'motion', motion: createMotion(body) });
  }, 50);
  socket.on('close', () => clearInterval(timer));
}

await Promise.all(process.argv.slice(2).map(play));
