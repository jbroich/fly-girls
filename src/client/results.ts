import type { PilotView, RoomView } from '../shared/protocol.ts';

/* What a round means for the pilots, for the panel and the picture afterwards. */

/** Whether several games belong together, so that some leave after each of them. */
export function isFlightDay(room: RoomView): boolean {
  return room.levels.length > 1;
}

/** Everybody who has started into this flight day. */
export function countStarted(room: RoomView): number {
  return room.pilots.filter((pilot) => pilot.isIn || pilot.rank > 0).length;
}

/** The best first. Whoever only watches comes last. */
export function sortByResult(room: RoomView): PilotView[] {
  const getOrder = ({ rank }: PilotView): number => rank || 1000;
  return [...room.pilots].sort((first, second) => getOrder(first) - getOrder(second));
}

/** Whether somebody at a screen is still flying, so that the round has to be played to the end. */
export function isAnybodyPlaying(room: RoomView): boolean {
  return room.pilots.some((pilot) => !pilot.isBot && pilot.isOnline && pilot.isIn && pilot.outAfter === null);
}
