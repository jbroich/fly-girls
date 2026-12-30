import {
  NO_ROTATION, clamp, combineRotations, createVector, hashNumber, rotateAroundX, rotateAroundY, rotateAroundZ, smoothStep, wrap,
} from '../math.ts';
import type { Pose, Vec3 } from '../math.ts';
import { createLevelState } from '../level.ts';
import type { Checkpoint, Level, LevelState, Section } from '../level.ts';
import { SolidList } from '../solid.ts';
import type { Solid } from '../solid.ts';

/*
 * "Morgenflug", a race across an airfield at sunrise.
 * The course runs along the negative z axis. `distance` is the way from the start line, so z = -distance.
 */

/** Everybody waits behind this line for the start signal. */
export const START_LINE = 4.4;
/** The narrow ways through the wind. */
export const BEAMS: readonly number[] = [-3.2, 0, 3.2];
export const FINISH_DISTANCE = 141;
export const COURSE_END = 151;
export const RAMP_START = 118.3;
export const RAMP_END = 138.5;
export const RAMP_HEIGHT = 6;
export const BRIDGE_START = 84;
export const BRIDGE_LENGTH = 10;
const BRIDGE_PARTS = 4;
export const BELT_COUNT = 3;
const BELT_START = 34.8;
const BELT_DEPTH = 3.6;
const BELT_STRIP = 1.2;
export const BELT_HALF_WIDTH = 5;

export const CHECKPOINTS: readonly Checkpoint[] = [
  { distance: 0, height: 0, name: 'Hangar' },
  { distance: 31, height: 0, name: 'Propellergasse geschafft' },
  { distance: 52.6, height: 0, name: 'Gepäckband geschafft' },
  { distance: 78, height: 0, name: 'Wolkenkissen geschafft' },
  { distance: 115, height: 0, name: 'Windgasse geschafft' },
];

export const SECTIONS: readonly Section[] = [
  { from: 8, to: 29, name: 'Propellergasse', hint: 'Spring über die Blätter' },
  { from: 34, to: 50, name: 'Gepäckband', hint: 'Die Bänder ziehen dich zur Seite' },
  { from: 55, to: 74, name: 'Wolkenkissen', hint: 'Jedes Kissen trägt nur kurz' },
  { from: 76, to: 83, name: 'Zugbrücke', hint: 'Sie fährt aus und wieder ein' },
  { from: 86, to: 94, name: 'Postsäcke', hint: 'Warte, bis der Sack vorbei ist' },
  { from: 95, to: 113, name: 'Windgasse', hint: 'Lehn dich gegen die Böen' },
  { from: 117, to: 138, name: 'Reifenhang', hint: 'Ausweichen oder drüberspringen' },
];

/** Six pilots per row, everybody has the same view of the first obstacle. */
function getSpawn(checkpointIndex: number, place: number): Vec3 {
  const checkpoint = CHECKPOINTS[checkpointIndex]!;
  const column = (place % 6) - 2.5;
  const row = Math.floor(place / 6);
  if (checkpointIndex === 0) return createVector(column * 1.55, checkpoint.height, (row % 4) * 1.7 - 2.6);
  // Closer together than at the start, because springs stand at the edges of some platforms.
  return createVector(column * 0.85, checkpoint.height, -(checkpoint.distance + 0.6 - (row % 2)));
}

// ---------------------------------------------------------------- Drawbridge

const BRIDGE_PERIOD = 7;

/** From 0, pushed in, to 1, all the way across. */
export function getBridgeProgress(courseTime: number): number {
  const phase = wrap(courseTime, BRIDGE_PERIOD);
  return smoothStep(0.4, 1.7, phase) * (1 - smoothStep(5.2, 6.4, phase));
}

/** Whether somebody who steps onto the bridge now gets across. */
export function isBridgeSafe(courseTime: number): boolean {
  const phase = wrap(courseTime, BRIDGE_PERIOD);
  return phase > 1.5 && phase < 4;
}

/**
 * The course gets wilder: within two minutes, obstacles become half as fast again.
 * This is the time they have experienced, so that they speed up without ever jumping.
 */
const WILD_AFTER = 120;
const WILD_EXTRA = 0.5;
export function getObstacleTime(courseTime: number): number {
  const ramp = clamp(courseTime, 0, WILD_AFTER);
  return courseTime + (WILD_EXTRA * ramp ** 2) / (2 * WILD_AFTER) + WILD_EXTRA * Math.max(0, courseTime - WILD_AFTER);
}

// ---------------------------------------------------------------- Mailbags

/** Heavy bags that swing across the bridge. */
export interface Mailbag {
  distance: number;
  speed: number;
  offset: number;
}
export const MAILBAGS: readonly Mailbag[] = [
  { distance: 87, speed: 1.45, offset: 0 },
  { distance: 91.3, speed: 1.7, offset: 1.6 },
];
export const MAILBAG_PIVOT = 9.6;
export const MAILBAG_ROPE = 8.1;
const MAILBAG_SWING = 0.55;

export function getMailbagAngle(mailbag: Mailbag, courseTime: number): number {
  return MAILBAG_SWING * Math.sin(getObstacleTime(courseTime) * mailbag.speed + mailbag.offset);
}

// ---------------------------------------------------------------- Springs

export const SPRINGS: readonly { x: number; distance: number }[] = [
  { x: -3.9, distance: 32.4 },
  { x: 3.9, distance: 32.4 },
  { x: -3.8, distance: 116 },
  { x: 3.8, distance: 116 },
];

// ---------------------------------------------------------------- Cushions

export interface Cushion {
  x: number;
  distance: number;
  height: number;
}

const CUSHION_ROWS = 5;
export const CUSHION_RADIUS = 1.4;
const CUSHION_HALF_HEIGHT = 0.45;
/** How long a cushion carries after the first touch, is gone, and needs to come back. */
export const CUSHION_CARRY = 1.25;
const CUSHION_GONE = 2.3;
const CUSHION_BACK = 3;

export const CUSHIONS: readonly Cushion[] = Array.from({ length: CUSHION_ROWS }, (_, row) => {
  const columns = row % 2 === 0 ? [-4.35, -1.45, 1.45, 4.35] : [-2.9, 0, 2.9];
  return columns.map((x) => ({
    x,
    distance: 57.7 + row * 3.95,
    height: Math.sin(row * 1.1) * 0.35,
  }));
}).flat();

export function isCushionReady(state: LevelState, cushionIndex: number, courseTime: number): boolean {
  const age = courseTime - state.cushionTouches[cushionIndex]!;
  return age < 0 || age > CUSHION_BACK;
}

function getCushionDrop(age: number): number | null {
  if (age < 0 || age >= CUSHION_BACK + 0.6) return 0;
  if (age < CUSHION_CARRY) return -0.28 * smoothStep(0, 0.15, age);
  if (age < CUSHION_GONE) return -0.28 - 14 * (age - CUSHION_CARRY) ** 2;
  if (age < CUSHION_BACK) return null;
  return -3 * (1 - smoothStep(CUSHION_BACK, CUSHION_BACK + 0.6, age));
}

// ---------------------------------------------------------------- Wind

export interface WindZone {
  from: number;
  to: number;
  /** 1 blows to the right. */
  direction: number;
  offset: number;
}

export const WIND_ZONES: readonly WindZone[] = [
  { from: 96.2, to: 103.5, direction: 1, offset: 0 },
  { from: 106, to: 113.3, direction: -1, offset: 2.1 },
];
const WIND_PERIOD = 4.4;
export const WIND_SPEED = 3.3;

/** Strength from 0 to 1. The fans need more than half a second to start, which is the warning. */
export function getGust(zone: WindZone, courseTime: number): number {
  const phase = wrap(courseTime + zone.offset, WIND_PERIOD);
  return smoothStep(1.5, 2.3, phase) * (1 - smoothStep(3.7, 4.2, phase));
}

function getWind(point: Vec3, courseTime: number): { x: number; z: number } {
  const distance = -point.z;
  for (const zone of WIND_ZONES) {
    if (distance > zone.from && distance < zone.to && point.y > -3) return { x: zone.direction * WIND_SPEED * getGust(zone, courseTime), z: 0 };
  }
  return { x: 0, z: 0 };
}

// ---------------------------------------------------------------- Solids

function buildSolids(): readonly Solid[] {
  const list = new SolidList();

  // Hangar with the starting gate, which disappears with the start signal.
  list.addFloor('runway', -7, 8, 12);
  for (const side of [-1, 1]) list.addBlock('rail', side * 5.7, 0.5, createVector(0.6, 0.9, 14.4));
  list.addBlock('rail', 0, -6.7, createVector(12, 0.9, 0.6));
  const barrierPose: Pose = { position: createVector(0, 0.8, -START_LINE), rotation: NO_ROTATION };
  list.add({
    look: 'barrier',
    shape: { kind: 'box', half: createVector(5.4, 0.8, 0.25) },
    getPose: (courseTime) => (courseTime < 0 ? barrierPose : null),
  });

  // Propellergasse
  list.addFloor('deck', 8, 29, 10.5);
  const propellers = [
    { x: -1.5, distance: 12.6, speed: 1.25, halfLength: 3.7, blades: 1 },
    { x: 1.5, distance: 18.9, speed: -1.4, halfLength: 3.7, blades: 1 },
    { x: 0, distance: 25, speed: 0.95, halfLength: 4.6, blades: 2 },
  ];
  for (const propeller of propellers) {
    list.addStatic('hub', { kind: 'cylinder', radius: 0.65, halfHeight: 0.6 }, createVector(propeller.x, 0.6, -propeller.distance));
    for (let blade = 0; blade < propeller.blades; blade++) {
      const position = createVector(propeller.x, 0.5, -propeller.distance);
      list.add({
        look: 'propeller',
        shape: { kind: 'box', half: createVector(propeller.halfLength, 0.2, 0.26) },
        moves: true,
        knock: 6,
        variant: blade,
        getPose: (courseTime) => ({
          position,
          rotation: rotateAroundY(
            // Now faster, now slower: jumping by heart does not work.
            getObstacleTime(courseTime) * propeller.speed + 0.55 * Math.sin(courseTime * 0.9 + propeller.distance) + (blade * Math.PI) / 2,
          ),
        }),
      });
    }
  }
  list.addFloor('checkpoint', 29, 33.5, 10.5);

  // Gepäckband: belts across the course. Suitcases come out of a hatch and drop off at the other side.
  const beltEnd = BELT_START + BELT_STRIP * (BELT_COUNT + 1) + BELT_DEPTH * BELT_COUNT;
  for (let belt = 0; belt <= BELT_COUNT; belt++) {
    const stripStart = BELT_START + belt * (BELT_STRIP + BELT_DEPTH);
    list.addFloor('deck', stripStart, stripStart + BELT_STRIP, BELT_HALF_WIDTH * 2);
    if (belt === BELT_COUNT) break;
    const direction = belt % 2 === 0 ? 1 : -1;
    const speed = 1.9 + belt * 0.25;
    const beltStart = stripStart + BELT_STRIP;
    list.addFloor('belt', beltStart, beltStart + BELT_DEPTH, BELT_HALF_WIDTH * 2, { beltSpeed: direction * speed, variant: belt }, 0, -0.02);
    list.addBlock('hatch', -direction * (BELT_HALF_WIDTH + 0.3), beltStart + BELT_DEPTH / 2, createVector(1.6, 2.1, BELT_DEPTH - 0.2), 0, { variant: direction });
    const spacing = 6;
    const loop = spacing * 3;
    for (let suitcase = 0; suitcase < 3; suitcase++) {
      const variant = belt * 3 + suitcase;
      const half = createVector(0.55, 0.38 + 0.08 * hashNumber(variant), 0.75);
      const distance = beltStart + BELT_DEPTH / 2 + (hashNumber(variant + 50) - 0.5) * 2;
      list.add({
        look: 'suitcase',
        shape: { kind: 'box', half },
        moves: true,
        variant,
        getPose: (courseTime) => {
          const way = wrap(courseTime * speed + suitcase * spacing + belt * 2.3, loop);
          const beyondEdge = Math.max(0, way - BELT_HALF_WIDTH * 2 - 0.5) / speed;
          const drop = 11 * beyondEdge ** 2;
          if (drop > 14) return null;
          return {
            position: createVector(direction * (way - BELT_HALF_WIDTH - 0.1), half.y - 0.02 - drop, -distance),
            rotation: rotateAroundZ(-direction * Math.min(beyondEdge * 1.6, 2)),
          };
        },
      });
    }
  }
  list.addFloor('checkpoint', beltEnd, 55, 10.5);

  // Wolkenkissen
  CUSHIONS.forEach((cushion, cushionIndex) => {
    list.add({
      look: 'cushion',
      shape: { kind: 'cylinder', radius: CUSHION_RADIUS, halfHeight: CUSHION_HALF_HEIGHT },
      moves: true,
      variant: cushionIndex,
      getPose: (courseTime, state) => {
        const drop = getCushionDrop(courseTime - state.cushionTouches[cushionIndex]!);
        if (drop === null) return null;
        return {
          position: createVector(cushion.x, cushion.height - CUSHION_HALF_HEIGHT + drop, -cushion.distance),
          rotation: NO_ROTATION,
        };
      },
    });
  });

  // Zugbrücke
  list.addFloor('checkpoint', 76, BRIDGE_START, 10.5);
  const partLength = BRIDGE_LENGTH / BRIDGE_PARTS;
  for (let part = 0; part < BRIDGE_PARTS; part++) {
    list.add({
      look: 'bridge',
      shape: { kind: 'box', half: createVector(2.3, 0.25, partLength / 2) },
      moves: true,
      variant: part,
      getPose: (courseTime) => {
        const progress = getBridgeProgress(courseTime);
        const way = Math.min(progress * BRIDGE_LENGTH, (part + 1) * partLength);
        // Pushed in, the parts lie under the platform and do not disturb it.
        const depth = way < 0.01 ? -1.3 : -0.27 - part * 0.012;
        return { position: createVector(0, depth, -(BRIDGE_START - partLength / 2 + way)), rotation: NO_ROTATION };
      },
    });
  }

  for (const mailbag of MAILBAGS) {
    list.add({
      look: 'mailbag',
      shape: { kind: 'cylinder', radius: 0.8, halfHeight: 0.85 },
      moves: true,
      knock: 6,
      getPose: (courseTime) => {
        const angle = getMailbagAngle(mailbag, courseTime);
        return {
          position: createVector(Math.sin(angle) * MAILBAG_ROPE, MAILBAG_PIVOT - Math.cos(angle) * MAILBAG_ROPE, -mailbag.distance),
          rotation: rotateAroundZ(angle),
        };
      },
    });
  }
  for (const spring of SPRINGS) {
    list.addStatic('spring', { kind: 'cylinder', radius: 1.05, halfHeight: 0.14 }, createVector(spring.x, 0.14, -spring.distance), { launch: { up: 14.5, forward: 8.5 } });
  }

  // Windgasse
  list.addFloor('deck', 94, 96.5, 10.5);
  for (const x of BEAMS) {
    list.addFloor('beam', 96.5, 103.5, 1.9, { variant: 0 }, x);
    list.addFloor('beam', 106, 113, 1.9, { variant: 1 }, x);
  }
  list.addFloor('deck', 103.5, 106, 10.5);
  for (const x of [-4.8, -1.6, 1.6, 4.8]) list.addBlock('windbreak', x, 104.75, createVector(0.45, 1.6, 1.3));
  list.addFloor('checkpoint', 113, 117.2, 10.5);

  // Reifenhang
  const rampLength = Math.hypot(RAMP_END - RAMP_START, RAMP_HEIGHT);
  const rampAngle = Math.atan2(RAMP_HEIGHT, RAMP_END - RAMP_START);
  const rampRotation = rotateAroundX(rampAngle);
  list.addStatic(
    'ramp',
    { kind: 'box', half: createVector(5.2, 0.6, rampLength / 2) },
    createVector(0, RAMP_HEIGHT / 2 - 0.6 * Math.cos(rampAngle), -(RAMP_START + RAMP_END) / 2 - 0.6 * Math.sin(rampAngle)),
    {},
    rampRotation,
  );
  for (const [x, distance] of [[-2.5, 124], [2.5, 124], [0, 129], [-2.5, 133.5], [2.5, 133.5]] as const) {
    list.addStatic('post', { kind: 'cylinder', radius: 0.28, halfHeight: 1 }, createVector(x, getRampHeight(distance) + 0.8, -distance));
  }
  const tyreRadius = 0.6;
  const tyreSpeed = 5;
  const tyreLoop = 34;
  const tyreTurned = rotateAroundZ(Math.PI / 2);
  for (let lane = 0; lane < 4; lane++) {
    for (let tyre = 0; tyre < 2; tyre++) {
      const variant = lane * 2 + tyre;
      list.add({
        look: 'tyre',
        shape: { kind: 'cylinder', radius: tyreRadius, halfHeight: 0.45 },
        moves: true,
        knock: 5,
        variant,
        getPose: (courseTime) => {
          const totalWay = getObstacleTime(courseTime) * tyreSpeed + tyre * (tyreLoop / 2) + lane * 7.3 + hashNumber(variant) * 5;
          const round = Math.floor(totalWay / tyreLoop);
          // Some rounds stay empty, so that no lane has a rhythm to learn by heart.
          if (hashNumber(round * 31 + variant * 7) < 0.3) return null;
          const way = totalWay - round * tyreLoop;
          const dropWay = 4;
          const onRamp = way - dropWay;
          const beyondEnd = Math.max(0, onRamp - (rampLength - 1.3)) / tyreSpeed;
          const fallingIn = 5 * (1 - Math.min(1, way / dropWay) ** 2);
          const drop = 13 * beyondEnd ** 2;
          if (drop > 14) return null;
          // Every second tyre comes down in leaps.
          const leap = tyre === 1 && onRamp > 0 && beyondEnd === 0 ? wrap(onRamp, 5) / 5 : 0;
          const leapHeight = 4 * 1.1 * leap * (1 - leap);
          const distance = RAMP_END - 1.5 - Math.max(0, onRamp) * Math.cos(rampAngle);
          return {
            position: createVector(
              (lane - 1.5) * 2.5,
              Math.max(0, getRampHeight(Math.max(distance, RAMP_START))) + tyreRadius / Math.cos(rampAngle) + fallingIn + leapHeight - drop,
              -distance,
            ),
            rotation: combineRotations(rotateAroundX(Math.max(0, onRamp) / tyreRadius), tyreTurned),
          };
        },
      });
    }
  }

  // Finish
  list.addFloor('finish', RAMP_END, COURSE_END, 12, {}, 0, RAMP_HEIGHT);
  for (const side of [-1, 1]) list.addBlock('rail', side * 5.7, (RAMP_END + COURSE_END) / 2, createVector(0.6, 0.9, COURSE_END - RAMP_END), RAMP_HEIGHT);
  list.addBlock('rail', 0, COURSE_END - 0.3, createVector(12, 0.9, 0.6), RAMP_HEIGHT);
  return list.solids;
}

export function getRampHeight(distance: number): number {
  return clamp((distance - RAMP_START) / (RAMP_END - RAMP_START), 0, 1) * RAMP_HEIGHT;
}

const solids = buildSolids();

/** The solids by stretches of the course, so that a pilot is only compared with what is close. */
const STRETCH_LENGTH = 8;
const stretches = new Map<number, Solid[]>();
for (const solid of solids) {
  const pose = solid.getPose(-1, createState(1, 2));
  const isWandering = solid.look === 'tyre';
  const center = isWandering ? (RAMP_START + RAMP_END) / 2 : -(pose?.position.z ?? 0);
  const isBridge = solid.look === 'bridge';
  const reach = isWandering ? 13 : solid.reach + (isBridge ? BRIDGE_LENGTH : 0);
  for (let stretch = Math.floor((center - reach - 3) / STRETCH_LENGTH); stretch <= Math.floor((center + reach + 3) / STRETCH_LENGTH); stretch++) {
    const list = stretches.get(stretch) ?? [];
    list.push(solid);
    stretches.set(stretch, list);
  }
}

function findSolidsNear(point: Vec3): readonly Solid[] {
  return stretches.get(Math.floor(-point.z / STRETCH_LENGTH)) ?? [];
}

function createState(seed: number, groupSize: number): LevelState {
  return createLevelState(seed, groupSize, { cushionTouches: CUSHIONS.map(() => -1000) });
}

export const MORNING_LEVEL: Level = {
  id: 'morning',
  name: 'Morgenflug',
  task: 'Wer ist zuerst im Ziel?',
  seconds: 150,
  fallHeight: -11,
  checkpoints: CHECKPOINTS,
  slide: 0,
  isKnockout: false,
  solids,
  createState,
  getSpawn,
  getFacing: () => 0,
  findSolidsNear,
  getWind,
  touch(solid, courseTime, state) {
    if (solid.look !== 'cushion' || !isCushionReady(state, solid.variant, courseTime)) return false;
    state.cushionTouches[solid.variant] = courseTime;
    return true;
  },
};
