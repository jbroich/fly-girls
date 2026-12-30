import { RUN_SPEED } from '../body.ts';
import type { Aim, Situation } from '../bot.ts';
import {
  BEAMS, BRIDGE_LENGTH, BRIDGE_START, CUSHIONS, FINISH_DISTANCE, MAILBAGS, MAILBAG_ROPE, RAMP_END, RAMP_START,
  getMailbagAngle, isBridgeSafe, isCushionReady,
} from '../levels/morning.ts';
import { clamp } from '../math.ts';

export function steerInMorning(situation: Situation): Aim {
  const { level, state, bot, body, place, courseTime } = situation;
  const distance = -body.position.z;
  const aim = (x: number, targetDistance: number, mayStop = false): Aim => ({ x, z: -targetDistance, mayStop });

  if (distance > 53.2 && distance < 75) {
    chooseCushion(situation);
    const cushion = CUSHIONS[bot.target];
    if (!cushion) return aim(clamp(body.position.x, -4, 4), 78);
    const isOnSolidFloor = body.isGrounded && distance < 55;
    const hasToWait = isOnSolidFloor && !isCushionReady(state, bot.target, courseTime + 0.5);
    return aim(cushion.x, hasToWait ? Math.min(distance, 54.2) : cushion.distance, true);
  }
  if (distance >= 75 && distance < BRIDGE_START + 0.4) {
    // In front of the bridge everybody pushes for a place in the first row.
    const x = clamp(bot.laneX * 0.5, -1.6, 1.6);
    if (isBridgeSafe(courseTime + (BRIDGE_START - distance) / RUN_SPEED)) return aim(x, Math.abs(body.position.x) > 2 ? Math.min(distance + 1, BRIDGE_START - 0.8) : distance + 4);
    return aim(x, BRIDGE_START - 1.1 - (place % 3) * 0.9, true);
  }
  if (distance >= BRIDGE_START && distance < BRIDGE_START + BRIDGE_LENGTH + 0.3) {
    const hasToWait = courseTime > bot.dreamsUntil && isBridgeSafe(courseTime) && hasToWaitForMailbag(distance, courseTime);
    return aim(clamp(body.position.x, -1.4, 1.4), hasToWait ? distance : distance + 4, hasToWait);
  }
  if (distance >= BRIDGE_START + BRIDGE_LENGTH && distance < 113.6) {
    const beam = BEAMS[place % BEAMS.length]!;
    // Around the windbreaks and back to the middle of the beam, leaning against the wind.
    const x = beam - level.getWind(body.position, courseTime, state).x * 0.4;
    return aim(x, distance < 96.5 && Math.abs(body.position.x - beam) > 0.5 ? Math.min(distance + 1.5, 95.8) : distance + 4);
  }
  if (distance > RAMP_START && distance < RAMP_END) return aim(chooseRampLane(situation), distance + 4);
  if (distance > FINISH_DISTANCE) return aim(((place % 6) - 2.5) * 1.6, FINISH_DISTANCE + 2.4 + (Math.floor(place / 6) % 4) * 1.6, true);
  return aim(bot.laneX, distance + 4);
}

function chooseCushion({ bot, body, courseTime, state }: Situation): void {
  const distance = -body.position.z;
  const current = CUSHIONS[bot.target];
  // In the air she sticks to her target until she is really past it, otherwise she would fly over it.
  const passedAt = body.isGrounded ? -1.2 : 1.2;
  const hasPassed = !current || distance > current.distance + passedAt || current.distance > distance + 6;
  if (!hasPassed && isCushionReady(state, bot.target, courseTime + 0.4)) return;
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
  bot.target = bestIndex;
}

function chooseRampLane({ level, bot, body, courseTime, state }: Situation): number {
  const distance = -body.position.z;
  let bestX = bot.laneX;
  let bestCost = Infinity;
  for (const x of [-3.75, -1.25, 1.25, 3.75]) {
    let nearest = 30;
    for (const solid of level.findSolidsNear({ ...body.position, z: -(distance + 6) })) {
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

