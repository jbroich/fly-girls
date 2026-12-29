import { BODY_RADIUS, RUN_SPEED } from './body.ts';
import type { Body, Controls, Neighbor } from './body.ts';
import {
  BEAMS, BRIDGE_LENGTH, BRIDGE_START, CUSHIONS, FINISH_DISTANCE, MAILBAGS, MAILBAG_ROPE, PLATES, RAMP_END, RAMP_START,
  findSolidsNear, getBridgeProgress, getMailbagAngle, getWind, hasFloor, isCushionReady,
} from './course.ts';
import type { CourseState } from './course.ts';
import { clamp, toLocal } from './math.ts';

/* A pilot without a person. She sees the same obstacles as everybody, but reacts late or not at all now and then. */

export interface Bot {
  /** From 0 to 1. */
  skill: number;
  laneX: number;
  targetCushion: number;
  jumpSeconds: number;
  /** Until then she overlooks obstacles. */
  dreamsUntil: number;
  nextThought: number;
  random: () => number;
}

export function createBot(random: () => number): Bot {
  return {
    skill: 0.35 + random() * 0.65,
    laneX: (random() - 0.5) * 6,
    targetCushion: -1,
    jumpSeconds: 0,
    dreamsUntil: 0,
    nextThought: 0,
    random,
  };
}

/** She only shoves `rivals`, in a squadron there are none. */
export function steerBot(bot: Bot, body: Body, place: number, courseTime: number, state: CourseState, rivals: readonly Neighbor[] = []): Controls {
  const distance = -body.position.z;
  const step = 1 / 60;
  bot.jumpSeconds = Math.max(0, bot.jumpSeconds - step);
  // Lets go of the button after landing, otherwise the next press would not be one.
  if (body.isGrounded) bot.jumpSeconds = 0;
  if (courseTime > bot.nextThought) {
    bot.nextThought = courseTime + 0.8 + bot.random() * 1.4;
    if (bot.random() > 0.72 + bot.skill * 0.26) bot.dreamsUntil = courseTime + 0.7;
    bot.laneX = clamp(bot.laneX + (bot.random() - 0.5) * 2.4, -3.4, 3.4);
  }

  let targetX = bot.laneX;
  let targetDistance = distance + 4;
  let mayStop = false;

  if (distance > 53.2 && distance < 75) {
    chooseCushion(bot, body, courseTime, state);
    const cushion = CUSHIONS[bot.targetCushion];
    if (cushion) {
      targetX = cushion.x;
      targetDistance = cushion.distance;
      mayStop = true;
      const isOnSolidFloor = body.isGrounded && distance < 55;
      if (isOnSolidFloor && !isCushionReady(state, bot.targetCushion, courseTime + 0.5)) targetDistance = Math.min(distance, 54.2);
    } else {
      targetX = clamp(body.position.x, -4, 4);
      targetDistance = 78;
    }
  } else if (distance >= 75 && distance < BRIDGE_START + 0.4) {
    const plate = PLATES[place % PLATES.length]!;
    if (getBridgeProgress(state.bridge, courseTime) < 1) {
      targetX = plate.x;
      targetDistance = plate.distance;
      mayStop = true;
    } else {
      targetX = 0;
      targetDistance = Math.abs(body.position.x) > 1.6 ? Math.min(distance + 1, BRIDGE_START - 1.2) : distance + 4;
    }
  } else if (distance >= BRIDGE_START && distance < BRIDGE_START + BRIDGE_LENGTH + 0.3) {
    targetX = 0;
    if (courseTime > bot.dreamsUntil && hasToWaitForMailbag(distance, courseTime)) {
      targetDistance = distance;
      mayStop = true;
    }
  } else if (distance >= BRIDGE_START + BRIDGE_LENGTH && distance < 113.6) {
    const beam = BEAMS[place % BEAMS.length]!;
    // Around the windbreaks and back to the middle of the beam, leaning against the wind.
    targetX = beam - getWind(body.position, courseTime) * 0.4;
    if (distance < 96.5 && Math.abs(body.position.x - beam) > 0.5) targetDistance = Math.min(distance + 1.5, 95.8);
  } else if (distance > RAMP_START && distance < RAMP_END) {
    targetX = chooseRampLane(bot, body, courseTime, state);
  } else if (distance > FINISH_DISTANCE) {
    targetDistance = FINISH_DISTANCE + 3 + (place % 3) * 1.6;
    targetX = ((place % 5) - 2) * 1.8;
    mayStop = true;
  }

  const awayX = targetX - body.position.x;
  const awayDistance = targetDistance - distance;
  const away = Math.hypot(awayX, awayDistance);
  const pace = 0.8 + bot.skill * 0.2;
  // Fast enough to get there, slow enough to still stop there.
  const braking = body.isGrounded ? 24 : 9;
  const effort = Math.min(pace, mayStop ? Math.sqrt(2 * braking * Math.max(0, away - 0.1)) / RUN_SPEED : 1);
  const moveX = away > 0.12 ? (awayX / away) * effort : 0;
  const moveZ = away > 0.12 ? (-awayDistance / away) * effort : 0;

  const isMoving = Math.hypot(moveX, moveZ) > 0.5;
  if (body.isGrounded && bot.jumpSeconds === 0) {
    const ahead = {
      x: body.position.x + moveX * RUN_SPEED * 0.14,
      y: body.position.y + (distance > RAMP_START ? 0.3 : 0),
      z: body.position.z + moveZ * RUN_SPEED * 0.14,
    };
    const isAtEdge = isMoving && !hasFloor(ahead, courseTime + 0.05, state);
    if (isAtEdge) bot.jumpSeconds = 1.3;
    else if (courseTime > bot.dreamsUntil && isObstacleComing(body, moveX, moveZ, courseTime, state)) bot.jumpSeconds = 0.35;
  }
  return { moveX, moveZ, jump: bot.jumpSeconds > 0, dive: false, shove: isTemptedToShove(bot, body, rivals) };
}

function isTemptedToShove(bot: Bot, body: Body, rivals: readonly Neighbor[]): boolean {
  const isSomebodyThere = rivals.some((rival) => {
    const ahead = { x: rival.position.x - body.position.x, z: rival.position.z - body.position.z };
    const way = -Math.sin(body.facing) * ahead.x - Math.cos(body.facing) * ahead.z;
    return way > 0.5 && Math.hypot(ahead.x, ahead.z) < 1.5 && Math.abs(rival.position.y - body.position.y) < 0.8;
  });
  // About every second chance is taken within a second.
  return isSomebodyThere && bot.random() < 0.012;
}

function chooseCushion(bot: Bot, body: Body, courseTime: number, state: CourseState): void {
  const distance = -body.position.z;
  const current = CUSHIONS[bot.targetCushion];
  // In the air she sticks to her target until she is really past it, otherwise she would fly over it.
  const passedAt = body.isGrounded ? -1.2 : 1.2;
  const hasPassed = !current || distance > current.distance + passedAt || current.distance > distance + 6;
  if (!hasPassed && isCushionReady(state, bot.targetCushion, courseTime + 0.4)) return;
  if (!hasPassed && !body.isGrounded) return;
  let bestIndex = -1;
  let bestCost = Infinity;
  CUSHIONS.forEach((cushion, cushionIndex) => {
    const way = cushion.distance - distance;
    if (way < 1.2 || way > 5.9) return;
    const isReady = isCushionReady(state, cushionIndex, courseTime);
    const cost = Math.hypot(cushion.x - body.position.x, way) + (isReady ? 0 : 20) + bot.random() * 2;
    if (cost < bestCost) {
      bestCost = cost;
      bestIndex = cushionIndex;
    }
  });
  bot.targetCushion = bestIndex;
}

function chooseRampLane(bot: Bot, body: Body, courseTime: number, state: CourseState): number {
  const distance = -body.position.z;
  let bestX = bot.laneX;
  let bestCost = Infinity;
  for (const x of [-3.75, -1.25, 1.25, 3.75]) {
    let nearest = 30;
    for (const solid of findSolidsNear(distance + 6)) {
      if (solid.look !== 'tyre') continue;
      const pose = solid.getPose(courseTime, state);
      if (!pose || Math.abs(pose.position.x - x) > 1) continue;
      const way = -pose.position.z - distance;
      if (way > -1 && way < nearest) nearest = way;
    }
    const cost = Math.abs(x - body.position.x) * 1.6 + (30 - nearest) * (0.3 + bot.skill * 0.4);
    if (cost < bestCost) {
      bestCost = cost;
      bestX = x;
    }
  }
  return bestX;
}

/** Whether a bag would be over the middle of the bridge while she passes. */
function hasToWaitForMailbag(distance: number, courseTime: number): boolean {
  for (const mailbag of MAILBAGS) {
    const way = mailbag.distance - distance;
    if (way < 1.4 || way > 2.6) continue;
    for (let share = 0; share <= 1; share += 0.25) {
      const passesAt = courseTime + (way - 1.3 + share * 2.6) / RUN_SPEED;
      if (Math.abs(Math.sin(getMailbagAngle(mailbag, passesAt)) * MAILBAG_ROPE) < 1.6) return true;
    }
  }
  return false;
}

/** Looks a moment ahead: would something that throws or blocks touch her then? */
function isObstacleComing(body: Body, moveX: number, moveZ: number, courseTime: number, state: CourseState): boolean {
  for (const ahead of [0.2, 0.3]) {
    const point = {
      x: body.position.x + moveX * RUN_SPEED * ahead,
      y: body.position.y + 0.55,
      z: body.position.z + moveZ * RUN_SPEED * ahead,
    };
    for (const solid of findSolidsNear(-point.z)) {
      if ((solid.knock === 0 && solid.look !== 'suitcase') || solid.look === 'mailbag') continue;
      const pose = solid.getPose(courseTime + ahead, state);
      if (!pose) continue;
      const local = toLocal(point, pose);
      const { shape } = solid;
      const margin = BODY_RADIUS + 0.25;
      const isClose = shape.kind === 'box'
        ? Math.abs(local.x) < shape.half.x + margin && Math.abs(local.y) < shape.half.y + margin && Math.abs(local.z) < shape.half.z + margin
        : Math.hypot(local.x, local.z) < shape.radius + margin && Math.abs(local.y) < shape.halfHeight + margin;
      if (isClose) return true;
    }
  }
  return false;
}
