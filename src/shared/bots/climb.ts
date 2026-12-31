import { RUN_SPEED } from '../body.ts';
import type { Aim, Situation } from '../bot.ts';
import {
  CABINET_START, CABINET_STEPS, DRAWER_COLUMNS, DRAWER_REACH, FANS, FAN_LEDGES, FAN_RADIUS, FAN_START, GLOVES, GLOVE_REACH, HALF_WIDTH, LIFT_COLUMNS, LIFT_DISTANCE, LIFT_END, LIFT_HALF, LIFT_START, MARBLE_COUNT,
  RECORDS, RECORD_RADIUS, STAIRS_END, STEP_HEIGHT, getClimbHeight, getDrawerRest, getDrawerX, getFanRest, getFanStrength, getFanX, getGloveShare, getLiftRest,
  getLiftShare, getLiftX, getMarble, getStair, getStairFront, getStepFront,
} from '../levels/climb.ts';
import type { Glove } from '../levels/climb.ts';
import { clamp } from '../math.ts';

/** So close to the front of a step she jumps. */
const JUMP_DISTANCE = 0.75;

/** Nobody just stands there while she waits: a few steps to the side and back, and a hop now and then. */
function fidget({ bot, courseTime }: Situation, x: number, distance: number): Aim {
  const step = Math.sin(courseTime * 2.1 + bot.laneX * 9) * 0.65;
  return { x: x + step, z: -distance, mayStop: true, mayJumpOff: false, jump: bot.random() < 0.02 + bot.cheek * 0.03 };
}

export function steerInClimb(situation: Situation): Aim {
  const { bot, body } = situation;
  const distance = -body.position.z;
  const lane = clamp(bot.laneX * 1.7, -HALF_WIDTH + 1.2, HALF_WIDTH - 1.2);
  if (distance < CABINET_START - 5) return { x: lane, z: -(distance + 4), mayStop: false };
  if (distance < getStepFront(CABINET_STEPS - 1) + 0.6) return climbCabinet(situation, distance);
  const lastRecords = RECORDS.at(-1)!.distance;
  if (distance < lastRecords + 1.4) return hopOverRecords(situation, distance);
  if (distance < LIFT_START - 3) return { x: lane, z: -(distance + 4), mayStop: false };
  if (distance < LIFT_END + 0.4) return takeLift(situation, distance);
  if (distance < FAN_LEDGES[1]!.from + 0.8) return flyOverFans(situation, distance);
  if (distance < STAIRS_END) return climbStairs(situation, distance, lane);
  return { x: lane, z: -(distance + 6), mayStop: false };
}

/** First onto an open drawer, and from there up to the next step. */
function climbCabinet(situation: Situation, distance: number): Aim {
  const { bot, body, courseTime } = situation;
  const { position } = body;
  const marble = findMarble(situation, distance);
  if (marble) return { x: position.x + (Math.sign(position.x - marble.x) || Math.sign(bot.laneX) || 1) * 2, z: position.z, mayStop: false, mayJumpOff: false, jump: false };
  // The step in front of her. Whoever stands on a drawer is already half of the way up.
  const step = clamp(Math.ceil((distance - CABINET_START - 0.35) / 4.8), 0, CABINET_STEPS - 1);
  const front = getStepFront(step);
  const height = position.y - step * STEP_HEIGHT;
  if (height > 0.75) return { x: position.x, z: -(front + 2), mayStop: false, jump: body.isGrounded };
  const isTargetGood = bot.stage === step && getDrawerRest(step, bot.target, courseTime) > 0.35;
  if (!isTargetGood && (bot.stage !== step || bot.random() < 0.25)) {
    bot.stage = step;
    bot.target = chooseDrawer(position.x, step, courseTime, bot.random);
  }
  const x = getDrawerX(bot.target) + bot.laneX * 0.16;
  const isBelow = Math.abs(position.x - x) < 0.8;
  const isOpen = getDrawerRest(step, bot.target, courseTime) > 0.55;
  const edge = front - DRAWER_REACH;
  // In front of the wall she waits where the drawer does not reach her.
  if (!isBelow || !isOpen) return fidget(situation, x, Math.max(edge - JUMP_DISTANCE, step > 0 ? getStepFront(step - 1) + 0.9 : 0));
  return { x, z: -(edge + 1), mayStop: false, jump: distance > edge - JUMP_DISTANCE - 0.5 };
}

/** The marble that is about to land on her, unless she does not look up. */
function findMarble({ bot, body, courseTime }: Situation, distance: number): { x: number } | null {
  if (courseTime < bot.dreamsUntil || !body.isGrounded) return null;
  for (let marble = 0; marble < MARBLE_COUNT; marble++) {
    for (const ahead of [0.2, 0.2 + bot.skill * 0.4]) {
      const place = getMarble(marble, courseTime + ahead);
      if (place && Math.abs(place.x - body.position.x) < 1.15 && Math.abs(place.distance - distance) < 1.2 && Math.abs(place.y - body.position.y - 0.8) < 1.6) return place;
    }
  }
  return null;
}

function chooseDrawer(x: number, step: number, courseTime: number, random: () => number): number {
  let best = 0;
  let bestCost = Infinity;
  for (let column = 0; column < DRAWER_COLUMNS; column++) {
    const way = Math.abs(getDrawerX(column) - x);
    let wait = 0;
    while (wait < 5 && getDrawerRest(step, column, courseTime + way / RUN_SPEED + wait) < 0.7) wait += 0.3;
    const cost = way / RUN_SPEED + wait * 0.7 + random() * 1.4;
    if (cost >= bestCost) continue;
    bestCost = cost;
    best = column;
  }
  return best;
}

function hopOverRecords({ bot, body }: Situation, distance: number): Aim {
  const { position } = body;
  const ahead = RECORDS.filter((record) => record.distance > distance + 0.8);
  const next = ahead.filter((record) => record.row === ahead[0]?.row);
  if (next.length === 0) return { x: clamp(position.x, -5.5, 5.5), z: -(distance + 5), mayStop: false };
  const record = next.reduce((best, other) => (Math.abs(other.x - position.x - bot.laneX * 0.3) < Math.abs(best.x - position.x - bot.laneX * 0.3) ? other : best));
  // Straight at the middle, so that the gap is as short as it can be.
  const isBeside = body.isGrounded && Math.abs(record.x - position.x) > RECORD_RADIUS * 0.75;
  return { x: record.x, z: -(isBeside ? Math.min(record.distance, distance + 1.6) : record.distance), mayStop: false };
}

function takeLift(situation: Situation, distance: number): Aim {
  const { bot, body, courseTime } = situation;
  const { position } = body;
  if (distance > LIFT_START + 0.2) {
    const column = clamp(Math.round(position.x / 3.1 + (LIFT_COLUMNS - 1) / 2), 0, LIFT_COLUMNS - 1);
    const isUp = getLiftShare(column, courseTime) > 0.93 || position.y > getClimbHeight(LIFT_END) - 0.7;
    return isUp ? { x: position.x, z: -(LIFT_END + 3), mayStop: false } : { x: getLiftX(column) + bot.laneX * 0.2, z: -(LIFT_DISTANCE + 0.5 + bot.skill * 0.6), mayStop: true, mayJumpOff: false, jump: false };
  }
  if (bot.stage !== 100 || bot.random() < 0.02) {
    bot.stage = 100;
    bot.target = clamp(Math.round(position.x / 3.1 + 2 + (bot.random() - 0.5) * 2.2), 0, LIFT_COLUMNS - 1);
  }
  // Some are too greedy and jump although it is already leaving.
  const isThere = getLiftRest(bot.target, courseTime) > 0.55 - (1 - bot.skill) * 0.4 && getLiftShare(bot.target, courseTime) < 0.05;
  const x = getLiftX(bot.target) + bot.laneX * 0.2;
  const isInFront = Math.abs(position.x - x) < LIFT_HALF.x;
  return isThere && isInFront ? { x, z: -LIFT_DISTANCE, mayStop: false } : fidget(situation, x, LIFT_START - 0.95 - (1 - bot.skill) * 1.6);
}

/** Into the air of a fan, up with it, and then forward onto the ledge. */
function flyOverFans(situation: Situation, distance: number): Aim {
  const { bot, body, courseTime } = situation;
  const { position } = body;
  const row = distance < FAN_LEDGES[0]!.from + 0.5 ? 0 : 1;
  const ledge = FAN_LEDGES[row]!;
  const edge = row === 0 ? FAN_START : FAN_LEDGES[0]!.to;
  const fans = FANS.filter((fan) => fan.distance > edge && fan.distance < ledge.from);
  if (bot.stage !== 200 + row) {
    bot.stage = 200 + row;
    const wished = position.x + (bot.random() - 0.5) * 6;
    bot.target = fans.indexOf(fans.reduce((best, fan) => (Math.abs(fan.x - wished) < Math.abs(best.x - wished) ? fan : best)));
  }
  const fan = fans[bot.target] ?? fans[0]!;
  const fanX = getFanX(fan, courseTime + (body.isGrounded ? 0.5 : 0.15));
  if (distance > edge - 0.2 && !body.isGrounded) {
    const isHighEnough = position.y > ledge.top + 0.25;
    return isHighEnough ? { x: position.x, z: -(ledge.from + 3), mayStop: false, mayGlide: true } : { x: fanX, z: -fan.distance, mayStop: true, mayGlide: true };
  }
  const isBlowing = getFanStrength(fan, courseTime + 0.4) > 0.6 && getFanRest(fan, courseTime) > 1.5 - (1 - bot.skill) * 1.1;
  const isInFront = Math.abs(position.x - fanX) < FAN_RADIUS * 0.7;
  if (isBlowing && isInFront) return { x: fanX, z: -fan.distance, mayStop: false };
  return fidget(situation, fanX + bot.laneX * 0.2, isInFront ? edge - 1 : Math.min(distance + 1.5, edge - 1));
}

/** Close to the edge of every stair there is room where no glove reaches. From there she goes on once nothing comes. */
function climbStairs(situation: Situation, distance: number, lane: number): Aim {
  const { bot, body, courseTime } = situation;
  const step = getStair(distance);
  const [start, front] = [getStairFront(step), getStairFront(step + 1)];
  const isAtFront = distance > front - JUMP_DISTANCE - 0.45;
  const isStillSafe = step >= 0 && distance < start + 0.95;
  // Some are too greedy.
  const crossing = (front - distance) / (RUN_SPEED * 0.85) + 0.1 - (1 - bot.skill) * 0.4;
  const isInDanger = isStillSafe && courseTime > bot.dreamsUntil && GLOVES.some((glove) => glove.step === step && isGloveComing(glove, body.position.x, courseTime, crossing));
  if (isInDanger) return fidget(situation, clamp(body.position.x, -HALF_WIDTH + 1.5, HALF_WIDTH - 1.5), start + 0.45);
  return { x: lane, z: -(front + 1.5), mayStop: false, jump: isAtFront };
}

/** Whether a glove reaches this place within so many seconds. */
function isGloveComing(glove: Glove, x: number, courseTime: number, seconds: number): boolean {
  for (let ahead = 0; ahead < seconds; ahead += 0.1) {
    const share = getGloveShare(glove, courseTime + ahead);
    if (share > 0.05 && glove.side * x > HALF_WIDTH + 0.2 - GLOVE_REACH * share) return true;
  }
  return false;
}
