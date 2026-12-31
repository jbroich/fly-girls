import { RUN_SPEED, canShove } from '../body.ts';
import type { Neighbor } from '../body.ts';
import { hasSomebodyInFront } from '../bot.ts';
import type { Aim, Situation } from '../bot.ts';
import { getFace, getWave } from '../levels/alarm.ts';
import { clamp, hashNumber } from '../math.ts';
import { followMood } from './mood.ts';

/** From this far away somebody with a clock is frightening. */
const FEAR_REACH = 7.5;
const DIRECTIONS = 12;

export function steerWithAlarm(situation: Situation): Aim {
  return situation.score > 0 ? chase(situation) : flee(situation);
}

/** After the closest one, but not after the same one as everybody else. */
function chase(situation: Situation): Aim {
  const { bot, body, courseTime, everybody, neighbors, pilotId, state } = situation;
  const { position } = body;
  const others = everybody.filter(({ id, score, action }) => score === 0 && id !== pilotId && action !== 'respawn' && action !== 'ride');
  const wave = getWave(courseTime);
  const isHurried = wave !== null && wave.rings - courseTime < 3.5;
  if (!others.some(({ id }) => id === bot.target) || courseTime > bot.mood.until) {
    // With little time left she takes whoever is closest.
    bot.mood.until = courseTime + (isHurried ? 0.4 : 1.2);
    const getCost = (other: Neighbor): number => Math.hypot(other.position.x - position.x, other.position.z - position.z) + hashNumber(pilotId * 131 + other.id) * (isHurried ? 0.5 : 3);
    bot.target = others.length === 0 ? -1 : others.reduce((best, other) => (getCost(other) < getCost(best) ? other : best)).id;
  }
  const prey = others.find(({ id }) => id === bot.target);
  if (!prey) return { x: 0, z: 0, mayStop: false };
  const away = Math.hypot(prey.position.x - position.x, prey.position.z - position.z);
  const ahead = clamp(away / (RUN_SPEED * 1.8), 0, 0.8) * bot.skill;
  return {
    ...keepInside(prey.position.x + prey.velocity.x * ahead, prey.position.z + prey.velocity.z * ahead, state.groupSize), mayStop: false, mayJumpOff: true,
    jump: isHandComing(situation) || (away > 2 && bot.random() < 0.006), dive: isHurried && away > 1.6 && away < 3.2 && bot.random() < 0.03 + bot.skill * 0.05,
    shove: away < 1.9 && hasSomebodyInFront(body, neighbors) && canShove(body, courseTime) && bot.random() < 0.5,
  };
}

function flee(situation: Situation): Aim {
  const { bot, body, courseTime, everybody, pilotId, state } = situation;
  const { position } = body;
  const holders = everybody.filter(({ id, score, position: other }) => score > 0 && id !== pilotId && Math.hypot(other.x - position.x, other.z - position.z) < FEAR_REACH);
  // The less skill, the more often she does not notice them.
  const isAfraid = holders.length > 0 && courseTime > bot.dreamsUntil && bot.skill > hashNumber(pilotId + Math.floor(courseTime * 0.8)) * 0.95 - 0.15;
  const { radius } = getFace(state.groupSize);
  if (!isAfraid) {
    const mood = followMood(situation, {
      pick(random) {
        const [angle, away] = [random() * Math.PI * 2, 2.2 + (radius - 3.4) * Math.sqrt(random())];
        return { x: Math.cos(angle) * away, z: Math.sin(angle) * away };
      },
      isInside: (x, z) => Math.hypot(x, z) < radius - 0.7,
      boldness: 0.5,
    });
    return { ...mood, jump: mood.jump || isHandComing(situation) };
  }
  let best = { x: 0, z: 0 };
  let bestCost = Infinity;
  for (let direction = 0; direction < DIRECTIONS; direction++) {
    const angle = (direction / DIRECTIONS) * Math.PI * 2;
    const point = { x: position.x + Math.cos(angle) * 4, z: position.z + Math.sin(angle) * 4 };
    const fromMiddle = Math.hypot(point.x, point.z);
    let cost = fromMiddle > radius - 1.2 ? 3 + (fromMiddle - radius) * 1.5 : 0;
    for (const { position: other } of holders) cost += 3 / (0.5 + Math.hypot(other.x - point.x, other.z - point.z)) + 1.4 / (0.5 + Math.hypot(other.x - (position.x + point.x) / 2, other.z - (position.z + point.z) / 2));
    cost -= (body.velocity.x * Math.cos(angle) + body.velocity.z * Math.sin(angle)) * 0.06;
    if (cost >= bestCost) continue;
    bestCost = cost;
    best = point;
  }
  return { ...keepInside(best.x, best.z, state.groupSize), mayStop: false, mayJumpOff: true, jump: isHandComing(situation) || bot.random() < 0.015, shove: false };
}

function keepInside(x: number, z: number, groupSize: number): { x: number; z: number } {
  const shrink = Math.min(1, (getFace(groupSize).radius - 0.8) / Math.max(0.01, Math.hypot(x, z)));
  return { x: x * shrink, z: z * shrink };
}

/** One of the hands is about to sweep her off her feet. */
function isHandComing({ body: { position }, courseTime, bot, level, state }: Situation): boolean {
  if (courseTime < bot.dreamsUntil) return false;
  return level.solids.some((solid) => {
    if (solid.look !== 'clockhand' || solid.shape.kind !== 'box') return false;
    const [now, soon] = [solid.getPose(courseTime, state), solid.getPose(courseTime + 0.28, state)];
    if (!now || !soon) return false;
    const reach = solid.shape.half.x;
    const away = Math.hypot(position.x, position.z);
    if (away > reach * 2 + 0.4 || away < 1.2) return false;
    // On which side of the hand she is now, and in a moment
    const getSide = (pose: typeof now): number => (position.x * pose.position.z - position.z * pose.position.x) / reach;
    const isSameWay = position.x * now.position.x + position.z * now.position.z > 0;
    return isSameWay && (Math.sign(getSide(now)) !== Math.sign(getSide(soon)) || Math.abs(getSide(soon)) < 0.6);
  });
}
