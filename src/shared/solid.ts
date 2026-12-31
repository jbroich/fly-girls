import { NO_ROTATION, createVector } from './math.ts';
import type { Pose, Quaternion, Vec3 } from './math.ts';
import type { LevelState } from './level.ts';

/* The pieces every level is made of. Physics, bots and picture all use the same ones. */

export type Shape =
  | { kind: 'box'; half: Vec3 }
  /** `stretch` makes it longer along its z axis, for floors in the shape of an egg. */
  | { kind: 'cylinder'; radius: number; halfHeight: number; stretch?: number };

export type SolidLook =
  | 'runway' | 'deck' | 'checkpoint' | 'finish' | 'rail' | 'barrier'
  | 'propeller' | 'hub' | 'belt' | 'suitcase' | 'hatch'
  | 'cushion' | 'bridge' | 'beam' | 'windbreak' | 'ramp' | 'tyre' | 'post' | 'spring' | 'mailbag'
  | 'wall' | 'door' | 'stamp' | 'raft' | 'lawn' | 'hedge'
  | 'disc' | 'piston' | 'rotor' | 'tower' | 'roller' | 'bumper' | 'tile' | 'crate'
  | 'cabinet' | 'drawer' | 'marble' | 'record' | 'arm' | 'lift' | 'glove'
  | 'plaza' | 'carousel' | 'balcony' | 'turnstile' | 'buoy' | 'lantern'
  | 'soap' | 'sponge' | 'brush' | 'roofbrush' | 'duck' | 'foam'
  | 'table' | 'tablewall' | 'popbumper' | 'sling' | 'flipper' | 'steelball'
  | 'clockface' | 'clockrim' | 'clockhub' | 'clockhand' | 'cog' | 'bell'
  | 'dancetile' | 'snakehead' | 'snakebody';

export interface Solid {
  index: number;
  look: SolidLook;
  shape: Shape;
  /** Distance from the center that surely contains the whole shape. */
  reach: number;
  moves: boolean;
  /** Speed of the surface along the x axis, for conveyor belts. */
  beltSpeed: number;
  /** The same along the z axis, for belts that get faster in the course of a round. */
  getDrift: ((courseTime: number) => number) | null;
  /** How well feet hold on it, from 0 to 1. Less on something slippery. */
  grip: number;
  /** How hard it throws a pilot it runs into. 0 only pushes. */
  knock: number;
  /** Throws up whoever steps on it, and forward if `forward` is not 0. */
  launch: { up: number; forward: number } | null;
  /** Pushes back whoever runs against it, in meters per second. */
  bounce: number;
  /** Its number among the things of a level that react to a touch, or -1. */
  touchable: number;
  /** Variant for the look, for example the color of a suitcase. */
  variant: number;
  /** Where it is, or `null` while it is not there. */
  getPose(courseTime: number, state: LevelState): Pose | null;
}

export class SolidList {
  readonly solids: Solid[] = [];

  add(solid: Partial<Solid> & Pick<Solid, 'look' | 'shape' | 'getPose'>): void {
    const { shape } = solid;
    const reach = shape.kind === 'box'
      ? Math.hypot(shape.half.x, shape.half.y, shape.half.z)
      : Math.hypot(shape.radius * Math.max(1, shape.stretch ?? 1), shape.halfHeight);
    this.solids.push({ moves: false, beltSpeed: 0, getDrift: null, grip: 1, knock: 0, launch: null, bounce: 0, touchable: -1, variant: 0, ...solid, reach, index: this.solids.length });
  }

  addStatic(look: SolidLook, shape: Shape, position: Vec3, extra: Partial<Solid> = {}, rotation: Quaternion = NO_ROTATION): void {
    const pose: Pose = { position, rotation };
    this.add({ look, shape, getPose: () => pose, ...extra });
  }

  /** A floor along the course whose top is at `top`. */
  addFloor(look: SolidLook, from: number, to: number, width: number, extra: Partial<Solid> = {}, x = 0, top = 0): void {
    this.addSlab(look, x, -(from + to) / 2, width, to - from, extra, top);
  }

  /** A floor around a point. */
  addSlab(look: SolidLook, x: number, z: number, width: number, depth: number, extra: Partial<Solid> = {}, top = 0): void {
    this.addStatic(look, { kind: 'box', half: createVector(width / 2, 0.6, depth / 2) }, createVector(x, top - 0.6, z), extra);
  }

  addBlock(look: SolidLook, x: number, distance: number, size: Vec3, bottom = 0, extra: Partial<Solid> = {}): void {
    this.addStatic(look, { kind: 'box', half: createVector(size.x / 2, size.y / 2, size.z / 2) }, createVector(x, bottom + size.y / 2, -distance), extra);
  }
}
