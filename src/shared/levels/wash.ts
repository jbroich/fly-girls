import { NO_ROTATION, clamp, createVector, hashNumber, rotateAroundX, rotateAroundZ, smoothStep, wrap } from '../math.ts';
import type { Vec3 } from '../math.ts';
import { createLevelState } from '../level.ts';
import type { Checkpoint, Course, Level, LevelState, Section } from '../level.ts';
import { SolidList } from '../solid.ts';
import { sortByDistance } from '../stretches.ts';

/*
 * "Waschstraße": a race through a machine that washes planes. Down a slope full of soap, on which nobody can
 * stop, between brushes that turn, over the backs of rubber ducks, through jets of water, and at last up a
 * hill of soap that balls of foam roll down.
 */

export const HALF_WIDTH = 7.5;
const WIDTH = HALF_WIDTH * 2;
const PLATFORM_LENGTH = 5;

// ---------------------------------------------------------------- Einseifer

export const SOAP_START = 8;
const SOAP_LENGTH = 30;
export const SOAP_END = SOAP_START + SOAP_LENGTH;
const SOAP_DROP = 6.6;
/** Everything after the slope is this low. */
export const GROUND = -SOAP_DROP;
const SOAP_ANGLE = Math.atan2(SOAP_DROP, SOAP_LENGTH);
/** On soap, feet find so much less hold. */
const SOAP_GRIP = 0.26;
const SLIDE = 20;

/** Sponges glide across the slope and bounce back whoever runs into them. */
export const SPONGE_HALF = createVector(1.25, 0.62, 0.6);
const SPONGE_ROWS = 5;
/** Two or three beside each other. Three move closer together, so that there is still a gap. */
const SPONGES: readonly { row: number; x: number }[] = Array.from({ length: SPONGE_ROWS }, (_, row) => (row % 2 ? [-4.7, 0, 4.7] : [-3.7, 3.7]).map((x) => ({ row, x }))).flat();
export const SPONGE_COUNT = SPONGES.length;

export function getSpongeDistance(sponge: number): number {
  return SOAP_START + 6 + SPONGES[sponge]!.row * 5;
}

export function getSpongeX(sponge: number, courseTime: number): number {
  const { row, x } = SPONGES[sponge]!;
  return x + Math.sin(courseTime * (1.5 + row * 0.12) + row * 2.1 + (row % 2 === 0 && x > 0 ? 0.6 : 0)) * 2.3;
}

// ---------------------------------------------------------------- Bürstenwald

/** Upright brushes that wander from side to side while they turn. */
export const BRUSH_RADIUS = 1.1;
export const BRUSH_HEIGHT = 3.4;
const BRUSH_ROWS = 4;
const BRUSHES_PER_ROW = 3;
export const BRUSH_COUNT = BRUSH_ROWS * BRUSHES_PER_ROW;
const BRUSH_PITCH = 5;
const BRUSH_START = SOAP_END + PLATFORM_LENGTH;
const BRUSH_END = BRUSH_START + BRUSH_ROWS * BRUSH_PITCH;

export function getBrushDistance(brush: number): number {
  return BRUSH_START + (Math.floor(brush / BRUSHES_PER_ROW) + 0.5) * BRUSH_PITCH;
}

export function getBrushX(brush: number, courseTime: number): number {
  const row = Math.floor(brush / BRUSHES_PER_ROW);
  const column = brush % BRUSHES_PER_ROW;
  return (column - 1) * 5.1 + Math.sin(courseTime * (1.6 + row * 0.13) + row * 1.9 + column * 0.5) * 2.2;
}

// ---------------------------------------------------------------- Walzen

/** Brushes that lie across the whole course and come down again and again. */
export const ROOF_RADIUS = 0.95;
export const ROOF_BRUSHES: readonly number[] = [BRUSH_END + 4, BRUSH_END + 8.6, BRUSH_END + 13.2];
export const ROOF_LIFT = 2.9;
const ROOF_CYCLE = 3.5;
const ROOF_UP_SECONDS = 1.5;
const ROOF_MOVE = 0.45;
const ROOF_END = ROOF_BRUSHES[2]! + 4;

function getRoofSeconds(brush: number, courseTime: number): number {
  return wrap(courseTime + brush * 1.9, ROOF_CYCLE);
}

/** How far such a brush is up, from 0 to 1. */
export function getRoofShare(brush: number, courseTime: number): number {
  const seconds = getRoofSeconds(brush, courseTime);
  return smoothStep(0, ROOF_MOVE, seconds) * (1 - smoothStep(ROOF_UP_SECONDS, ROOF_UP_SECONDS + ROOF_MOVE, seconds));
}

/** Seconds until it comes down again, 0 while nobody fits below it. */
export function getRoofRest(brush: number, courseTime: number): number {
  const seconds = getRoofSeconds(brush, courseTime);
  return seconds < ROOF_MOVE * 0.7 ? 0 : Math.max(0, ROOF_UP_SECONDS + ROOF_MOVE * 0.35 - seconds);
}

// ---------------------------------------------------------------- Entenbecken

/** Rubber ducks swim across a pool of foam, every lane in another direction. */
export const DUCK_RADIUS = 1.6;
const DUCK_HALF_HEIGHT = 0.5;
const DUCK_LANES = 3;
const DUCKS_PER_LANE = 5;
export const DUCK_COUNT = DUCK_LANES * DUCKS_PER_LANE;
const DUCK_SPACING = 5.2;
const LANE_WIDTH = 4.1;
export const POOL_START = ROOF_END;
export const POOL_END = POOL_START + LANE_WIDTH * DUCK_LANES + 0.9;
/** From where to where they swim. Beyond, they are in their houses. */
export const DUCK_REACH = (DUCKS_PER_LANE * DUCK_SPACING) / 2;

export function getDuckLane(duck: number): number {
  return Math.floor(duck / DUCKS_PER_LANE);
}

export function getLaneDistance(lane: number): number {
  return POOL_START + 0.45 + (lane + 0.5) * LANE_WIDTH;
}

export function getLaneSpeed(lane: number): number {
  return (lane % 2 ? -1 : 1) * (1.9 + lane * 0.25);
}

export function getDuckX(duck: number, courseTime: number): number {
  const lane = getDuckLane(duck);
  return wrap((duck % DUCKS_PER_LANE) * DUCK_SPACING + lane * 1.7 + courseTime * getLaneSpeed(lane), DUCK_REACH * 2) - DUCK_REACH;
}

/** Every now and then a duck dives. First it shakes, then it is gone for a moment. */
const DIVE_CYCLE = 6.4;
const DIVE_WARNING = 0.9;
const DIVE_SECONDS = 1.5;
const DIVE_DEPTH = 2.6;

function getDiveSeconds(duck: number, courseTime: number): number {
  return wrap(courseTime + hashNumber(duck * 5 + 2) * DIVE_CYCLE, DIVE_CYCLE) - DIVE_CYCLE + DIVE_WARNING + DIVE_SECONDS;
}

/** From 0 to 1 while a duck shakes, because it is about to dive. */
export function getDuckShake(duck: number, courseTime: number): number {
  const seconds = getDiveSeconds(duck, courseTime);
  return seconds > 0 && seconds < DIVE_WARNING ? seconds / DIVE_WARNING : 0;
}

/** Seconds until a duck dives, 0 while it is below the foam. */
export function getDuckRest(duck: number, courseTime: number): number {
  const seconds = getDiveSeconds(duck, courseTime);
  return seconds < DIVE_WARNING ? DIVE_WARNING - seconds : 0;
}

function getDuckHeight(duck: number, courseTime: number): number {
  const seconds = getDiveSeconds(duck, courseTime) - DIVE_WARNING;
  const dive = smoothStep(0, 0.4, seconds) * (1 - smoothStep(DIVE_SECONDS - 0.4, DIVE_SECONDS, seconds));
  return GROUND - 0.12 + Math.sin(courseTime * 1.9 + duck * 1.3) * 0.08 - DIVE_DEPTH * dive;
}

// ---------------------------------------------------------------- Spülgang

/** Jets of water from the side. They sweep everybody away who is in front of them. */
export interface Jet {
  distance: number;
  /** Where the water flows to. */
  side: 1 | -1;
  phase: number;
}
export const JET_START = POOL_END + PLATFORM_LENGTH;
const JET_PITCH = 4.6;
export const JET_HALF_WIDTH = 1.25;
const JET_SPEED = 12.5;
const JET_CYCLE = 2.9;
/** First it only drips. */
export const JET_WARNING = 0.5;
const JET_ON_SECONDS = 1.35;
/** The floor between the jets is wet, so nobody stops on the spot. */
const JET_GRIP = 0.34;
export const JETS: readonly Jet[] = Array.from({ length: 4 }, (_, jet) => ({ distance: JET_START + (jet + 0.5) * JET_PITCH, side: jet % 2 ? -1 : 1, phase: jet * 1.15 }));
export const JET_END = JET_START + JETS.length * JET_PITCH;

function getJetSeconds({ phase }: Jet, courseTime: number): number {
  return wrap(courseTime + phase, JET_CYCLE);
}

/** How strongly the water flows, from 0 to 1. */
export function getJetStrength(jet: Jet, courseTime: number): number {
  const seconds = getJetSeconds(jet, courseTime) - JET_WARNING;
  return smoothStep(0, 0.15, seconds) * (1 - smoothStep(JET_ON_SECONDS, JET_ON_SECONDS + 0.2, seconds));
}

export function isJetDripping(jet: Jet, courseTime: number): boolean {
  return getJetSeconds(jet, courseTime) < JET_WARNING;
}

/** Seconds until the water comes, 0 while it flows. */
export function getJetRest(jet: Jet, courseTime: number): number {
  const seconds = getJetSeconds(jet, courseTime);
  if (seconds < JET_WARNING) return JET_WARNING - seconds;
  return seconds < JET_WARNING + JET_ON_SECONDS + 0.2 ? 0 : JET_CYCLE + JET_WARNING - seconds;
}

function getWind(point: Vec3, courseTime: number): { x: number; z: number } {
  for (const jet of JETS) {
    if (Math.abs(point.z + jet.distance) > JET_HALF_WIDTH || point.y > GROUND + 2.6 || courseTime < 0) continue;
    return { x: jet.side * JET_SPEED * getJetStrength(jet, courseTime), z: 0 };
  }
  return { x: 0, z: 0 };
}

// ---------------------------------------------------------------- Schaumberg

/** Soap again, but upwards, and balls of foam come down. */
export const HILL_START = JET_END + PLATFORM_LENGTH;
export const HILL_LENGTH = 24;
export const HILL_END = HILL_START + HILL_LENGTH;
const HILL_RISE = 2.8;
const HILL_ANGLE = Math.atan2(HILL_RISE, HILL_LENGTH);
/** Better than on the way down, or nobody would ever get up. */
const HILL_GRIP = 0.45;
export const SUMMIT = GROUND + HILL_RISE;
export const FOAM_RADIUS = 0.72;
/** Every third ball has grown so large that nobody jumps over it. */
const LARGE_FOAM = 1.15;
export function getFoamRadius(ball: number): number {
  return ball % 3 === 2 ? LARGE_FOAM : FOAM_RADIUS;
}
export const FOAM_COUNT = 12;
export const FOAM_SPEED = 6.8;
const FOAM_CYCLE = 5.4;

/** Where a ball of foam is, or `null` while there is none. Every time it comes down in another place. */
export function getFoam(ball: number, courseTime: number): { x: number; distance: number } | null {
  const time = courseTime + (ball / FOAM_COUNT) * FOAM_CYCLE;
  const way = wrap(time, FOAM_CYCLE) * FOAM_SPEED;
  if (way > HILL_LENGTH + 0.6 || courseTime < 0) return null;
  const x = (hashNumber(ball * 31 + Math.floor(time / FOAM_CYCLE) * 7) - 0.5) * (WIDTH - getFoamRadius(ball) * 2 - 0.6);
  return { x, distance: HILL_END - way };
}

export const FINISH_DISTANCE = HILL_END + 1.5;
export const COURSE_END = FINISH_DISTANCE + 15;

// ---------------------------------------------------------------- Level

export const CHECKPOINTS: readonly Checkpoint[] = [
  { distance: 0, height: 0, name: 'Einfahrt' },
  { distance: SOAP_END + 2.6, height: GROUND, name: 'Eingeseift' },
  { distance: BRUSH_END + 2.6, height: GROUND, name: 'Durch die Bürsten' },
  { distance: POOL_END + 2.6, height: GROUND, name: 'Über die Enten' },
  { distance: JET_END + 2.6, height: GROUND, name: 'Durchgespült' },
];

const SECTIONS: readonly Section[] = [
  { from: SOAP_START, to: SOAP_END, name: 'Einseifer', hint: 'Früh lenken, auf Seife bremst niemand' },
  { from: BRUSH_START, to: BRUSH_END, name: 'Bürstenwald', hint: 'Zwischen den Bürsten durch' },
  { from: BRUSH_END + 1, to: ROOF_END, name: 'Walzen', hint: 'Drunter durch, solange sie oben sind' },
  { from: POOL_START, to: POOL_END, name: 'Entenbecken', hint: 'Wackelt eine Ente, taucht sie gleich ab' },
  { from: JET_START, to: JET_END, name: 'Spülgang', hint: 'Der Boden ist nass, brems früh' },
  { from: HILL_START, to: HILL_END, name: 'Schaumberg', hint: 'Über die kleinen springen, den großen ausweichen' },
];

export function getWashHeight(distance: number): number {
  return -SOAP_DROP * clamp((distance - SOAP_START) / SOAP_LENGTH, 0, 1) + HILL_RISE * clamp((distance - HILL_START) / HILL_LENGTH, 0, 1);
}

const list = new SolidList();
list.addFloor('runway', -15, 5, WIDTH);
list.addFloor('deck', 5, SOAP_START, WIDTH);
for (const side of [-1, 1]) list.addBlock('rail', side * (HALF_WIDTH - 0.3), -3.4, createVector(0.6, 0.9, 22));
list.addBlock('rail', 0, -14.7, createVector(WIDTH, 0.9, 0.6));
const barrierPose = { position: createVector(0, 0.8, 0), rotation: NO_ROTATION };
list.add({ look: 'barrier', shape: { kind: 'box', half: createVector(HALF_WIDTH - 0.6, 0.8, 0.25) }, getPose: (courseTime) => (courseTime < 0 ? barrierPose : null) });

// The slope sinks into the floor a little at both ends, so that nobody trips.
const slopeRotation = rotateAroundX(-SOAP_ANGLE);
const slopeMiddle = createVector(0, -SOAP_DROP / 2 - 0.6 * Math.cos(SOAP_ANGLE), -(SOAP_START + SOAP_LENGTH / 2) + 0.6 * Math.sin(SOAP_ANGLE));
list.addStatic('soap', { kind: 'box', half: createVector(HALF_WIDTH, 0.6, Math.hypot(SOAP_LENGTH, SOAP_DROP) / 2 + 0.05) }, slopeMiddle, { grip: SOAP_GRIP }, slopeRotation);
for (let sponge = 0; sponge < SPONGE_COUNT; sponge++) {
  const distance = getSpongeDistance(sponge);
  list.add({
    look: 'sponge', shape: { kind: 'box', half: SPONGE_HALF }, moves: true, bounce: 5.5, variant: sponge,
    getPose: (courseTime) => ({ position: createVector(getSpongeX(sponge, courseTime), getWashHeight(distance) + SPONGE_HALF.y - 0.08, -distance), rotation: slopeRotation }),
  });
}
list.addFloor('checkpoint', SOAP_END, BRUSH_START, WIDTH, {}, 0, GROUND);
for (const side of [-1, 1]) list.addBlock('rail', side * (HALF_WIDTH - 0.3), SOAP_END + PLATFORM_LENGTH / 2, createVector(0.6, 0.9, PLATFORM_LENGTH), GROUND);

list.addFloor('deck', BRUSH_START, BRUSH_END, WIDTH, {}, 0, GROUND);
for (let brush = 0; brush < BRUSH_COUNT; brush++) {
  const distance = getBrushDistance(brush);
  list.add({
    look: 'brush', shape: { kind: 'cylinder', radius: BRUSH_RADIUS, halfHeight: BRUSH_HEIGHT / 2 }, moves: true, knock: 2.4, bounce: 4, variant: brush,
    getPose: (courseTime) => ({ position: createVector(getBrushX(brush, courseTime), GROUND + BRUSH_HEIGHT / 2, -distance), rotation: NO_ROTATION }),
  });
}

list.addFloor('checkpoint', BRUSH_END, POOL_START, WIDTH, {}, 0, GROUND);
const lying = rotateAroundZ(Math.PI / 2);
ROOF_BRUSHES.forEach((distance, brush) => list.add({
  look: 'roofbrush', shape: { kind: 'cylinder', radius: ROOF_RADIUS, halfHeight: HALF_WIDTH }, moves: true, bounce: 6, variant: brush,
  getPose: (courseTime) => ({ position: createVector(0, GROUND + ROOF_RADIUS + ROOF_LIFT * getRoofShare(brush, courseTime), -distance), rotation: lying }),
}));

for (let duck = 0; duck < DUCK_COUNT; duck++) {
  const distance = getLaneDistance(getDuckLane(duck));
  list.add({
    look: 'duck', shape: { kind: 'cylinder', radius: DUCK_RADIUS, halfHeight: DUCK_HALF_HEIGHT }, moves: true, variant: duck,
    getPose: (courseTime) => ({ position: createVector(getDuckX(duck, courseTime), getDuckHeight(duck, courseTime) - DUCK_HALF_HEIGHT, -distance), rotation: NO_ROTATION }),
  });
}

list.addFloor('checkpoint', POOL_END, JET_START, WIDTH, {}, 0, GROUND);
list.addFloor('deck', JET_START, JET_END, WIDTH, { grip: JET_GRIP }, 0, GROUND);
list.addFloor('checkpoint', JET_END, HILL_START, WIDTH, {}, 0, GROUND);

const hillRotation = rotateAroundX(HILL_ANGLE);
const hillMiddle = createVector(0, GROUND + HILL_RISE / 2 - 0.6 * Math.cos(HILL_ANGLE), -(HILL_START + HILL_LENGTH / 2) - 0.6 * Math.sin(HILL_ANGLE));
list.addStatic('soap', { kind: 'box', half: createVector(HALF_WIDTH, 0.6, Math.hypot(HILL_LENGTH, HILL_RISE) / 2 + 0.05) }, hillMiddle, { grip: HILL_GRIP }, hillRotation);
for (let ball = 0; ball < FOAM_COUNT; ball++) {
  list.add({
    look: 'foam', shape: { kind: 'cylinder', radius: getFoamRadius(ball), halfHeight: getFoamRadius(ball) }, moves: true, knock: 1.8, variant: ball,
    getPose(courseTime) {
      const foam = getFoam(ball, courseTime);
      return foam && { position: createVector(foam.x, getWashHeight(foam.distance) + getFoamRadius(ball), -foam.distance), rotation: NO_ROTATION };
    },
  });
}
list.addFloor('finish', HILL_END, COURSE_END, WIDTH, {}, 0, SUMMIT);
for (const side of [-1, 1]) list.addBlock('rail', side * (HALF_WIDTH - 0.3), (HILL_END + COURSE_END) / 2, createVector(0.6, 0.9, COURSE_END - HILL_END), SUMMIT);
list.addBlock('rail', 0, COURSE_END - 0.3, createVector(WIDTH, 0.9, 0.6), SUMMIT);

const START_COLUMNS = 10;
function getSpawn(checkpointIndex: number, place: number): Vec3 {
  if (checkpointIndex === 0) return createVector(((place % START_COLUMNS) - (START_COLUMNS - 1) / 2) * 1.35, 0, 1.5 + (Math.floor(place / START_COLUMNS) % 10) * 1.25);
  const { distance, height } = CHECKPOINTS[checkpointIndex]!;
  return createVector((hashNumber(place * 13 + checkpointIndex) - 0.5) * (WIDTH - 5), height, -(distance - 1 + hashNumber(place * 7) * 1.6));
}

const createState = (seed: number, groupSize: number): LevelState => createLevelState(seed, groupSize);

const WASH_COURSE: Course = { sections: SECTIONS, startLine: 0, finishDistance: FINISH_DISTANCE, getHeight: getWashHeight };
const REST_COLUMNS = 11;
const FALL_DEPTH = 6.5;

export const WASH_LEVEL: Level = {
  id: 'wash',
  name: 'Waschstraße',
  task: 'Rutsch, schlüpf und spring durch die Waschanlage',
  hint: '',
  goal: 'arrive',
  seconds: 68,
  checkpoints: CHECKPOINTS,
  slide: SLIDE,
  course: WASH_COURSE,
  viewReach: 0,
  viewPitch: 0.36,
  touchables: [],
  solids: list.solids,
  createState,
  getSpawn,
  getFallHeight: (_, checkpointIndex) => (checkpointIndex === 0 ? GROUND : CHECKPOINTS[checkpointIndex]!.height) - FALL_DEPTH,
  getComeback: getSpawn,
  getRestPlace: (order) => createVector(((order % REST_COLUMNS) - (REST_COLUMNS - 1) / 2) * 1.2, SUMMIT, -(FINISH_DISTANCE + 4 + (Math.floor(order / REST_COLUMNS) % 8) * 1.15)),
  getFacing: () => 0,
  findSolidsNear: sortByDistance(list.solids, createState(1, 2)),
  getWind,
};
