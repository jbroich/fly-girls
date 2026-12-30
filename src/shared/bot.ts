import { BODY_RADIUS, RUN_SPEED, STEP } from './body.ts';
import type { Body, Controls, Neighbor } from './body.ts';
import { steerInEvening } from './bots/evening.ts';
import { steerInMorning } from './bots/morning.ts';
import { steerInStorm } from './bots/storm.ts';
import { hasFloor } from './level.ts';
import type { Level, LevelState } from './level.ts';
import { clamp, toLocal } from './math.ts';
import type { Vec3 } from './math.ts';

/* A pilot without a person. She sees the same obstacles as everybody, but reacts late or not at all now and then. */

export interface Bot {
  /** From 0 to 1. */
  skill: number;
  /** How gladly she shoves, from 0 to 1. */
  cheek: number;
  laneX: number;
  /** What she has set her mind on, its meaning depends on the level. */
  target: number;
  jumpSeconds: number;
  /** Until then she overlooks obstacles. */
  dreamsUntil: number;
  nextThought: number;
  random: () => number;
}

/** Everything a bot knows when she decides. */
export interface Situation {
  level: Level;
  state: LevelState;
  bot: Bot;
  body: Body;
  pilotId: number;
  place: number;
  courseTime: number;
  neighbors: readonly Neighbor[];
}

/** Where she wants to go. */
export interface Aim {
  x: number;
  z: number;
  /** Whether she stops there instead of running on. */
  mayStop: boolean;
  /** Whether she jumps where the floor ends. Otherwise she stops there. */
  mayJumpOff?: boolean;
  shove?: boolean;
}

export function createBot(random: () => number): Bot {
  return {
    skill: 0.35 + random() * 0.65,
    cheek: random(),
    laneX: (random() - 0.5) * 6,
    target: -1,
    jumpSeconds: 0,
    dreamsUntil: 0,
    nextThought: 0,
    random,
  };
}

const STEERING = { morning: steerInMorning, evening: steerInEvening, storm: steerInStorm };

export function steerBot(situation: Situation): Controls {
  const { level, state, bot, body, courseTime, neighbors } = situation;
  bot.jumpSeconds = Math.max(0, bot.jumpSeconds - STEP);
  // Lets go of the button after landing, otherwise the next press would not be one.
  if (body.isGrounded) bot.jumpSeconds = 0;
  if (courseTime > bot.nextThought) {
    bot.nextThought = courseTime + 0.8 + bot.random() * 1.4;
    if (bot.random() > 0.72 + bot.skill * 0.26) bot.dreamsUntil = courseTime + 0.7;
    bot.laneX = clamp(bot.laneX + (bot.random() - 0.5) * 2.4, -3.4, 3.4);
  }
  const aim = STEERING[level.id](situation);
  const awayX = aim.x - body.position.x;
  const awayZ = aim.z - body.position.z;
  const away = Math.hypot(awayX, awayZ);
  const pace = 0.8 + bot.skill * 0.2;
  // Fast enough to get there, slow enough to still stop there.
  const braking = body.isGrounded ? 24 : 9;
  const effort = Math.min(pace, aim.mayStop ? Math.sqrt(2 * braking * Math.max(0, away - 0.1)) / RUN_SPEED : 1);
  let moveX = away > 0.12 ? (awayX / away) * effort : 0;
  let moveZ = away > 0.12 ? (awayZ / away) * effort : 0;

  if (body.isGrounded && bot.jumpSeconds === 0) {
    const isMoving = Math.hypot(moveX, moveZ) > 0.5;
    const isOnSlope = body.groundNormal.y < 0.99;
    const ahead = {
      x: body.position.x + moveX * RUN_SPEED * 0.14,
      y: body.position.y + (isOnSlope ? 0.3 : 0),
      z: body.position.z + moveZ * RUN_SPEED * 0.14,
    };
    const isAtEdge = isMoving && !hasFloor(level, ahead, courseTime + 0.05, state);
    if (isAtEdge && aim.mayJumpOff === false) moveX = moveZ = 0;
    else if (isAtEdge) bot.jumpSeconds = 1.3;
    else if (courseTime > bot.dreamsUntil && isObstacleComing(situation, moveX, moveZ)) bot.jumpSeconds = 0.35;
  }
  return { moveX, moveZ, jump: bot.jumpSeconds > 0, dive: false, shove: aim.shove ?? isTemptedToShove(bot, body, neighbors) };
}

/** Whether somebody stands right in front of her arms. */
export function hasSomebodyInFront(body: Body, neighbors: readonly Neighbor[]): boolean {
  return neighbors.some((neighbor) => {
    if (neighbor.action === 'ride' || neighbor.action === 'tumble') return false;
    const ahead = { x: neighbor.position.x - body.position.x, z: neighbor.position.z - body.position.z };
    const way = -Math.sin(body.facing) * ahead.x - Math.cos(body.facing) * ahead.z;
    return way > 0.5 && Math.hypot(ahead.x, ahead.z) < 1.5 && Math.abs(neighbor.position.y - body.position.y) < 0.8;
  });
}

function isTemptedToShove(bot: Bot, body: Body, neighbors: readonly Neighbor[]): boolean {
  // Everybody against everybody, but a crowd that only shoves would never get anywhere.
  return bot.random() < 0.004 + bot.cheek * 0.012 && hasSomebodyInFront(body, neighbors);
}

/** Looks a moment ahead: would something that throws or blocks touch her then? */
function isObstacleComing({ level, state, body, courseTime }: Situation, moveX: number, moveZ: number): boolean {
  for (const ahead of [0.2, 0.3]) {
    const point: Vec3 = {
      x: body.position.x + moveX * RUN_SPEED * ahead,
      y: body.position.y + 0.55,
      z: body.position.z + moveZ * RUN_SPEED * ahead,
    };
    for (const solid of level.findSolidsNear(point)) {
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
