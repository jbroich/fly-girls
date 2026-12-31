import type { LevelState } from './level.ts';
import { NO_ROTATION } from './math.ts';
import type { Vec3 } from './math.ts';
import type { Solid } from './solid.ts';

const STRETCH_LENGTH = 6;
/** Long enough to see every obstacle in all of its places. */
const WATCHED_SECONDS = 60;

/** From where to where along the course a solid can be, found by watching it for a while. */
function findStretch(solid: Solid, state: LevelState): [from: number, to: number] {
  let [from, to] = [Infinity, -Infinity];
  for (let courseTime = -1; courseTime < (solid.moves ? WATCHED_SECONDS : 0); courseTime += 0.4) {
    const pose = solid.getPose(courseTime, state);
    if (!pose) continue;
    const isTurned = pose.rotation !== NO_ROTATION;
    const reach = (solid.shape.kind === 'box' && !isTurned ? solid.shape.half.z : solid.reach) + 1.5;
    from = Math.min(from, -pose.position.z - reach);
    to = Math.max(to, -pose.position.z + reach);
  }
  return [from, to];
}

/** Sorts the solids of a race by stretches of the course, so that a pilot is only compared with what is close. */
export function sortByDistance(solids: readonly Solid[], state: LevelState): (point: Vec3) => readonly Solid[] {
  const stretches = new Map<number, Solid[]>();
  for (const solid of solids) {
    const [from, to] = findStretch(solid, state);
    for (let stretch = Math.floor(from / STRETCH_LENGTH); stretch <= Math.floor(to / STRETCH_LENGTH); stretch++) {
      const list = stretches.get(stretch) ?? [];
      list.push(solid);
      stretches.set(stretch, list);
    }
  }
  return (point) => stretches.get(Math.floor(-point.z / STRETCH_LENGTH)) ?? [];
}
