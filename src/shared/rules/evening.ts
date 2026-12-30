import { ACTIONS } from '../body.ts';
import { DELIVERY_REACH, SLOT_COUNT, getMailboxPosition, getOpenMailbox, getParcelWorth, getSlot } from '../levels/evening.ts';
import { findFloor } from '../level.ts';
import type { Parcel } from '../level.ts';
import type { Pilot, Round } from './round.ts';

const GRAB_REACH = 1.05;
/** A new parcel hangs on its parachute for so long. */
export const PARCEL_DROP_SECONDS = 2.4;
/** Whoever lost a parcel cannot take it back at once. */
const CLUMSY_SECONDS = 1.2;

/** Whoever gets a push or falls lets go of everything. */
function isHoldingTight(pilot: Pilot): boolean {
  const action = ACTIONS[pilot.motion[7]];
  return pilot.view.isOnline && pilot.motion[1] > -2 && action !== 'tumble' && action !== 'stagger' && action !== 'respawn';
}

function sendNewParcel(parcel: Parcel, round: Round, isNewOne: boolean): void {
  const others = round.state.parcels.filter((other) => other !== parcel && other.holder === 0);
  const start = Math.floor(round.random() * SLOT_COUNT);
  const slots = Array.from({ length: SLOT_COUNT }, (_, index) => getSlot(start + index));
  const free = slots.find((slot) => others.every((other) => Math.hypot(other.x - slot.x, other.z - slot.z) > 1)) ?? slots[0]!;
  Object.assign(parcel, free, { holder: 0, freeAt: round.courseTime + PARCEL_DROP_SECONDS });
  if (isNewOne) parcel.isBig = round.random() < 0.17;
}

function dropParcel(parcel: Parcel, holder: Pilot | undefined, round: Round): void {
  const [x, y, z] = holder?.motion ?? [0, -100, 0];
  if (holder) holder.handsFreeAt = round.courseTime + CLUMSY_SECONDS;
  // It rolls a little, but not off the islands.
  for (const reach of [1.1, 0.5, 0]) {
    const angle = round.random() * Math.PI * 2;
    const floor = findFloor(round.level, { x: x + Math.sin(angle) * reach, y: y + 0.3, z: z + Math.cos(angle) * reach }, round.courseTime, round.state);
    if (!floor || floor.point.y < y - 3) continue;
    Object.assign(parcel, floor.point, { holder: 0, freeAt: round.courseTime + 0.25 });
    return;
  }
  sendNewParcel(parcel, round, false);
}

/** Everybody collects for herself: take a parcel, bring it to the open mailbox, lose it when pushed. */
export function judgeEvening(round: Round): void {
  const { state, courseTime, pilots } = round;
  let hasChanged = false;
  let hasDelivered = false;
  const mailbox = getMailboxPosition(getOpenMailbox(courseTime, state));
  for (const parcel of state.parcels) {
    if (parcel.holder === 0) continue;
    const holder = pilots.find((pilot) => pilot.view.id === parcel.holder);
    if (!holder || !isHoldingTight(holder)) {
      dropParcel(parcel, holder, round);
      hasChanged = true;
      continue;
    }
    if (Math.hypot(holder.motion[0] - mailbox.x, holder.motion[2] - mailbox.z) > DELIVERY_REACH) continue;
    const worth = getParcelWorth(parcel);
    holder.view.score += worth;
    holder.handsFreeAt = courseTime;
    round.announce({ type: 'news', about: 'delivery', pilotId: holder.view.id, worth });
    sendNewParcel(parcel, round, true);
    hasChanged = hasDelivered = true;
  }
  for (const pilot of pilots) {
    if (courseTime < pilot.handsFreeAt || !isHoldingTight(pilot) || state.parcels.some((parcel) => parcel.holder === pilot.view.id)) continue;
    const [x, y, z] = pilot.motion;
    const parcel = state.parcels.find((candidate) => candidate.holder === 0 && candidate.freeAt <= courseTime
      && Math.hypot(candidate.x - x, candidate.z - z) < GRAB_REACH && Math.abs(candidate.y - y) < 1.4);
    if (!parcel) continue;
    parcel.holder = pilot.view.id;
    hasChanged = true;
  }
  if (hasChanged) round.announce({ type: 'state', change: { parcels: state.parcels } });
  if (hasDelivered) round.announceRoom();
}
