import { RUN_SPEED, canShove } from '../body.ts';
import type { Neighbor } from '../body.ts';
import { hasSomebodyInFront } from '../bot.ts';
import type { Aim, Situation } from '../bot.ts';
import { BALCONY_TOP, CORNERS, getCornerAngle, getSquare } from '../levels/scarf.ts';
import { clamp, hashNumber } from '../math.ts';

/** Whoever wears a scarf looks out for hunters this close to her. */
const FEAR_REACH = 7;
const DIRECTIONS = 12;

export function steerForScarf(situation: Situation): Aim {
  return situation.score > 0 ? flee(situation) : hunt(situation);
}

/** Goes after somebody with a scarf. Everybody prefers somebody else, so that they do not all run behind the same one. */
function hunt(situation: Situation): Aim {
  const { bot, body, courseTime, everybody, neighbors, pilotId, state } = situation;
  const { position } = body;
  const wanted = everybody.filter(({ id, score, action }) => score > 0 && id !== pilotId && action !== 'respawn');
  const isLost = !wanted.some(({ id }) => id === bot.target);
  if (isLost || courseTime > bot.mood.until) {
    bot.mood.until = courseTime + 1.5 + bot.random() * 2;
    const getCost = (other: Neighbor): number => (
      Math.hypot(other.position.x - position.x, other.position.z - position.z) + Math.abs(other.position.y - position.y) * 2 + hashNumber(pilotId * 131 + other.id) * 5
    );
    bot.target = wanted.length === 0 ? -1 : wanted.reduce((best, other) => (getCost(other) < getCost(best) ? other : best)).id;
  }
  const prey = wanted.find(({ id }) => id === bot.target);
  if (!prey) return { ...pickRoom(situation), mayStop: false, mayJumpOff: false };
  const away = Math.hypot(prey.position.x - position.x, prey.position.z - position.z);
  // Where the other one is going to be. The better she is, the better she knows.
  const ahead = clamp(away / (RUN_SPEED * 1.6), 0, 0.9) * bot.skill;
  const aim = keepInside({ x: prey.position.x + prey.velocity.x * ahead, z: prey.position.z + prey.velocity.z * ahead }, state.groupSize);
  // Up to a balcony there is only the spring.
  if (prey.position.y > BALCONY_TOP - 0.6 && position.y < 1.4 && body.isGrounded) return { ...getNearestSpring(prey.position, state.groupSize), mayStop: false, mayJumpOff: false };
  const isInReach = away < 1.6 && Math.abs(prey.position.y - position.y) < 1;
  const isLevelHigher = prey.position.y - position.y > 0.7 && away < 2.4;
  return {
    ...aim, mayStop: false, mayJumpOff: position.y > 0.6,
    jump: isLevelHigher || (!isInReach && bot.random() < 0.008),
    shove: isInReach && hasSomebodyInFront(body, neighbors) && canShove(body, courseTime) && bot.random() < 0.12 + bot.skill * 0.3,
  };
}

/** Runs to where the fewest hunters are, but neither over the edge nor into a corner. */
function flee(situation: Situation): Aim {
  const { bot, body, courseTime, everybody, pilotId, state } = situation;
  const { position } = body;
  const hunters = everybody.filter(({ id, score, action, position: other }) => (
    score === 0 && id !== pilotId && action !== 'respawn' && Math.hypot(other.x - position.x, other.z - position.z) < FEAR_REACH && Math.abs(other.y - position.y) < 2.2
  ));
  // The less skill, the later she notices them.
  const isAfraid = hunters.length > 0 && courseTime > bot.dreamsUntil && bot.skill > hashNumber(pilotId + Math.floor(courseTime)) * 0.9;
  if (!isAfraid) return { ...pickRoom(situation), mayStop: false, mayJumpOff: position.y > 0.6, jump: bot.random() < 0.006, shove: false };
  const { radius } = getSquare(state.groupSize);
  let best = { x: 0, z: 0 };
  let bestCost = Infinity;
  for (let direction = 0; direction < DIRECTIONS; direction++) {
    const angle = (direction / DIRECTIONS) * Math.PI * 2;
    const point = { x: position.x + Math.cos(angle) * 4, z: position.z + Math.sin(angle) * 4 };
    const fromMiddle = Math.hypot(point.x, point.z);
    let cost = fromMiddle > radius - 1.4 ? 5 + fromMiddle - radius : 0;
    for (const { position: other } of hunters) cost += 3 / (0.5 + Math.hypot(other.x - point.x, other.z - point.z)) + 1.2 / (0.5 + Math.hypot(other.x - (position.x + point.x) / 2, other.z - (position.z + point.z) / 2));
    // Rather on than back and forth
    cost -= (body.velocity.x * Math.cos(angle) + body.velocity.z * Math.sin(angle)) * 0.05;
    if (cost >= bestCost) continue;
    bestCost = cost;
    best = point;
  }
  return { ...keepInside(best, state.groupSize), mayStop: false, mayJumpOff: position.y > 0.6, jump: bot.random() < 0.02, shove: false };
}

function keepInside({ x, z }: { x: number; z: number }, groupSize: number): { x: number; z: number } {
  const most = getSquare(groupSize).radius - 1;
  const shrink = Math.min(1, most / Math.max(0.01, Math.hypot(x, z)));
  return { x: x * shrink, z: z * shrink };
}

function getNearestSpring({ x, z }: { x: number; z: number }, groupSize: number): { x: number; z: number } {
  const { springs } = getSquare(groupSize);
  const places = Array.from({ length: CORNERS }, (_, corner) => ({ x: Math.cos(getCornerAngle(corner)) * springs, z: -Math.sin(getCornerAngle(corner)) * springs }));
  return places.reduce((best, spring) => (Math.hypot(spring.x - x, spring.z - z) < Math.hypot(best.x - x, best.z - z) ? spring : best));
}

/** Somewhere on the square. Now and then a spring, because from a balcony one sees everything. */
function pickRoom({ bot, body, courseTime, state }: Situation): { x: number; z: number } {
  const { mood } = bot;
  const isThere = Math.hypot(mood.x - body.position.x, mood.z - body.position.z) < 1;
  if (courseTime > mood.until || isThere || mood.kind !== 'roam') {
    const { radius } = getSquare(state.groupSize);
    const angle = bot.random() * Math.PI * 2;
    const away = (radius - 1.5) * Math.sqrt(0.1 + 0.9 * bot.random());
    const place = bot.random() < 0.18 ? getNearestSpring({ x: Math.cos(angle), z: Math.sin(angle) }, state.groupSize) : { x: Math.cos(angle) * away, z: Math.sin(angle) * away };
    Object.assign(mood, { kind: 'roam', ...place, until: courseTime + 1.5 + bot.random() * 2 });
  }
  return { x: mood.x, z: mood.z };
}
