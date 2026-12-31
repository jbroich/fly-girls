import { RUN_SPEED } from '../body.ts';
import type { Aim, Situation } from '../bot.ts';
import { ISLES, PAD_REACH, RINGS, WELL_RADIUS, WELL_TOP, findIsle, getIsleAngle, getWellStrength, isRingThere } from '../levels/rings.ts';
import type { Ring } from '../levels/rings.ts';
import { mix } from '../math.ts';

/** After so long she looks for another ring. */
const PATIENCE = 5;

export function steerToRings(situation: Situation): Aim {
  const { bot, body, state, courseTime, score } = situation;
  const { position } = body;
  const isle = findIsle(position);
  if (score > bot.tried) {
    // A new ring is worth a little round of joy, a longer one if she is not that ambitious.
    bot.tried = score;
    bot.dreamsUntil = courseTime + 1 + bot.random() * (10 - bot.skill * 8);
  }
  if (body.isGrounded && isle >= 0 && courseTime < bot.dreamsUntil) return runAround(situation, isle);
  const isGone = bot.target < 0 || !isRingThere(bot.target, courseTime + 0.3, state);
  if (body.isGrounded && isle >= 0 && (isGone || courseTime > bot.mood.until || !canReach(RINGS[bot.target]!, isle))) {
    bot.target = chooseRing(situation, isle);
    bot.stage = isle;
    bot.mood.until = courseTime + PATIENCE;
  }
  const ring = RINGS[bot.target];
  if (!ring) return { x: 0, z: 0, mayStop: false };
  return body.isGrounded ? runUp(situation, ring) : fly(situation, ring);
}

/** Around the middle of the isle, but not over its spring. */
function runAround({ bot, body }: Situation, isle: number): Aim {
  const { x, z, radius } = ISLES[isle]!;
  const angle = Math.atan2(body.position.z - z, body.position.x - x) + (Math.sign(bot.laneX) || 1) * 0.9;
  const away = isle === 0 ? radius * 0.7 : radius * 0.3;
  const [middleX, middleZ] = isle === 0 ? [0, 0] : [x * 0.9, z * 0.9];
  return { x: middleX + Math.cos(angle) * away, z: middleZ + Math.sin(angle) * away, mayStop: false, mayJumpOff: false, jump: false };
}

function canReach(ring: Ring, isle: number): boolean {
  return ring.from === isle || ring.to === isle;
}

/** On the ground: to the edge in front of the ring, onto the spring or into the rising air. */
function runUp({ bot, body, courseTime }: Situation, ring: Ring): Aim {
  const { position } = body;
  const isle = findIsle(position);
  if (ring.kind === 'well' || ring.kind === 'high') {
    if (getWellStrength(courseTime + 0.3) > 0.5) return { x: 0, z: 0, mayStop: false };
    // Around it until the air rises again
    const angle = Math.atan2(position.z, position.x) + Math.sign(bot.laneX) * 0.7;
    return { x: Math.cos(angle) * (WELL_RADIUS + 1.2), z: Math.sin(angle) * (WELL_RADIUS + 1.2), mayStop: false };
  }
  if (ring.kind === 'spring') {
    const angle = getIsleAngle(ring.from - 1);
    return { x: Math.cos(angle) * PAD_REACH, z: -Math.sin(angle) * PAD_REACH, mayStop: false, mayJumpOff: false };
  }
  if (ring.kind === 'hop') {
    const away = Math.hypot(position.x - ring.x, position.z - ring.z);
    // Not everybody waits until she is right below it.
    return { x: ring.x, z: ring.z, mayStop: true, mayJumpOff: false, jump: away < 1 + (1 - bot.skill) * 0.9 };
  }
  // First in line with both isles, then off.
  const target = ISLES[ring.from === isle ? ring.to : ring.from]!;
  const here = ISLES[Math.max(0, isle)]!;
  const [wayX, wayZ] = [target.x - here.x, target.z - here.z];
  const length = Math.hypot(wayX, wayZ);
  const beside = ((position.x - here.x) * wayZ - (position.z - here.z) * wayX) / length;
  const along = ((position.x - here.x) * wayX + (position.z - here.z) * wayZ) / length;
  const goal = Math.abs(beside) > 0.9 ? Math.min(along + 0.8, here.radius - 1.4) : along + 3;
  // The rising air is not on the way.
  const detour = isle === 0 && along < WELL_RADIUS && Math.abs(beside) < WELL_RADIUS + 0.6 ? Math.sign(bot.laneX) * (WELL_RADIUS + 0.9) : 0;
  return { x: here.x + (wayX / length) * goal + (wayZ / length) * detour, z: here.z + (wayZ / length) * goal - (wayX / length) * detour, mayStop: false };
}

/** In the air: through the ring, and then to where she can land. */
function fly({ bot, body, state, courseTime }: Situation, ring: Ring): Aim {
  const { position, velocity } = body;
  const isThere = isRingThere(bot.target, courseTime, state);
  const isInWell = Math.hypot(position.x, position.z) < WELL_RADIUS + 0.3 && position.y > 0.4;
  if (ring.kind === 'high' && isThere) {
    // Up to the top of the air, and from there over to the ring.
    if (isInWell && position.y < WELL_TOP - 0.9) return { x: 0, z: 0, mayStop: true };
    if (position.y > ring.y - 2.6) return { x: ring.x * 1.1, z: ring.z * 1.1, mayStop: false, mayGlide: true };
  }
  if (ring.kind === 'hop') return { x: ring.x, z: ring.z, mayStop: true };
  if (ring.kind === 'well' && isThere) return { x: 0, z: 0, mayStop: true };
  if (ring.kind === 'spring' && isThere && velocity.y > -2) return { x: ring.x, z: ring.z, mayStop: true };
  if (ring.kind === 'gap' || ring.kind === 'side') {
    const target = ISLES[bot.stage === ring.from ? ring.to : ring.from]!;
    // To the near side of the other isle
    const away = Math.hypot(target.x - position.x, target.z - position.z);
    const short = Math.max(0, away - target.radius * 0.75) / Math.max(0.1, away);
    return away < target.radius * 0.8 ? { ...findLandingPlace(position, 0), mayStop: true } : { x: mix(position.x, target.x, short), z: mix(position.z, target.z, short), mayStop: false, mayGlide: true };
  }
  return { ...findLandingPlace(position, isInWell ? bot.laneX : 0), mayStop: true, mayGlide: true };
}

/** The closest isle, but not its spring and not the rising air. */
function findLandingPlace({ x, z }: { x: number; z: number }, push: number): { x: number; z: number } {
  const isle = ISLES.reduce((best, other) => (Math.hypot(other.x - x, other.z - z) - other.radius < Math.hypot(best.x - x, best.z - z) - best.radius ? other : best));
  if (isle !== ISLES[0]) return { x: isle.x * 0.93, z: isle.z * 0.93 };
  const angle = Math.hypot(x, z) < 0.3 ? push : Math.atan2(z, x);
  return { x: Math.cos(angle) * 4.4, z: Math.sin(angle) * 4.4 };
}

/** Rather a close one that nobody else runs to. Now and then she picks one at random. */
function chooseRing({ bot, body, state, courseTime, everybody, pilotId }: Situation, isle: number): number {
  const { position } = body;
  let best = -1;
  let bestCost = Infinity;
  RINGS.forEach((ring, index) => {
    if (!canReach(ring, isle)) return;
    const way = Math.hypot(ring.x - position.x, ring.z - position.z);
    const wait = isRingThere(index, courseTime + way / RUN_SPEED + 0.3, state) ? 0 : 5;
    const rivals = everybody.filter(({ id, position: other }) => id !== pilotId && Math.hypot(other.x - ring.x, other.z - ring.z) < way * 0.8).length;
    const cost = way * 0.5 + wait + Math.min(4, rivals * 0.5) - ring.worth * (0.5 + bot.skill) + bot.random() * (7 - bot.skill * 4);
    if (cost >= bestCost) return;
    bestCost = cost;
    best = index;
  });
  return best;
}
