import { NO_ROTATION, createVector, hashNumber, rotateAroundY } from '../math.ts';
import type { Pose, Vec3 } from '../math.ts';
import { ONLY_START, createLevelState, getRingPlace } from '../level.ts';
import type { Level, LevelState } from '../level.ts';
import { SolidList } from '../solid.ts';

/*
 * "Schaljagd": more than half of the group wears a golden scarf, and a shove takes it. Whoever wears one when
 * the clock runs out gets further. The square is made for running away: a carousel in the middle, springs up
 * to balconies, turnstiles that sweep everybody along, and buoys that throw back whoever runs into them.
 */

const FLOOR_HALF_HEIGHT = 0.5;
/** From this size on, a group needs the large square. */
const LARGE_FROM = 15;

/** Everything that depends on the size of the square. Angles start at positive x and turn towards negative z. */
export interface Square {
  radius: number;
  carousel: number;
  springs: number;
  balconies: number;
  buoys: number;
  /** Distance of the turnstiles from the middle, 0 without them. */
  turnstiles: number;
}
export const SQUARES: readonly Square[] = [
  { radius: 11.5, carousel: 2.7, springs: 6.4, balconies: 9.6, buoys: 6.6, turnstiles: 0 },
  { radius: 18, carousel: 4.4, springs: 10.8, balconies: 15.2, buoys: 14.2, turnstiles: 9.3 },
];
export function getSquareIndex(groupSize: number): number {
  return groupSize >= LARGE_FROM ? 1 : 0;
}
export function getSquare(groupSize: number): Square {
  return SQUARES[getSquareIndex(groupSize)]!;
}

export const CAROUSEL_TOP = 1.1;
const CAROUSEL_SPEED = 0.75;
export const BALCONY_TOP = 2.5;
export const BALCONY_HALF = createVector(2.7, 0.3, 1.7);
export const CORNERS = 4;
const TURNSTILE_ARMS = 4;
export const TURNSTILE_ARM = createVector(1.35, 0.2, 0.2);

/** Springs and balconies are in the corners, buoys and turnstiles between them. */
export function getCornerAngle(corner: number): number {
  return Math.PI / 4 + (corner * Math.PI) / 2;
}
function getSideAngle(side: number): number {
  return (side * Math.PI) / 2;
}
function getPlace(angle: number, radius: number, height = 0): Vec3 {
  return createVector(Math.cos(angle) * radius, height, -Math.sin(angle) * radius);
}
export function getTurnstileAngle(side: number, courseTime: number): number {
  return Math.max(0, courseTime) * (side % 2 ? -1.35 : 1.35) + side;
}

const list = new SolidList();
SQUARES.forEach((square, size) => {
  const isUsed = ({ groupSize }: LevelState): boolean => getSquareIndex(groupSize) === size;
  const addStill = (look: 'plaza' | 'spring' | 'balcony' | 'buoy' | 'hub', shape: Parameters<SolidList['add']>[0]['shape'], pose: Pose, extra: Partial<Parameters<SolidList['add']>[0]> = {}): void => (
    list.add({ look, shape, variant: size, getPose: (_, state) => (isUsed(state) ? pose : null), ...extra })
  );
  addStill('plaza', { kind: 'cylinder', radius: square.radius, halfHeight: FLOOR_HALF_HEIGHT }, { position: createVector(0, -FLOOR_HALF_HEIGHT, 0), rotation: NO_ROTATION });
  list.add({
    look: 'carousel', shape: { kind: 'cylinder', radius: square.carousel, halfHeight: CAROUSEL_TOP / 2 }, moves: true, variant: size,
    getPose: (courseTime, state) => (isUsed(state) ? { position: createVector(0, CAROUSEL_TOP / 2, 0), rotation: rotateAroundY(Math.max(0, courseTime) * CAROUSEL_SPEED) } : null),
  });
  for (let corner = 0; corner < CORNERS; corner++) {
    const angle = getCornerAngle(corner);
    addStill('spring', { kind: 'cylinder', radius: 1.05, halfHeight: 0.14 }, { position: getPlace(angle, square.springs, 0.14), rotation: NO_ROTATION }, { launch: { up: 14, forward: 0 } });
    addStill('balcony', { kind: 'box', half: BALCONY_HALF }, { position: getPlace(angle, square.balconies, BALCONY_TOP - BALCONY_HALF.y), rotation: rotateAroundY(angle + Math.PI / 2) }, { variant: size * CORNERS + corner });
    addStill('buoy', { kind: 'cylinder', radius: 0.8, halfHeight: 0.8 }, { position: getPlace(getSideAngle(corner), square.buoys, 0.8), rotation: NO_ROTATION }, { bounce: 7, variant: size * CORNERS + corner });
    if (square.turnstiles === 0) continue;
    const middle = getPlace(getSideAngle(corner), square.turnstiles);
    addStill('hub', { kind: 'cylinder', radius: 0.4, halfHeight: 0.6 }, { position: { ...middle, y: 0.6 }, rotation: NO_ROTATION });
    for (let arm = 0; arm < TURNSTILE_ARMS; arm++) {
      list.add({
        look: 'turnstile', shape: { kind: 'box', half: TURNSTILE_ARM }, moves: true, variant: arm,
        getPose: (courseTime, state) => {
          if (!isUsed(state)) return null;
          const turned = getTurnstileAngle(corner, courseTime) + (arm * Math.PI * 2) / TURNSTILE_ARMS;
          const reach = TURNSTILE_ARM.x + 0.3;
          return { position: createVector(middle.x + Math.cos(turned) * reach, 0.75, middle.z - Math.sin(turned) * reach), rotation: rotateAroundY(turned) };
        },
      });
    }
  }
});

/** Between the carousel and the springs, where nothing stands in the way. */
function getClearRadius(groupSize: number): number {
  const { carousel, springs } = getSquare(groupSize);
  return (carousel + springs) / 2;
}

function getStart(place: number, { groupSize }: LevelState): ReturnType<typeof getRingPlace> {
  const { radius } = getSquare(groupSize);
  // The outermost ring runs in front of the buoys, so nobody starts inside of one.
  return getRingPlace(place, radius - 1.1, 1.45, 0);
}

/** Whether something other than the floor is here. */
function isTaken({ x, z }: { x: number; z: number }, state: LevelState): boolean {
  const { carousel, springs, balconies, buoys, turnstiles } = getSquare(state.groupSize);
  if (Math.hypot(x, z) < carousel + 0.7) return true;
  for (let corner = 0; corner < CORNERS; corner++) {
    const [spring, balcony] = [getPlace(getCornerAngle(corner), springs), getPlace(getCornerAngle(corner), balconies)];
    const [buoy, turnstile] = [getPlace(getSideAngle(corner), buoys), getPlace(getSideAngle(corner), turnstiles)];
    if (Math.hypot(x - spring.x, z - spring.z) < 1.7 || Math.hypot(x - balcony.x, z - balcony.z) < 3.8 || Math.hypot(x - buoy.x, z - buoy.z) < 1.5) return true;
    if (turnstiles > 0 && Math.hypot(x - turnstile.x, z - turnstile.z) < 3.6) return true;
  }
  return false;
}

let startsFor = NaN;
let starts: readonly ReturnType<typeof getRingPlace>[] = [];
/** All free places from the outside to the inside. */
function getStarts(state: LevelState): typeof starts {
  const size = getSquareIndex(state.groupSize);
  if (size === startsFor) return starts;
  startsFor = size;
  const free = [];
  for (let place = 0; place < 400; place++) {
    const start = getStart(place, state);
    if (Math.hypot(start.x, start.z) < getSquare(state.groupSize).carousel + 0.8) break;
    if (!isTaken(start, state)) free.push(start);
  }
  return (starts = free);
}

export const SCARF_LEVEL: Level = {
  id: 'scarf',
  name: 'Schaljagd',
  task: 'Hol dir einen goldenen Schal und gib ihn nicht mehr her',
  hint: 'Schubsen klaut den Schal',
  goal: 'scarf',
  seconds: 45,
  shoveCooldown: 1.8,
  checkpoints: ONLY_START,
  slide: 0,
  course: null,
  viewReach: 36,
  viewPitch: 0.42,
  touchables: [],
  solids: list.solids,
  createState: (seed, groupSize) => createLevelState(seed, groupSize),
  getSpawn(_, place, state) {
    const places = getStarts(state);
    // Spread over the whole square, also if only some places are needed.
    const step = Math.max(1, Math.floor(places.length / state.groupSize));
    const { x, z } = places[(place * step) % places.length]!;
    return createVector(x, 0, z);
  },
  getFallHeight: () => -7,
  getComeback(_, place, courseTime, { groupSize }) {
    const angle = hashNumber(place * 31 + Math.floor(courseTime)) * Math.PI * 2;
    return getPlace(angle, getClearRadius(groupSize));
  },
  getFacing(place, state) {
    const { x, z } = SCARF_LEVEL.getSpawn(0, place, state);
    return Math.atan2(x, z);
  },
  findSolidsNear: () => list.solids,
  getWind: () => ({ x: 0, z: 0 }),
};
