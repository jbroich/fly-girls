import { BODY_RADIUS, RUN_SPEED } from './body.ts';
import type { Body, Controls } from './body.ts';
import {
  BRIDGE_START, CUSHIONS, FINISH_DISTANCE, PLATES, RAMP_END, RAMP_START,
  findSolidsNear, getBridgeProgress, getWind, hasFloor, isCushionReady,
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
    laneX: (random() - 0.5) * 8,
    targetCushion: -1,
    jumpSeconds: 0,
    dreamsUntil: 0,
    nextThought: 0,
    random,
  };
}

export function steerBot(bot: Bot, body: Body, place: number, courseTime: number, state: CourseState): Controls {
  const distance = -body.position.z;
  const step = 1 / 60;
  bot.jumpSeconds = Math.max(0, bot.jumpSeconds - step);
  if (courseTime > bot.nextThought) {
    bot.nextThought = courseTime + 0.8 + bot.random() * 1.4;
    if (bot.random() > 0.72 + bot.skill * 0.26) bot.dreamsUntil = courseTime + 0.7;
    bot.laneX = clamp(bot.laneX + (bot.random() - 0.5) * 3, -4.5, 4.5);
  }

  let targetX = bot.laneX;
  let targetDistance = distance + 4;
  let mayStop = false;

  if (distance > 90.5 && distance < 129.6) {
    chooseCushion(bot, body, courseTime, state);
    const cushion = CUSHIONS[bot.targetCushion];
    if (cushion) {
      targetX = cushion.x;
      targetDistance = cushion.distance;
      mayStop = true;
    } else {
      targetX = clamp(body.position.x, -4, 4);
      targetDistance = 134;
    }
  } else if (distance >= 129.6 && distance < BRIDGE_START + 0.5) {
    const plate = PLATES[place % PLATES.length]!;
    if (getBridgeProgress(state.bridge, courseTime) < 1) {
      targetX = plate.x;
      targetDistance = plate.distance;
      mayStop = true;
    } else {
      targetX = 0;
      targetDistance = Math.abs(body.position.x) > 1.6 ? Math.min(distance + 1, BRIDGE_START - 1.5) : distance + 4;
    }
  } else if (distance >= BRIDGE_START && distance < 158.5) {
    targetX = 0;
  } else if (distance >= 158.5 && distance < 186) {
    const beam = ((place % 3) - 1) * 4.4;
    // Around the windbreaks and back to the middle of the beam, leaning against the wind.
    targetX = beam - getWind(body.position, courseTime) * 0.32;
    if (distance < 162 && Math.abs(body.position.x - beam) > 0.7) targetDistance = Math.min(distance + 2, 161.2);
  } else if (distance > RAMP_START && distance < RAMP_END) {
    targetX = chooseRampLane(bot, body, courseTime, state);
  } else if (distance > FINISH_DISTANCE) {
    targetDistance = FINISH_DISTANCE + 4 + (place % 3) * 1.8;
    targetX = ((place % 5) - 2) * 2.3;
    mayStop = true;
  }

  const awayX = targetX - body.position.x;
  const awayDistance = targetDistance - distance;
  const away = Math.hypot(awayX, awayDistance);
  const pace = 0.8 + bot.skill * 0.2;
  const effort = pace * (mayStop ? clamp(away / 0.8, 0, 1) : 1);
  const moveX = away > 0.12 ? (awayX / away) * effort : 0;
  const moveZ = away > 0.12 ? (-awayDistance / away) * effort : 0;

  const isMoving = Math.hypot(moveX, moveZ) > 0.5;
  if (body.isGrounded && bot.jumpSeconds === 0) {
    const ahead = {
      x: body.position.x + moveX * RUN_SPEED * 0.13,
      y: body.position.y + (distance > RAMP_START ? 0.3 : 0),
      z: body.position.z + moveZ * RUN_SPEED * 0.13,
    };
    const isAtEdge = isMoving && !hasFloor(ahead, courseTime + 0.05, state);
    if (isAtEdge) bot.jumpSeconds = 1.3;
    else if (courseTime > bot.dreamsUntil && isObstacleComing(body, moveX, moveZ, courseTime, state)) bot.jumpSeconds = 0.35;
  }
  return { moveX, moveZ, jump: bot.jumpSeconds > 0, dive: false };
}

function chooseCushion(bot: Bot, body: Body, courseTime: number, state: CourseState): void {
  const distance = -body.position.z;
  const current = CUSHIONS[bot.targetCushion];
  const hasPassed = !current || distance > current.distance - 0.5 || current.distance > distance + 8;
  if (!hasPassed && isCushionReady(state, bot.targetCushion, courseTime + 0.4)) return;
  if (!hasPassed && !body.isGrounded) return;
  let bestIndex = -1;
  let bestCost = Infinity;
  CUSHIONS.forEach((cushion, cushionIndex) => {
    const way = cushion.distance - distance;
    if (way < 1.5 || way > 7.8) return;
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
  for (const x of [-4.5, -1.5, 1.5, 4.5]) {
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

/** Looks a moment ahead: would something that throws or blocks touch her then? */
function isObstacleComing(body: Body, moveX: number, moveZ: number, courseTime: number, state: CourseState): boolean {
  for (const ahead of [0.16, 0.24]) {
    const point = {
      x: body.position.x + moveX * RUN_SPEED * ahead,
      y: body.position.y + 0.55,
      z: body.position.z + moveZ * RUN_SPEED * ahead,
    };
    for (const solid of findSolidsNear(-point.z)) {
      if (solid.knock === 0 && solid.look !== 'suitcase') continue;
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
