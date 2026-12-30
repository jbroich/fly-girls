import { createVector, hashNumber, rotateAroundX, rotateAroundY, smoothStep } from '../math.ts';
import type { Vec3 } from '../math.ts';
import { createLevelState } from '../level.ts';
import type { Level, LevelState, Parcel } from '../level.ts';
import { SolidList } from '../solid.ts';
import type { Shape, Solid } from '../solid.ts';

/*
 * "Abendpost": a small town on islands at sunset. Parcels lie around the lighthouse in the middle, and
 * its beam shows which of the four mailboxes is open. Whoever delivers most wins. Nobody has to fetch
 * her own parcel: a shove makes every carrier drop hers.
 */

export const SQUARE_HALF = 6.8;
/** From the edge of the square to the island with the mailbox. */
export const ARM_END = 14.8;
export const PIER_END = 20.4;
export const PIER_HALF_WIDTH = 4;
export const MAILBOX_RADIUS = 19.2;
/** Close enough to put a parcel in. */
export const DELIVERY_REACH = 2.1;
export const LIGHTHOUSE_RADIUS = 1.5;
const MAILBOX_SECONDS = 13;
/** The beam already turns to the next mailbox before the open one closes. */
export const BEAM_LEAD = 3;
const PARCEL_RING = 4.5;
export const SLOT_COUNT = 14;

/** The arms of the town: to the north, east, south and west. */
export const ARMS: readonly { x: number; z: number }[] = [{ x: 0, z: -1 }, { x: 1, z: 0 }, { x: 0, z: 1 }, { x: -1, z: 0 }];
export const ARM_NAMES = ['Paketbänder', 'Trommeln', 'Windrad', 'Balken'] as const;

/** A place in the world from its way out along an arm and its way to the right of it. */
export function placeOnArm(arm: number, way: number, aside = 0, y = 0): Vec3 {
  const { x, z } = ARMS[arm]!;
  return createVector(x * way - z * aside, y, z * way + x * aside);
}

/** The arm on which a point lies, or -1 on the square. `way` and `aside` are its coordinates there. */
export function findArm(point: { x: number; z: number }): { arm: number; way: number; aside: number } {
  let best = { arm: 0, way: -Infinity, aside: 0 };
  ARMS.forEach((direction, arm) => {
    const way = point.x * direction.x + point.z * direction.z;
    if (way > best.way) best = { arm, way, aside: -point.x * direction.z + point.z * direction.x };
  });
  return best.way > SQUARE_HALF ? best : { ...best, arm: -1 };
}

// ---------------------------------------------------------------- Mailboxes

/** Which mailbox is open. It is never the same one twice in a row. */
export function getOpenMailbox(courseTime: number, state: LevelState): number {
  let mailbox = Math.floor(hashNumber(state.seed) * 4);
  for (let round = 1; round <= Math.max(0, courseTime) / MAILBOX_SECONDS; round++) {
    mailbox = (mailbox + 1 + Math.floor(hashNumber(state.seed + round * 31) * 3)) % 4;
  }
  return mailbox;
}

export function getMailboxSecondsLeft(courseTime: number): number {
  return MAILBOX_SECONDS - (Math.max(0, courseTime) % MAILBOX_SECONDS);
}

export function getMailboxPosition(mailbox: number): Vec3 {
  return placeOnArm(mailbox, MAILBOX_RADIUS);
}

/** Direction of the beam of the lighthouse as an angle around the y axis, 0 points to positive z. */
export function getBeamAngle(courseTime: number, state: LevelState): number {
  const getAngle = (mailbox: number): number => Math.atan2(ARMS[mailbox]!.x, ARMS[mailbox]!.z);
  const from = getAngle(getOpenMailbox(courseTime, state));
  const difference = Math.atan2(Math.sin(getAngle(getOpenMailbox(courseTime + BEAM_LEAD, state)) - from), Math.cos(getAngle(getOpenMailbox(courseTime + BEAM_LEAD, state)) - from));
  return from + difference * smoothStep(BEAM_LEAD, 0.4, getMailboxSecondsLeft(courseTime));
}

// ---------------------------------------------------------------- Parcels

export function getSlot(slot: number): Vec3 {
  const angle = ((slot % SLOT_COUNT) / SLOT_COUNT) * Math.PI * 2 + 0.2;
  return createVector(Math.sin(angle) * PARCEL_RING, 0, Math.cos(angle) * PARCEL_RING);
}

/** Enough that it is worth running, few enough that it is worth stealing. */
export function countParcels(groupSize: number): number {
  return Math.min(SLOT_COUNT, Math.max(2, Math.round(groupSize * 0.55)));
}

export function getParcelWorth(parcel: Parcel): number {
  return parcel.isBig ? 3 : 1;
}

/** How fast somebody runs with what she carries. */
export function getPace(state: LevelState, pilotId: number): number {
  const parcel = state.parcels.find((candidate) => candidate.holder === pilotId);
  return parcel ? (parcel.isBig ? 0.66 : 0.86) : 1;
}

function createState(seed: number, groupSize: number): LevelState {
  const parcels = Array.from({ length: countParcels(groupSize) }, (_, index): Parcel => ({
    id: index, isBig: index % 6 === 5, holder: 0, ...getSlot(Math.round((index * SLOT_COUNT) / countParcels(groupSize))), freeAt: 0,
  }));
  return createLevelState(seed, groupSize, { parcels });
}

// ---------------------------------------------------------------- Solids

export const DRUMS: readonly { way: number; aside: number }[] = [
  { way: 8.4, aside: -1.7 }, { way: 8.4, aside: 1.7 }, { way: 10.8, aside: 0 }, { way: 10.8, aside: 3 }, { way: 10.8, aside: -3 }, { way: 13.2, aside: -1.7 }, { way: 13.2, aside: 1.7 },
];
export const DRUM_ARM = 1;
export const BEAM_ARM = 3;
export const BEAM_ASIDE = 1.9;
export const BAG_WAY = 10.8;
export const BAG_PIVOT = 9.6;
export const BAG_ROPE = 8.1;

export function getBagAngle(courseTime: number): number {
  return 0.6 * Math.sin(courseTime * 1.35);
}

function buildSolids(): readonly Solid[] {
  const list = new SolidList();
  const addOnArm = (look: Solid['look'], arm: number, from: number, to: number, width: number, extra: Partial<Solid> = {}, aside = 0, top = 0): void => {
    const { x, z } = placeOnArm(arm, (from + to) / 2, aside);
    const isAlongX = ARMS[arm]!.x !== 0;
    list.addSlab(look, x, z, isAlongX ? to - from : width, isAlongX ? width : to - from, extra, top);
  };

  list.addSlab('square', 0, 0, SQUARE_HALF * 2, SQUARE_HALF * 2);
  list.addStatic('lighthouse', { kind: 'cylinder', radius: LIGHTHOUSE_RADIUS, halfHeight: 5 }, createVector(0, 5, 0));
  for (let arm = 0; arm < 4; arm++) {
    addOnArm('pier', arm, ARM_END, PIER_END, PIER_HALF_WIDTH * 2, { variant: arm });
    const { x, z } = placeOnArm(arm, MAILBOX_RADIUS);
    list.addStatic('mailbox', { kind: 'cylinder', radius: 0.6, halfHeight: 0.95 }, createVector(x, 0.95, z), { variant: arm });
  }

  // North: two belts that push to different sides
  addOnArm('belt', 0, SQUARE_HALF, 9.6, 6.4, { beltSpeed: 2.3, variant: 0 }, 0, -0.02);
  addOnArm('deck', 0, 9.6, 12, 6.4);
  addOnArm('belt', 0, 12, ARM_END, 6.4, { beltSpeed: -2.7, variant: 1 }, 0, -0.02);

  // East: drums that throw everybody up
  for (const { way, aside } of DRUMS) {
    list.addStatic('drum', { kind: 'cylinder', radius: 1.15, halfHeight: 0.4 }, placeOnArm(DRUM_ARM, way, aside, -0.45), { launch: { up: 9.8, forward: 0 } });
  }

  // South: a bridge with a windmill that lies on its back
  addOnArm('deck', 2, SQUARE_HALF, ARM_END, 5.4);
  const hub = placeOnArm(2, 10.8, 0, 0.6);
  list.addStatic('hub', { kind: 'cylinder', radius: 0.65, halfHeight: 0.6 }, hub);
  for (const blade of [0, 1]) {
    const shape: Shape = { kind: 'box', half: createVector(3.1, 0.2, 0.26) };
    list.add({
      look: 'propeller', shape, moves: true, knock: 6, variant: blade,
      getPose: (courseTime) => ({ position: { ...hub, y: 0.5 }, rotation: rotateAroundY(courseTime * 1.15 + 0.6 * Math.sin(courseTime * 0.7) + (blade * Math.PI) / 2) }),
    });
  }

  // West: two narrow beams and a heavy mailbag that swings across both
  for (const side of [-1, 1]) addOnArm('beam', BEAM_ARM, SQUARE_HALF, ARM_END, 2, {}, side * BEAM_ASIDE);
  list.add({
    look: 'mailbag', shape: { kind: 'cylinder', radius: 0.8, halfHeight: 0.85 }, moves: true, knock: 6,
    getPose: (courseTime) => {
      const angle = getBagAngle(courseTime);
      const { x } = placeOnArm(BEAM_ARM, BAG_WAY);
      return { position: createVector(x, BAG_PIVOT - Math.cos(angle) * BAG_ROPE, Math.sin(angle) * BAG_ROPE), rotation: rotateAroundX(-angle) };
    },
  });
  return list.solids;
}

const solids = buildSolids();

/** Solids by cells of the town. */
const CELL = 4;
const cells = new Map<string, Solid[]>();
for (const solid of solids) {
  const { x, z } = solid.getPose(0, createLevelState())!.position;
  const [halfX, halfZ] = solid.look === 'mailbag' ? [1, 6]
    : solid.shape.kind === 'cylinder' ? [solid.shape.radius, solid.shape.radius]
      : solid.moves ? [solid.reach, solid.reach] : [solid.shape.half.x, solid.shape.half.z];
  const margin = 1.6;
  for (let column = Math.floor((x - halfX - margin) / CELL); column <= Math.floor((x + halfX + margin) / CELL); column++) {
    for (let row = Math.floor((z - halfZ - margin) / CELL); row <= Math.floor((z + halfZ + margin) / CELL); row++) {
      const key = `${column} ${row}`;
      cells.set(key, [...(cells.get(key) ?? []), solid]);
    }
  }
}

function getSpawnPlace(checkpointIndex: number, place: number): { angle: number; radius: number } {
  // Everybody starts at the edge of the square and comes back closer to the middle.
  const isInner = place >= 14;
  return { angle: ((place % 14) / 14 + (isInner ? 0.5 / 14 : 0)) * Math.PI * 2 + checkpointIndex, radius: isInner ? 5.2 : 6.1 };
}

export const EVENING_LEVEL: Level = {
  id: 'evening',
  name: 'Abendpost',
  task: 'Wer bringt die meisten Pakete weg?',
  seconds: 100,
  fallHeight: -9,
  checkpoints: [{ distance: 0, height: 0, name: 'Postplatz' }],
  slide: 0,
  isKnockout: false,
  solids,
  createState,
  getSpawn(checkpointIndex, place) {
    const { angle, radius } = getSpawnPlace(checkpointIndex, place);
    return createVector(Math.sin(angle) * radius, 0, Math.cos(angle) * radius);
  },
  getFacing: (place) => getSpawnPlace(0, place).angle,
  findSolidsNear: (point) => cells.get(`${Math.floor(point.x / CELL)} ${Math.floor(point.z / CELL)}`) ?? [],
  getWind: () => ({ x: 0, z: 0 }),
};
