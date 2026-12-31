import { RUN_SPEED } from '../body.ts';
import type { Aim, Situation } from '../bot.ts';
import {
  BRUSH_COUNT, BRUSH_RADIUS, DUCK_COUNT, DUCK_RADIUS, FOAM_COUNT, FOAM_RADIUS, FOAM_SPEED, HALF_WIDTH, HILL_END, HILL_START, JETS, JET_HALF_WIDTH, POOL_END, POOL_START, ROOF_BRUSHES, ROOF_RADIUS, SOAP_END, SOAP_START, SPONGE_COUNT, SPONGE_HALF,
  getBrushDistance, getBrushX, getDuckLane, getDuckRest, getDuckX, getFoam, getFoamRadius, getJetRest, getLaneDistance, getLaneSpeed, getRoofRest, getSpongeDistance, getSpongeX,
} from '../levels/wash.ts';
import { clamp } from '../math.ts';

export function steerInWash(situation: Situation): Aim {
  const { bot, body } = situation;
  const distance = -body.position.z;
  const lane = clamp(bot.laneX * 1.7, -HALF_WIDTH + 1.4, HALF_WIDTH - 1.4);
  if (distance < SOAP_START - 1) return { x: lane, z: -(distance + 4), mayStop: false };
  if (distance < SOAP_END) return slideDown(situation, distance, lane);
  const lastBrushes = getBrushDistance(BRUSH_COUNT - 1);
  if (distance < lastBrushes + 0.5) return slipThrough(situation, distance, lane);
  const roof = ROOF_BRUSHES.findIndex((brush) => distance < brush + 0.3);
  if (roof >= 0) return passBelow(situation, distance, roof, lane);
  if (distance < POOL_END) return hopOverDucks(situation, distance);
  const jet = JETS.find((other) => distance < other.distance + JET_HALF_WIDTH * 0.6);
  if (jet) return runPast(situation, distance, JETS.indexOf(jet), lane);
  if (distance > HILL_START - 4 && distance < HILL_END) return runUphill(situation, distance, lane);
  return { x: lane, z: -(distance + 6), mayStop: false };
}

/** Zigzags between the balls of foam, or jumps over one. */
function runUphill(situation: Situation, distance: number, lane: number): Aim {
  const { bot, body, courseTime } = situation;
  const { x } = body.position;
  const coming = Array.from({ length: FOAM_COUNT }, (_, ball) => ({ foam: getFoam(ball, courseTime), radius: getFoamRadius(ball) })).flatMap(({ foam, radius }) => (foam ? [{ ...foam, radius }] : [])).filter((foam) => foam.distance > distance - 0.3 && foam.distance < distance + 6 + bot.skill * 5);
  const danger = coming.filter((foam) => Math.abs(foam.x - x) < foam.radius + 0.9).sort((first, second) => first.distance - second.distance)[0];
  if (!danger || courseTime < bot.dreamsUntil) return { x: mixLane(x, lane), z: -(distance + 3), mayStop: false, jump: false };
  const side = Math.abs(danger.x) > HALF_WIDTH - 2.4 ? -Math.sign(danger.x) : Math.sign(x - danger.x) || 1;
  const seconds = (danger.distance - distance) / (FOAM_SPEED + 3);
  return { x: clamp(danger.x + side * (danger.radius + 1.6), -HALF_WIDTH + 0.9, HALF_WIDTH - 0.9), z: -(distance + 1.6), mayStop: false, jump: danger.radius === FOAM_RADIUS && seconds > 0.12 && seconds < 0.3 };
}

/** The place with the most room, not too far away. */
function findGap({ bot, body }: Situation, things: readonly number[], halfWidth: number, wished: number): number {
  let best = body.position.x;
  let bestCost = Infinity;
  for (let x = -HALF_WIDTH + 1.1; x <= HALF_WIDTH - 1; x += 0.8) {
    const room = Math.min(...things.map((thing) => Math.abs(thing - x))) - halfWidth;
    const cost = Math.max(0, 1.5 - room) * 5 + Math.abs(x - body.position.x) * 0.8 + Math.abs(x - wished) * 0.15 + bot.random() * (2.4 - bot.skill * 1.8);
    if (cost >= bestCost) continue;
    bestCost = cost;
    best = x;
  }
  return best;
}

/** Chooses once per row and sticks to it, a little later corrected by those who pay attention. */
function chooseGap(situation: Situation, row: number, things: readonly number[], halfWidth: number, wished: number): number {
  const { bot } = situation;
  if (bot.stage !== row || bot.random() < bot.skill * 0.12) {
    bot.stage = row;
    bot.target = findGap(situation, things, halfWidth, wished);
  }
  return bot.target;
}

function slideDown(situation: Situation, distance: number, lane: number): Aim {
  const { body, courseTime } = situation;
  const speed = Math.max(3, -body.velocity.z);
  const next = Array.from({ length: SPONGE_COUNT }, (_, sponge) => sponge).filter((sponge) => getSpongeDistance(sponge) > distance + 0.4 && getSpongeDistance(sponge) < distance + 7);
  const row = next.filter((sponge) => getSpongeDistance(sponge) === getSpongeDistance(next[0]!));
  if (row.length === 0) return { x: lane, z: -(distance + 5), mayStop: false, jump: false };
  const seconds = (getSpongeDistance(row[0]!) - distance) / speed;
  const x = chooseGap(situation, 10 + row[0]!, row.map((sponge) => getSpongeX(sponge, courseTime + seconds)), SPONGE_HALF.x, lane);
  // Whoever cannot get out of the way jumps over it.
  const isInFront = row.some((sponge) => Math.abs(getSpongeX(sponge, courseTime + seconds) - body.position.x) < SPONGE_HALF.x + 0.5);
  return { x, z: -(distance + 4), mayStop: false, jump: isInFront && seconds > 0.12 && seconds < 0.3 && courseTime > situation.bot.dreamsUntil };
}

function slipThrough(situation: Situation, distance: number, lane: number): Aim {
  const { bot, body, courseTime } = situation;
  const { position } = body;
  const ahead = Array.from({ length: BRUSH_COUNT }, (_, brush) => brush).filter((brush) => getBrushDistance(brush) > distance - 0.6);
  const front = getBrushDistance(ahead[0]!);
  const row = ahead.filter((brush) => getBrushDistance(brush) === front);
  const seconds = Math.max(0, front - distance) / (RUN_SPEED * 0.8);
  const places = row.map((brush) => getBrushX(brush, courseTime + seconds));
  const x = clamp(chooseGap(situation, 100 + row[0]!, places, BRUSH_RADIUS, lane), -HALF_WIDTH + 0.9, HALF_WIDTH - 0.9);
  const isFree = Math.min(...row.map((brush) => Math.abs(getBrushX(brush, courseTime + 0.25) - position.x))) > BRUSH_RADIUS + 0.55;
  const isClose = front - distance < BRUSH_RADIUS + 1.3 && front - distance > 0.2;
  // In front of a brush she waits until it has passed, if she looks up in time.
  if (isClose && !isFree && courseTime > bot.dreamsUntil) return { x, z: -(front - BRUSH_RADIUS - 1.2), mayStop: true, mayJumpOff: false, jump: false };
  return { x, z: -(distance + 3), mayStop: false, mayJumpOff: false, jump: false };
}

function passBelow({ bot, body, courseTime }: Situation, distance: number, roof: number, lane: number): Aim {
  const front = ROOF_BRUSHES[roof]! - ROOF_RADIUS - 0.75;
  const way = front - distance;
  const rest = getRoofRest(roof, courseTime);
  // Some are too greedy.
  const isEnough = rest > (way + ROOF_RADIUS * 2 + 0.9) / (RUN_SPEED * 0.8) - (1 - bot.skill) * 0.35;
  if (way < 1.2 && way > -1 && !isEnough && courseTime > bot.dreamsUntil) {
    return { x: body.position.x + Math.sin(courseTime * 2.3 + bot.laneX * 9) * 0.6, z: -front, mayStop: true, mayJumpOff: false, jump: bot.random() < 0.02 };
  }
  return { x: mixLane(body.position.x, lane), z: -(distance + 3), mayStop: false, jump: false };
}

const mixLane = (x: number, lane: number): number => x + clamp(lane - x, -1.5, 1.5);

/** From one back to the next. She jumps when a duck comes past in front of her. */
function hopOverDucks({ bot, body, courseTime }: Situation, distance: number): Aim {
  const { position } = body;
  const lane = [0, 1, 2].find((other) => getLaneDistance(other) > distance + 1.1) ?? 3;
  if (lane === 3) return { x: clamp(position.x, -6, 6), z: -(POOL_END + 2), mayStop: false };
  const lanes = Array.from({ length: DUCK_COUNT }, (_, duck) => duck).filter((duck) => getDuckLane(duck) === lane);
  const isInAir = !body.isGrounded;
  const flight = Math.max(0.1, (getLaneDistance(lane) - distance) / (RUN_SPEED * 0.85));
  const getLanding = (duck: number): number => getDuckX(duck, courseTime) + getLaneSpeed(lane) * flight;
  // Good ones see when a duck shakes, others jump onto it all the same.
  const reachable = lanes.filter((duck) => Math.abs(getLanding(duck)) < HALF_WIDTH + 2 && (getDuckRest(duck, courseTime + flight) > 0.25 + bot.skill * 0.5 || (bot.stage === 300 + duck && isInAir)));
  if (reachable.length === 0) return { x: position.x, z: position.z, mayStop: true, mayJumpOff: false };
  const target = reachable.reduce((best, duck) => (Math.abs(getLanding(duck) - position.x) < Math.abs(getLanding(best) - position.x) ? duck : best));
  const x = getLanding(target);
  const aside = Math.abs(x - position.x);
  if (isInAir) bot.stage = 300 + target;
  if (isInAir) return { x: getDuckX(target, courseTime) + getLaneSpeed(lane) * 0.15, z: -getLaneDistance(lane), mayStop: true, mayGlide: true };
  const isOnTime = aside < DUCK_RADIUS * (0.75 + (1 - bot.skill) * 0.5);
  if (isOnTime) return { x, z: -getLaneDistance(lane), mayStop: false };
  // On the edge, or on the front of the duck she stands on, she waits for the next one.
  const wait = lane === 0 ? POOL_START - 0.75 : getLaneDistance(lane - 1) + 0.7;
  const own = lane > 0 ? Array.from({ length: DUCK_COUNT }, (_, duck) => duck).find((duck) => getDuckLane(duck) === lane - 1 && Math.abs(getDuckX(duck, courseTime) - position.x) < DUCK_RADIUS) : undefined;
  // Rather a long jump than going down with her own duck
  if (own !== undefined && getDuckRest(own, courseTime) < 0.3 && courseTime > bot.dreamsUntil) return { x, z: -getLaneDistance(lane), mayStop: false, jump: true };
  const here = lane === 0 ? clamp(position.x + clamp(x - position.x, -1.2, 1.2), -HALF_WIDTH + 1, HALF_WIDTH - 1) : position.x + getLaneSpeed(lane - 1) * 0.1;
  return { x: here, z: -wait, mayStop: true, mayJumpOff: false, jump: false };
}

function runPast({ bot, body, courseTime }: Situation, distance: number, index: number, lane: number): Aim {
  const jet = JETS[index]!;
  const front = jet.distance - JET_HALF_WIDTH - 0.55;
  const way = front - distance;
  const isEnough = getJetRest(jet, courseTime) > (way + JET_HALF_WIDTH * 2 + 0.6) / (RUN_SPEED * 0.8) - (1 - bot.skill) * 0.45;
  const middle = clamp(lane, -4, 4);
  if (way < 0.9 && way > -0.6 && !isEnough && courseTime > bot.dreamsUntil) {
    return { x: middle + Math.sin(courseTime * 2.3 + bot.laneX * 9) * 0.6, z: -front, mayStop: true, mayJumpOff: false, jump: bot.random() < 0.02 };
  }
  return { x: middle, z: -(distance + 3), mayStop: false, mayJumpOff: false, jump: false };
}
