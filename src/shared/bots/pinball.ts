import { RUN_SPEED } from '../body.ts';
import type { Aim, Situation } from '../bot.ts';
import { BALLS, BUMPERS, EJECTOR_RADIUS, EJECTOR_WARNING, FLIPPER_PIVOT, TABLE_HALF, getBall, getEjectors, getPull } from '../levels/pinball.ts';
import { hashNumber } from '../math.ts';
import { followMood } from './mood.ts';

const DIRECTIONS = 12;
/** Below this line it is only a matter of time. */
const DANGER_LINE = 5;

export function steerOnTable(situation: Situation): Aim {
  const { bot, body, courseTime, place } = situation;
  const { position } = body;
  const pull = getPull(courseTime);
  if (position.z > DANGER_LINE && position.y > -12) {
    // Up again, but not into a flipper or a bumper
    const x = Math.abs(position.x) > FLIPPER_PIVOT.x - 1 ? Math.sign(position.x) * (FLIPPER_PIVOT.x - 1.5) : position.x;
    return { ...goAround(x, position.z - 5, position), mayStop: false, mayJumpOff: false, jump: false, shove: false };
  }
  // The less skill, the later she sees a ball.
  const foresight = 0.25 + bot.skill * 0.6;
  if (courseTime > bot.dreamsUntil && isInDanger(situation, position, foresight)) return dodge(situation, foresight, pull);
  const homeZ = -5 + ((place * 0.618) % 1) * 7;
  const mood = followMood(situation, {
    pick: (random) => ({ x: (random() - 0.5) * (TABLE_HALF.x * 2 - 4), z: homeZ + (random() - 0.5) * 7 }),
    isInside: (x, z) => Math.abs(x) < TABLE_HALF.x - 0.7 && z > -TABLE_HALF.z + 1 && z < DANGER_LINE,
    boldness: 0.9,
  });
  // The table pulls all the time, so she aims higher than she wants to go.
  return { ...mood, ...goAround(mood.x, mood.z - pull * 0.5, position) };
}

/** Beside a bumper that is in the way. */
function goAround(x: number, z: number, position: { x: number; z: number }): { x: number; z: number } {
  for (const bumper of BUMPERS) {
    const [awayX, awayZ] = [bumper.x - position.x, bumper.z - position.z];
    const distance = Math.hypot(awayX, awayZ);
    const isTowards = awayX * (x - position.x) + awayZ * (z - position.z) > 0;
    if (distance > bumper.radius + 1.3 || !isTowards) continue;
    const side = awayX > 0 ? -1 : 1;
    return { x: position.x + side * 2.5, z: Math.min(z, position.z - 0.6) };
  }
  return { x, z };
}

/** How close a ball comes to a place within the next moment. */
function measureDanger({ bot, courseTime, state, pilotId }: Situation, x: number, z: number, from: number, to: number): number {
  let danger = 0;
  BALLS.forEach(({ radius }, ball) => {
    // Nobody can keep an eye on all of them.
    if (hashNumber(pilotId * 13 + ball * 7 + Math.floor(courseTime / 2.5)) > 0.35 + bot.skill * 0.5) return;
    for (let ahead = from; ahead <= to; ahead += 0.15) {
      const place = getBall(ball, courseTime + ahead, state);
      if (!place) continue;
      const room = Math.hypot(place.x - x, place.z - z) - radius - 0.5;
      if (room < 1) danger = Math.max(danger, 1 - Math.max(0, room) * 0.9 - ahead * 0.15);
    }
  });
  for (const ejector of getEjectors(courseTime, state)) {
    // Some notice the light at once, others only when the plate is almost full.
    const isNoticed = courseTime > ejector.at - EJECTOR_WARNING * (0.3 + bot.skill * 0.7) && courseTime < ejector.at + 0.1;
    if (isNoticed) danger = Math.max(danger, 1.1 - Math.max(0, Math.hypot(ejector.x - x, ejector.z - z) - EJECTOR_RADIUS) * 0.9);
  }
  return danger;
}

function isInDanger(situation: Situation, { x, z }: { x: number; z: number }, foresight: number): boolean {
  return measureDanger(situation, x, z, 0, foresight) > 0.35;
}

function dodge(situation: Situation, foresight: number, pull: number): Aim {
  const { bot, body } = situation;
  const { x, z } = body.position;
  let best = { x, z };
  let bestCost = Infinity;
  for (let direction = 0; direction < DIRECTIONS; direction++) {
    const angle = (direction / DIRECTIONS) * Math.PI * 2;
    const [wayX, wayZ] = [Math.cos(angle), Math.sin(angle)];
    const point = { x: x + wayX * RUN_SPEED * 0.4, z: z + wayZ * RUN_SPEED * 0.4 };
    if (Math.abs(point.x) > TABLE_HALF.x - 0.8 || point.z < -TABLE_HALF.z + 1) continue;
    const isBlocked = BUMPERS.some((bumper) => Math.hypot(bumper.x - point.x, bumper.z - point.z) < bumper.radius + 0.6);
    const cost = measureDanger(situation, point.x, point.z, 0.2, foresight + 0.3) * 6 + Math.max(0, point.z - 1) * 0.5 + (isBlocked ? 4 : 0) + bot.random() * (1.6 - bot.skill);
    if (cost >= bestCost) continue;
    bestCost = cost;
    best = { x: x + wayX * 3, z: z + wayZ * 3 };
  }
  // Too late to get out of the way
  const isLast = measureDanger(situation, x, z, 0.1, 0.25) > 0.8;
  return { x: best.x, z: best.z - pull * 0.4, mayStop: false, mayJumpOff: false, jump: isLast && bot.random() < 0.3 + bot.skill * 0.5, shove: false };
}
