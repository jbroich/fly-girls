import type { PilotView, RoomChange, RoomView } from './protocol.ts';

/*
 * With a hundred pilots, the whole room is a lot of text, and during a round something happens all the
 * time. So everybody gets the room once and only the differences afterwards.
 */

function findChanges<Thing extends object>(before: Thing, after: Thing): Partial<Thing> {
  const change: Partial<Thing> = {};
  for (const key of Object.keys(after) as (keyof Thing)[]) {
    const [old, current] = [before[key], after[key]];
    const isSame = old === current || (typeof current === 'object' && JSON.stringify(old) === JSON.stringify(current));
    if (!isSame) change[key] = current;
  }
  return change;
}

/** The way from one view of the room to another one, or `null` if they are the same. */
export function compareRooms(before: RoomView, after: RoomView): RoomChange | null {
  const { pilots: pilotsBefore, ...roomBefore } = before;
  const { pilots: pilotsAfter, ...roomAfter } = after;
  const room = findChanges(roomBefore, roomAfter);
  const known = new Map(pilotsBefore.map((pilot) => [pilot.id, pilot]));
  const pilots: RoomChange['pilots'] = [];
  for (const pilot of pilotsAfter) {
    const earlier = known.get(pilot.id);
    const change = earlier ? findChanges(earlier, pilot) : pilot;
    if (Object.keys(change).length > 0) pilots.push([pilot.id, change]);
    known.delete(pilot.id);
  }
  const goneIds = [...known.keys()];
  return Object.keys(room).length === 0 && pilots.length === 0 && goneIds.length === 0 ? null : { room, pilots, goneIds };
}

/** Pilots who did not change stay the same objects. */
export function applyChange(view: RoomView, { room, pilots, goneIds }: RoomChange): RoomView {
  const changes = new Map(pilots);
  const next = view.pilots.filter((pilot) => !goneIds.includes(pilot.id)).map((pilot) => {
    const change = changes.get(pilot.id);
    changes.delete(pilot.id);
    return change ? { ...pilot, ...change } : pilot;
  });
  // Whoever is left was not known before, so her change is complete.
  for (const change of changes.values()) next.push(change as PilotView);
  return { ...view, ...room, pilots: next };
}
