import { NO_ROTATION, clamp, createVector, hashNumber, rotateAroundY, sumUp } from '../math.ts';
import type { Pose, Vec3 } from '../math.ts';
import { ONLY_START, createLevelState } from '../level.ts';
import type { Level, LevelState } from '../level.ts';
import { SolidList } from '../solid.ts';
import type { Solid } from '../solid.ts';

/*
 * "Weckeralarm": some get an alarm clock that they can only get rid of by catching somebody else. As soon as
 * it rings, whoever still has one is thrown out. Everybody runs around on the face of a giant clock, whose
 * hands sweep over the floor.
 */

export interface Wave {
  /** When the clocks are handed out and when they ring. */
  from: number;
  rings: number;
}
export const WAVES: readonly Wave[] = [{ from: 2, rings: 12 }, { from: 14.5, rings: 23.5 }, { from: 26, rings: 34 }, { from: 36.5, rings: 43.5 }, { from: 46, rings: 52 }];
export const ALARM_SECONDS = 53.5;
/** Nothing has happened yet. */
const NEVER = -100;
/** So much faster is whoever has a clock, otherwise she would never catch anybody. */
const HOLDER_PACE = 1.16;

/** The wave that is on right now, or `null` between two of them. */
export function getWave(courseTime: number): Wave | null {
  return WAVES.find(({ from, rings }) => courseTime >= from && courseTime < rings) ?? null;
}

// ---------------------------------------------------------------- The place

export interface Face {
  /** Radius inside of the rim. */
  radius: number;
  minuteHand: number;
  hourHand: number;
  /** How far away from the middle the turning cogs, the bells and the springs are. */
  cogs: number;
  bells: number;
  springs: number;
}
/** For a small and for a large group. */
export const FACES: readonly Face[] = [
  { radius: 10.5, minuteHand: 6.6, hourHand: 4.2, cogs: 6.4, bells: 7.6, springs: 8.2 },
  { radius: 15.5, minuteHand: 10, hourHand: 6.4, cogs: 9.2, bells: 11.6, springs: 12.6 },
];
const SMALL_GROUP = 16;
export const COG_RADIUS = 2.3;
const COG_COUNT = 2;
const COG_TOP = 0.1;
const COG_SPEED = 1.15;
export const BELL_RADIUS = 1.15;
export const BELL_HEIGHT = 1.8;
const BELL_COUNT = 4;
const SPRING_COUNT = 4;
const SPRING_LAUNCH = 13;
export const RIM_HEIGHT = 2.1;
const RIM_PARTS = 24;
export const HUB_RADIUS = 0.9;
export const HAND_HALF_HEIGHT = 0.3;
export const HAND_HALF_WIDTH = 0.32;

export function getFaceIndex(groupSize: number): number {
  return groupSize > SMALL_GROUP ? 1 : 0;
}

export function getFace(groupSize: number): Face {
  return FACES[getFaceIndex(groupSize)]!;
}

/** The closer the clocks are to ringing, the faster the hands turn. */
const sumMinutes = sumUp((seconds) => {
  const wave = getWave(seconds);
  return wave ? 0.36 + 0.5 * clamp((seconds - wave.from) / (wave.rings - wave.from), 0, 1) : 0.36;
}, ALARM_SECONDS);

/** Angle of the long hand, counted from the x axis. Clocks turn to the right. */
export function getMinuteAngle(courseTime: number): number {
  return -sumMinutes(courseTime);
}

export function getHourAngle(courseTime: number): number {
  return Math.PI + Math.max(0, courseTime) * 0.24;
}

const getPlace = (angle: number, away: number, y = 0): Vec3 => createVector(Math.cos(angle) * away, y, -Math.sin(angle) * away);
const getCogAngle = (cog: number): number => Math.PI / 2 + cog * Math.PI;
export const getBellAngle = (bell: number): number => (bell + 0.5) * (Math.PI / 2) + 0.16;
export const getSpringAngle = (spring: number): number => (spring / SPRING_COUNT) * Math.PI * 2 + 0.42;

const list = new SolidList();
const solidsOfFace: Solid[][] = FACES.map(() => []);
FACES.forEach((face, size) => {
  const add = (solid: Omit<Parameters<SolidList['add']>[0], 'getPose'>, getPose: (courseTime: number) => Pose): void => {
    list.add({ ...solid, getPose: (courseTime, { groupSize }) => (getFaceIndex(groupSize) === size ? getPose(courseTime) : null) });
    solidsOfFace[size]!.push(list.solids.at(-1)!);
  };
  const addStill = (solid: Omit<Parameters<SolidList['add']>[0], 'getPose'>, position: Vec3, turn = 0): void => {
    const pose = { position, rotation: turn === 0 ? NO_ROTATION : rotateAroundY(turn) };
    add(solid, () => pose);
  };
  addStill({ look: 'clockface', shape: { kind: 'cylinder', radius: face.radius + 0.5, halfHeight: 0.5 }, variant: size }, createVector(0, -0.5, 0));
  for (let part = 0; part < RIM_PARTS; part++) {
    const angle = (part / RIM_PARTS) * Math.PI * 2;
    addStill({ look: 'clockrim', shape: { kind: 'box', half: createVector(0.3, RIM_HEIGHT / 2, (Math.tan(Math.PI / RIM_PARTS) * (face.radius + 0.6)) + 0.05) }, variant: size }, getPlace(angle, face.radius + 0.3, RIM_HEIGHT / 2), angle);
  }
  addStill({ look: 'clockhub', shape: { kind: 'cylinder', radius: HUB_RADIUS, halfHeight: 0.8 }, bounce: 5, variant: size }, createVector(0, 0.8, 0));
  for (const [variant, length] of [face.minuteHand, face.hourHand].entries()) {
    const getAngle = variant === 0 ? getMinuteAngle : getHourAngle;
    add({ look: 'clockhand', shape: { kind: 'box', half: createVector(length / 2, HAND_HALF_HEIGHT, HAND_HALF_WIDTH) }, moves: true, knock: 1, variant: size * 2 + variant }, (courseTime) => {
      const angle = getAngle(courseTime);
      return { position: getPlace(angle, length / 2, HAND_HALF_HEIGHT + 0.02), rotation: rotateAroundY(angle) };
    });
  }
  for (let cog = 0; cog < COG_COUNT; cog++) {
    const position = getPlace(getCogAngle(cog), face.cogs, COG_TOP - 0.3);
    add({ look: 'cog', shape: { kind: 'cylinder', radius: COG_RADIUS, halfHeight: 0.3 }, moves: true, variant: cog }, (courseTime) => ({ position, rotation: rotateAroundY(Math.max(0, courseTime) * COG_SPEED * (cog % 2 ? 1 : -1)) }));
  }
  for (let bell = 0; bell < BELL_COUNT; bell++) addStill({ look: 'bell', shape: { kind: 'cylinder', radius: BELL_RADIUS, halfHeight: BELL_HEIGHT / 2 }, bounce: 8, variant: bell }, getPlace(getBellAngle(bell), face.bells, BELL_HEIGHT / 2));
  for (let spring = 0; spring < SPRING_COUNT; spring++) {
    addStill({ look: 'spring', shape: { kind: 'cylinder', radius: 1.05, halfHeight: 0.14 }, launch: { up: SPRING_LAUNCH, forward: 0 }, variant: size }, getPlace(getSpringAngle(spring), face.springs, 0.14));
  }
});

/** Everywhere on the face where nothing stands, from the outside to the inside. */
const STARTS: readonly (readonly { x: number; z: number }[])[] = FACES.map(({ radius, bells, springs, cogs, minuteHand }) => {
  const starts: { x: number; z: number }[] = [];
  const things = [
    ...Array.from({ length: BELL_COUNT }, (_, bell) => ({ ...getPlace(getBellAngle(bell), bells), room: BELL_RADIUS + 0.7 })),
    ...Array.from({ length: SPRING_COUNT }, (_, spring) => ({ ...getPlace(getSpringAngle(spring), springs), room: 1.8 })),
    ...Array.from({ length: COG_COUNT }, (_, cog) => ({ ...getPlace(getCogAngle(cog), cogs), room: COG_RADIUS + 0.7 })),
  ];
  for (let away = radius - 1; away > 2; away -= 1.25) {
    const count = Math.floor((Math.PI * 2 * away) / 1.3);
    for (let place = 0; place < count; place++) {
      const { x, z } = getPlace((place / count) * Math.PI * 2, away);
      const isBelowHand = Math.abs(z) < 1 && Math.abs(x) < minuteHand + 0.8;
      if (!isBelowHand && things.every((thing) => Math.hypot(thing.x - x, thing.z - z) > thing.room)) starts.push({ x, z });
    }
  }
  return starts;
});

/** Spread over the whole clock: a small group does not begin in a heap. */
function getSpawn(place: number, groupSize: number): Vec3 {
  const starts = STARTS[getFaceIndex(groupSize)]!;
  const stride = Math.max(1, Math.floor(starts.length / Math.max(1, groupSize)));
  const { x, z } = starts[(place * stride) % starts.length]!;
  return createVector(x, 0, z);
}

export const ALARM_LEVEL: Level = {
  id: 'alarm',
  name: 'Weckeralarm',
  task: 'Werde den Wecker los, bevor er klingelt',
  hint: 'Lauf weg, wenn jemand einen Wecker hat',
  goal: 'alarm',
  seconds: ALARM_SECONDS,
  shoveCooldown: 2.4,
  checkpoints: ONLY_START,
  slide: 0,
  course: null,
  viewReach: 34,
  viewPitch: 0.46,
  touchables: [],
  solids: list.solids,
  // One entry per wave for the moment at which it began, and one for the moment at which it rang
  createState: (seed, groupSize): LevelState => createLevelState(seed, groupSize, { touches: Array.from({ length: WAVES.length * 2 }, () => NEVER) }),
  getSpawn: (_, place, state) => getSpawn(place, state.groupSize),
  getFallHeight: () => -7,
  getComeback: (_, place, courseTime, state) => getSpawn(Math.floor(hashNumber(place * 17 + Math.floor(courseTime)) * state.groupSize), state.groupSize),
  getFacing(place, state) {
    const { x, z } = getSpawn(place, state.groupSize);
    return Math.atan2(x, z);
  },
  findSolidsNear: () => list.solids,
  getWind: () => ({ x: 0, z: 0 }),
  getPace: (score) => (score > 0 ? HOLDER_PACE : 1),
};
