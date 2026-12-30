import type { Neighbor } from '../body.ts';
import { hasSomebodyInFront } from '../bot.ts';
import type { Aim, Situation } from '../bot.ts';
import {
  ARM_END, BAG_ROPE, BAG_WAY, BEAM_ARM, BEAM_ASIDE, BEAM_LEAD, DRUMS, DRUM_ARM, LIGHTHOUSE_RADIUS, PIER_HALF_WIDTH, SQUARE_HALF,
  findArm, getBagAngle, getMailboxPosition, getMailboxSecondsLeft, getOpenMailbox, placeOnArm,
} from '../levels/evening.ts';
import type { Parcel } from '../level.ts';
import { clamp } from '../math.ts';

type Point = { x: number; z: number };

const getWay = (from: Point, to: Point): number => Math.hypot(to.x - from.x, to.z - from.z);

export function steerInEvening(situation: Situation): Aim {
  const { bot, body, state, pilotId, courseTime, neighbors } = situation;
  const { position } = body;
  const load = state.parcels.find((parcel) => parcel.holder === pilotId);
  if (load) return walkTo(situation, getMailboxPosition(chooseMailbox(situation)));

  const victim = findCarrier(situation);
  if (victim && getWay(position, victim.position) < 3.2 && findArm(position).arm === findArm(victim.position).arm) {
    const isClose = hasSomebodyInFront(body, [victim]);
    return { x: victim.position.x, z: victim.position.z, mayStop: false, mayJumpOff: false, shove: isClose && bot.random() < 0.15 };
  }
  const parcel = chooseParcel(situation);
  if (parcel) return { ...walkTo(situation, parcel), shove: false };
  // Nothing lies around: she waits for somebody with a parcel where all of them pass.
  if (victim) return walkTo(situation, victim.position);
  const open = getOpenMailbox(courseTime, state);
  return { ...walkTo(situation, placeOnArm(open, SQUARE_HALF - 1.4, bot.laneX * 0.7)), shove: neighbors.length > 0 && undefined };
}

/** With the open mailbox about to close, clever ones already run to the next one. */
function chooseMailbox({ body, bot, state, courseTime }: Situation): number {
  const open = getOpenMailbox(courseTime, state);
  const left = getMailboxSecondsLeft(courseTime);
  if (left > BEAM_LEAD || bot.skill < 0.5) return open;
  const next = getOpenMailbox(courseTime + BEAM_LEAD, state);
  return getWay(body.position, getMailboxPosition(open)) / 5 < left ? open : next;
}

function findCarrier({ bot, body, state, neighbors }: Situation): Neighbor | null {
  if (bot.cheek < 0.35 || body.secondsSinceShove < 1.2) return null;
  let best: Neighbor | null = null;
  for (const neighbor of neighbors) {
    if (!state.parcels.some((parcel) => parcel.holder === neighbor.id)) continue;
    if (!best || getWay(body.position, neighbor.position) < getWay(body.position, best.position)) best = neighbor;
  }
  return best;
}

function chooseParcel({ bot, body, state, courseTime, neighbors }: Situation): Parcel | null {
  let best: Parcel | null = null;
  let bestCost = Infinity;
  for (const parcel of state.parcels) {
    if (parcel.holder !== 0 || parcel.freeAt > courseTime + 1) continue;
    const way = getWay(body.position, parcel);
    const isSomebodyCloser = neighbors.some((neighbor) => getWay(neighbor.position, parcel) < way - 0.5 && getWay(neighbor.position, parcel) < 3);
    const cost = way + (isSomebodyCloser ? 5 : 0) - (parcel.isBig ? 3 * bot.skill : 0) - (bot.target === parcel.id ? 2 : 0);
    if (cost < bestCost) {
      bestCost = cost;
      best = parcel;
    }
  }
  bot.target = best?.id ?? -1;
  return best;
}

/** The way through the town: out along one arm, around the lighthouse, in along another. */
function walkTo(situation: Situation, target: Point): Aim {
  const { body: { position } } = situation;
  const from = findArm(position);
  const to = findArm(target);
  if (from.arm >= 0 && from.arm === to.arm) return crossArm(situation, from, to.way > ARM_END ? target : placeOnArm(to.arm, to.way, to.aside), to.way > from.way);
  if (from.arm >= 0) return crossArm(situation, from, placeOnArm(from.arm, SQUARE_HALF - 1), false);
  // On the square: to the target or to the beginning of its arm, but not through the lighthouse.
  const goal = to.arm >= 0 ? placeOnArm(to.arm, SQUARE_HALF + 0.6, chooseLane(situation, to.arm)) : target;
  const way = getWay(position, goal);
  const along = -(position.x * (goal.x - position.x) + position.z * (goal.z - position.z)) / Math.max(way ** 2, 0.01);
  if (along > 0 && along < 1) {
    const nearest = { x: position.x + (goal.x - position.x) * along, z: position.z + (goal.z - position.z) * along };
    const margin = LIGHTHOUSE_RADIUS + 0.9;
    const distance = Math.hypot(nearest.x, nearest.z);
    if (distance < margin) {
      const scale = (margin + 0.4) / Math.max(distance, 0.05);
      return { x: nearest.x * scale + (distance < 0.05 ? margin : 0), z: nearest.z * scale, mayStop: false };
    }
  }
  return { x: goal.x, z: goal.z, mayStop: to.arm < 0, mayJumpOff: to.arm >= 0 };
}

function chooseLane({ bot }: Situation, arm: number): number {
  if (arm === BEAM_ARM) return bot.laneX > 0 ? BEAM_ASIDE : -BEAM_ASIDE;
  if (arm === DRUM_ARM) return bot.laneX > 0 ? 1.7 : -1.7;
  return clamp(bot.laneX * 0.55, -1.9, 1.9);
}

function crossArm(situation: Situation, from: { arm: number; way: number; aside: number }, target: Point, isOutwards: boolean): Aim {
  const { body, courseTime, bot } = situation;
  const direction = isOutwards ? 1 : -1;
  const isOnPier = from.way > ARM_END - 0.2;
  if (isOnPier && isOutwards) return { x: target.x, z: target.z, mayStop: true, mayJumpOff: false };
  let aside = chooseLane(situation, from.arm);
  let way = from.way + direction * 3;
  if (isOnPier && Math.abs(from.aside - aside) > 0.6) way = Math.max(ARM_END + 0.7, Math.min(from.way, ARM_END + 1.4));
  aside = clamp(aside, -PIER_HALF_WIDTH + 0.6, PIER_HALF_WIDTH - 0.6);

  if (from.arm === DRUM_ARM && !(isOnPier && way >= ARM_END)) {
    // From drum to drum, always to the next one in her direction.
    const next = DRUMS
      .filter((drum) => (drum.way - from.way) * direction > (body.isGrounded ? 0.8 : 0.35) && (drum.way - from.way) * direction < 4.6)
      .sort((first, second) => Math.hypot(first.way - from.way, first.aside - from.aside) - Math.hypot(second.way - from.way, second.aside - from.aside))[0];
    const goal = next ? placeOnArm(from.arm, next.way, next.aside) : placeOnArm(from.arm, isOutwards ? ARM_END + 1.6 : SQUARE_HALF - 1.2, clamp(from.aside, -3, 3));
    return { x: goal.x, z: goal.z, mayStop: true };
  }
  if (from.arm === BEAM_ARM && courseTime > bot.dreamsUntil) {
    const left = (BAG_WAY - from.way) * direction;
    // Waits on the beam until the bag has passed.
    if (left > 1.3 && left < 2.4) {
      for (let ahead = 0.15; ahead < 0.65; ahead += 0.12) {
        if (Math.abs(Math.sin(getBagAngle(courseTime + ahead)) * BAG_ROPE - getBagSide(from.arm, aside)) < 1.6) {
          const goal = placeOnArm(from.arm, from.way, aside);
          return { x: goal.x, z: goal.z, mayStop: true };
        }
      }
    }
  }
  const goal = placeOnArm(from.arm, way, aside);
  return { x: goal.x, z: goal.z, mayStop: false };
}

/** Where a lane of the beams lies on the way of the mailbag. */
function getBagSide(arm: number, aside: number): number {
  return placeOnArm(arm, BAG_WAY, aside).z;
}
