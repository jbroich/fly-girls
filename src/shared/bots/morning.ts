import { RUN_SPEED } from '../body.ts';
import type { Aim, Situation } from '../bot.ts';
import {
  BEAMS, BEAM_END, BELT_END, BELT_START, BRIDGES, BRIDGE_END, BRIDGE_START, CATAPULTS, CATAPULT_DISTANCE, CUSHIONS, DOORS_PER_WALL, DOOR_WALLS, FINISH_START, FIRST_BEAMS,
  FIRST_DOOR, HALF_WIDTH, HIGH_BLADE, MAILBAGS, MAILBAG_ROPE, PROPELLERS, RAMP_END, RAMP_START, STAMPS, STAMP_HALF, TYRE_LANES,
  getCourseHeight, getCushionX, getDoorX, getMailbagAngle, getStampX, getTyreLaneX, isBridgeSafe, isCushionThere, isRealDoor, isStampSafe,
} from '../levels/morning.ts';
import { clamp, toLocal } from '../math.ts';

const FIRST_CUSHION = CUSHIONS[0]!.distance;
const LAST_CUSHION = CUSHIONS.at(-1)!.distance;

export function steerInMorning(situation: Situation): Aim {
  const { level, state, bot, body, courseTime } = situation;
  const distance = -body.position.z;
  const aim = (x: number, targetDistance: number, mayStop = false): Aim => ({ x, z: -targetDistance, mayStop });

  const isOnLawn = body.isGrounded && body.position.y < getCourseHeight(distance) - 0.4 && (Math.abs(body.position.x) > HALF_WIDTH - 0.3 || distance > LAST_CUSHION + 1.5);
  if (isOnLawn) return climbBack(body.position.x, distance);

  if (distance > BELT_START - 1.6 && distance < BELT_END) return crossBelts(situation, distance);
  if (distance > PROPELLERS[2].distance - 5 && distance < PROPELLERS[2].distance + 4) {
    const way = { ...aim(clamp(bot.laneX * 1.9, -HALF_WIDTH + 1.4, HALF_WIDTH - 1.4), distance + 4) };
    // Whoever looks up does not jump into the blade above her.
    return bot.random() < bot.skill * 0.9 && isBladeAbove(situation) ? { ...way, jump: false } : way;
  }
  const wall = DOOR_WALLS.findIndex((doorDistance) => distance > doorDistance - 5 && distance < doorDistance + 0.3);
  if (wall >= 0) {
    const doorDistance = DOOR_WALLS[wall]!;
    const x = getDoorX(chooseDoor(situation, wall));
    // First in front of the door, then through it.
    const isBeside = Math.abs(body.position.x - x) > 0.75;
    return aim(x, isBeside ? Math.min(distance + 1.2, doorDistance - 1.2) : distance + 4);
  }
  if (distance > FIRST_CUSHION - 3.6 && distance < LAST_CUSHION + 1.6) {
    chooseCushion(situation);
    const cushion = CUSHIONS[bot.target];
    if (!cushion) return aim(clamp(body.position.x, -6, 6), LAST_CUSHION + 4.5);
    const isOnSolidFloor = body.isGrounded && distance < FIRST_CUSHION - 2.7;
    const hasToWait = isOnSolidFloor && !isCushionThere(state, bot.target, courseTime + 0.6);
    const arrivesAt = courseTime + clamp((cushion.distance - distance) / RUN_SPEED, 0, 0.8);
    return aim(getCushionX(bot.target, arrivesAt), hasToWait ? Math.min(distance, FIRST_CUSHION - 3.4) : cushion.distance, true);
  }
  const stampRow = STAMPS.find((stamp) => distance > stamp.distance - STAMP_HALF - 1.6 && distance < stamp.distance - STAMP_HALF - 0.2);
  if (stampRow && courseTime > bot.dreamsUntil) {
    const lane = clamp(bot.laneX * 1.9, -6.6, 6.6);
    const isClear = STAMPS.filter((stamp) => stamp.distance === stampRow.distance && Math.abs(getStampX(stamp, courseTime + 0.5) - body.position.x) < STAMP_HALF + 0.9)
      .every((stamp) => isStampSafe(stamp, courseTime + 0.1, 0.95));
    if (!isClear) return aim(lane, stampRow.distance - STAMP_HALF - 0.75, true);
    return aim(body.position.x, distance + 4);
  }
  if (distance > BRIDGE_START - 5.2 && distance < BRIDGE_START + 0.4) return waitForBridge(situation, distance);
  if (distance >= BRIDGE_START && distance < BRIDGE_END + 0.3) {
    const bridge = BRIDGES[bot.target % BRIDGES.length] ?? BRIDGES[1]!;
    const hasToWait = courseTime > bot.dreamsUntil && isBridgeSafe(BRIDGES.indexOf(bridge), courseTime) && hasToWaitForMailbag(distance, body.position.x, courseTime);
    return aim(clamp(body.position.x, bridge.x - 1, bridge.x + 1), hasToWait ? distance : distance + 4, hasToWait);
  }
  if (distance >= BRIDGE_END && distance < BEAM_END + 0.6) {
    const beam = nearest(BEAMS, body.position.x + bot.laneX * (distance < FIRST_BEAMS ? 0.6 : 0));
    // Around the windbreaks and back to the middle of the beam, leaning against the wind.
    const x = beam - level.getWind(body.position, courseTime, state).x * 0.4;
    return aim(x, distance < FIRST_BEAMS && Math.abs(body.position.x - beam) > 0.5 ? Math.min(distance + 1.5, FIRST_BEAMS - 0.7) : distance + 4);
  }
  if (distance > RAMP_START && distance < RAMP_END) return aim(chooseRampLane(situation), distance + 4);
  if (distance > RAMP_END && distance < FINISH_START) {
    const x = nearest(CATAPULTS, body.position.x + bot.laneX * 0.3);
    if (!body.isGrounded) return { ...aim(body.position.x, distance + 6), mayGlide: true };
    return aim(x, Math.abs(body.position.x - x) > 0.8 ? Math.min(distance + 1.4, CATAPULT_DISTANCE - 1.5) : distance + 4);
  }
  // A leap over the line saves the last steps.
  if (distance > FINISH_START + 0.6) return { ...aim(body.position.x, distance + 4), dive: bot.cheek > 0.5 };
  return { ...aim(clamp(bot.laneX * 1.9, -HALF_WIDTH + 1.4, HALF_WIDTH - 1.4), distance + 4), ...(bot.random() < 0.012 ? { jump: true } : {}) };
}

/** Whether one of the high blades would be where she is in the middle of a jump. */
function isBladeAbove({ level, state, body, courseTime }: Situation): boolean {
  const point = { x: body.position.x, y: HIGH_BLADE, z: body.position.z - RUN_SPEED * 0.3 };
  return level.findSolidsNear(point).some((solid) => {
    if (solid.look !== 'propeller' || solid.shape.kind !== 'box') return false;
    const pose = solid.getPose(courseTime + 0.35, state)!;
    if (pose.position.y !== HIGH_BLADE) return false;
    const local = toLocal(point, pose);
    return Math.abs(local.x) < solid.shape.half.x + 0.4 && Math.abs(local.z) < 1.1;
  });
}

/** Over the small suitcases, but around the tall ones that come rolling. */
function crossBelts({ level, state, bot, body, courseTime }: Situation, distance: number): Aim {
  const { position, velocity } = body;
  const lane = clamp(bot.laneX * 1.9, -HALF_WIDTH + 1.6, HALF_WIDTH - 1.6);
  const isInDanger = courseTime > bot.dreamsUntil && level.findSolidsNear({ ...position, z: position.z - 1.5 }).some((solid) => {
    if (solid.look !== 'suitcase' || solid.shape.kind !== 'box' || solid.shape.half.y < 0.7) return false;
    return [0.15, 0.35, 0.55].some((ahead) => {
      const pose = solid.getPose(courseTime + ahead, state);
      if (!pose) return false;
      const way = -pose.position.z - distance - RUN_SPEED * 0.8 * ahead;
      return Math.abs(way) < 1.35 && Math.abs(pose.position.x - position.x - velocity.x * ahead) < 1.3 + bot.skill * 0.3;
    });
  });
  // In front of its lane she lets it pass.
  if (isInDanger) return { x: position.x, z: -(distance - 0.5), mayStop: true, jump: false };
  return { x: lane, z: -(distance + 3), mayStop: false };
}

/** Whoever has fallen onto the lawn beside or in front of a platform jumps up again. */
function climbBack(x: number, distance: number): Aim {
  const isBeside = Math.abs(x) > HALF_WIDTH - 0.3;
  return {
    x: isBeside ? Math.sign(x) * (HALF_WIDTH - 1.6) : x, z: -(distance + (isBeside ? 0.4 : 3)),
    mayStop: false, mayJumpOff: false, jump: !isBeside || Math.abs(x) < HALF_WIDTH + 1.2,
  };
}

function nearest(places: readonly number[], x: number): number {
  return places.reduce((best, place) => (Math.abs(place - x) < Math.abs(best - x) ? place : best));
}

/** She goes where a door is already open, or tries one after the other. */
function chooseDoor({ bot, body, state, courseTime }: Situation, wall: number): number {
  if (bot.stage !== wall) {
    bot.stage = wall;
    bot.target = -1;
  }
  const isTouched = (door: number): boolean => state.touches[FIRST_DOOR + wall * DOORS_PER_WALL + door]! > 0;
  const isOpen = (door: number): boolean => isTouched(door) && isRealDoor(wall * DOORS_PER_WALL + door, state.seed);
  // A dummy that somebody has run into stands out of the wall, so everybody knows about it.
  const isDummy = (door: number): boolean => isTouched(door) && !isOpen(door);
  // Not everybody sees at once that somebody else has found a way.
  const hasToChoose = bot.target < 0 || bot.target >= DOORS_PER_WALL || isDummy(bot.target) || (!isOpen(bot.target) && courseTime > bot.dreamsUntil && bot.random() < 0.03 + bot.skill * 0.05);
  if (!hasToChoose) return bot.target;
  let bestCost = Infinity;
  for (let door = 0; door < DOORS_PER_WALL; door++) {
    const cost = Math.abs(getDoorX(door) - body.position.x) - (isOpen(door) ? 5 : 0) + (isDummy(door) ? 100 : 0) + bot.random() * 3.5;
    if (cost >= bestCost) continue;
    bestCost = cost;
    bot.target = door;
  }
  return bot.target;
}

function chooseCushion({ bot, body, courseTime, state }: Situation): void {
  const distance = -body.position.z;
  const current = CUSHIONS[bot.target];
  // In the air she sticks to her target until she is really past it, otherwise she would fly over it.
  const passedAt = body.isGrounded ? -1.2 : 1.2;
  const hasPassed = !current || distance > current.distance + passedAt || current.distance > distance + 6;
  if (!hasPassed && isCushionThere(state, bot.target, courseTime + 0.4)) return;
  if (!hasPassed && !body.isGrounded) return;
  let bestIndex = -1;
  let bestCost = Infinity;
  CUSHIONS.forEach((cushion, cushionIndex) => {
    const way = cushion.distance - distance;
    if (way < 1.2 || way > 5.9) return;
    const isReady = isCushionThere(state, cushionIndex, courseTime + 0.15 + way / RUN_SPEED);
    const cost = Math.hypot(getCushionX(cushionIndex, courseTime + way / RUN_SPEED) - body.position.x, way) + (isReady ? 0 : 20) + bot.random() * 2;
    if (cost < bestCost) {
      bestCost = cost;
      bestIndex = cushionIndex;
    }
  });
  bot.target = bestIndex;
}

/** In front of the bridges everybody pushes for a place in the first row. */
function waitForBridge({ bot, body, place, courseTime }: Situation, distance: number): Aim {
  const arrivesAt = courseTime + (BRIDGE_START - distance) / RUN_SPEED;
  if (bot.stage !== 100) {
    bot.stage = 100;
    bot.target = place % BRIDGES.length;
  }
  if (!isBridgeSafe(bot.target, arrivesAt) && bot.random() < 0.04) {
    const open = BRIDGES.findIndex(({ x }, bridge) => isBridgeSafe(bridge, arrivesAt + Math.abs(x - body.position.x) / RUN_SPEED));
    if (open >= 0) bot.target = open;
  }
  const bridge = BRIDGES[bot.target]!;
  const x = bridge.x + clamp(bot.laneX * 0.35, -1, 1);
  if (!isBridgeSafe(bot.target, arrivesAt)) return { x, z: -(BRIDGE_START - 1.1 - (place % 4) * 0.9), mayStop: true };
  return { x, z: -(Math.abs(body.position.x - bridge.x) > 1.3 ? Math.min(distance + 1, BRIDGE_START - 0.8) : distance + 4), mayStop: false };
}

function chooseRampLane({ level, bot, body, courseTime, state }: Situation): number {
  const distance = -body.position.z;
  let bestX = bot.laneX;
  let bestCost = Infinity;
  const tyres = level.findSolidsNear({ ...body.position, z: -(distance + 4) }).flatMap((solid) => {
    const pose = solid.look === 'tyre' ? solid.getPose(courseTime, state) : null;
    return pose ? [pose.position] : [];
  });
  for (let lane = 0; lane < TYRE_LANES; lane++) {
    const x = getTyreLaneX(lane);
    if (Math.abs(x - body.position.x) > 4) continue;
    let nearestTyre = 30;
    for (const tyre of tyres) {
      const way = -tyre.z - distance;
      if (Math.abs(tyre.x - x) < 1 && way > -1 && way < nearestTyre) nearestTyre = way;
    }
    const cost = Math.abs(x - body.position.x) * 1.6 + (30 - nearestTyre) * (0.3 + bot.skill * 0.4);
    if (cost < bestCost) {
      bestCost = cost;
      bestX = x;
    }
  }
  return bestX;
}

/** Whether a bag would be where she passes. */
function hasToWaitForMailbag(distance: number, x: number, courseTime: number): boolean {
  for (const mailbag of MAILBAGS) {
    const way = mailbag.distance - distance;
    if (way < 1.4 || way > 2.6) continue;
    for (let share = 0; share <= 1; share += 0.25) {
      const passesAt = courseTime + (way - 1.3 + share * 2.6) / RUN_SPEED;
      if (Math.abs(Math.sin(getMailbagAngle(mailbag, passesAt)) * MAILBAG_ROPE - x) < 1.6) return true;
    }
  }
  return false;
}
