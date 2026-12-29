// Sends bots over the course without a room and prints where they fall and how long they need.
import { createBody, stepBody, STEP } from '../src/shared/body.ts';
import { createBot, steerBot } from '../src/shared/bot.ts';
import { createCourseState, FINISH_DISTANCE, getBridgeProgress, getBridgeRate, findPlate } from '../src/shared/course.ts';
const groupSize = Number(process.argv[2] ?? 6);
let seed = Number(process.argv[3] ?? 1);
const random = () => { seed = (seed * 16807) % 2147483647; return seed / 2147483647; };
for (let i = 0; i < 5; i++) random();
const state = createCourseState();
const pilots = Array.from({ length: groupSize }, (_, place) => ({ body: createBody(place), bot: createBot(random), done: 0, falls: new Map<string, number>(), hits: 0 }));
for (let step = 0; step * STEP < 260; step++) {
  const time = step * STEP;
  const plates = new Set(pilots.map(p => findPlate(p.body.position)).filter(i => i >= 0));
  state.bridge = { progress: getBridgeProgress(state.bridge, time), rate: getBridgeRate(plates.size, groupSize), since: time };
  pilots.forEach((p, place) => {
    const before = -p.body.position.z;
    stepBody(p.body, steerBot(p.bot, p.body, place, time, state), time, state, pilots.filter(o => o !== p).map(o => o.body));
    if (p.body.events.includes('fall')) { const key = String(Math.round(before / 5) * 5); p.falls.set(key, (p.falls.get(key) ?? 0) + 1); }
    if (p.body.events.includes('hit')) p.hits++;
    if (!p.done && -p.body.position.z > FINISH_DISTANCE && p.body.isGrounded) p.done = time;
  });
}
for (const p of pilots) console.log(p.done.toFixed(1), 'cp', p.body.checkpointIndex, 'at', (-p.body.position.z).toFixed(0), 'hits', p.hits, 'falls', JSON.stringify([...p.falls]));
