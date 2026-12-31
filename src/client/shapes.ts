import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { PALETTE } from './palette.ts';

/** Roughness, clear coat, metal and how much light shines through, each from 0 to 1. */
export const FINISHES = {
  lacquer: [0.44, 1, 0, 0],
  leather: [0.5, 0.55, 0, 0],
  cloth: [0.8, 0.12, 0, 0.18],
  skin: [0.55, 0.3, 0, 0.22],
  metal: [0.24, 0.5, 0.75, 0.06],
  glass: [0.06, 1, 0, 0.35],
  rubber: [0.62, 0.35, 0, 0],
  fluff: [1, 0, 0, 0.5],
  grass: [0.92, 0.06, 0, 0.12],
} as const;

export type Finish = keyof typeof FINISHES;

/** What a color is made of, unless a part says otherwise. */
const FINISH_OF_COLOR = new Map<string, Finish>([
  [PALETTE.wood, 'leather'], [PALETTE.rubber, 'rubber'], [PALETTE.steel, 'metal'],
]);

/** Colors the whole geometry, so that many parts can share one material and one draw call. */
export function paint(geometry: THREE.BufferGeometry, color: string, finish: Finish = FINISH_OF_COLOR.get(color) ?? 'lacquer'): THREE.BufferGeometry {
  const painted = geometry.index ? geometry.toNonIndexed() : geometry;
  painted.deleteAttribute('uv');
  const { r, g, b } = new THREE.Color(color);
  const count = painted.getAttribute('position').count;
  const colors = new Float32Array(count * 3);
  const finishes = new Uint8Array(count * 4);
  const shares = FINISHES[finish].map((share) => share * 255);
  for (let vertex = 0; vertex < count; vertex++) {
    colors.set([r, g, b], vertex * 3);
    finishes.set(shares, vertex * 4);
  }
  painted.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  painted.setAttribute('finish', new THREE.BufferAttribute(finishes, 4, true));
  return painted;
}

export interface Placement {
  at?: [number, number, number];
  turn?: [number, number, number];
  scale?: [number, number, number];
  finish?: Finish;
}

export function place(geometry: THREE.BufferGeometry, { at = [0, 0, 0], turn = [0, 0, 0], scale = [1, 1, 1] }: Placement): THREE.BufferGeometry {
  geometry.applyMatrix4(new THREE.Matrix4().compose(
    new THREE.Vector3(...at), new THREE.Quaternion().setFromEuler(new THREE.Euler(...turn)), new THREE.Vector3(...scale),
  ));
  return geometry;
}

/** 1 for the full shape, less for one that is only seen from far away. */
let fineness = 1;
/** Whether tiny parts and soft edges are worth it. */
let isFar = false;
const TINY_RADIUS = 0.05;

/** Whatever is built inside has fewer corners, and tiny parts are left out. */
export function buildCoarse<Result>(share: number, build: () => Result, isSeenFromFar = true): Result {
  const before = [fineness, isFar] as const;
  [fineness, isFar] = [share, isSeenFromFar && share < 1];
  try {
    return build();
  } finally {
    [fineness, isFar] = before;
  }
}

/** For small things of which there are many: complete, but with few corners. */
export const buildSimple = <Result>(build: () => Result): Result => buildCoarse(0.55, build, false);

/** Details that nobody could see from far away. */
export const buildUpClose = (build: () => THREE.BufferGeometry[]): THREE.BufferGeometry[] => (isFar ? [] : buildSimple(build));

/** Number of corners for the current fineness, but never fewer than `least`. */
const cut = (count: number, least: number): number => Math.max(least, Math.round(count * fineness));

export function join(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const isBigEnough = (part: THREE.BufferGeometry): boolean => {
    part.computeBoundingSphere();
    return part.boundingSphere!.radius > TINY_RADIUS;
  };
  return mergeGeometries(isFar ? parts.filter(isBigEnough) : parts)!;
}

export const ball = (radius: number, color: string, placement: Placement = {}, detail = 18): THREE.BufferGeometry =>
  paint(place(new THREE.SphereGeometry(radius, cut(detail, 6), cut(detail * 0.7, 4)), placement), color, placement.finish);

/** The upper part of a ball, open below. `opening` is the angle from the top to its edge. */
export const dome = (radius: number, opening: number, color: string, placement: Placement = {}, detail = 26): THREE.BufferGeometry =>
  paint(place(new THREE.SphereGeometry(radius, cut(detail, 8), cut(detail * 0.6, 4), 0, Math.PI * 2, 0, opening), placement), color, placement.finish);

export const pill = (radius: number, length: number, color: string, placement: Placement = {}): THREE.BufferGeometry =>
  paint(place(new THREE.CapsuleGeometry(radius, length, cut(5, 2), cut(12, 5)), placement), color, placement.finish);

export const ring = (radius: number, thickness: number, color: string, placement: Placement = {}, arc = Math.PI * 2): THREE.BufferGeometry =>
  paint(place(new THREE.TorusGeometry(radius, thickness, cut(10, 4), cut(26, 8), arc), placement), color, placement.finish);

export const tube = (top: number, bottom: number, height: number, color: string, placement: Placement = {}, segments = 20): THREE.BufferGeometry =>
  paint(place(new THREE.CylinderGeometry(top, bottom, height, cut(segments, 6)), placement), color, placement.finish);

/** A box with soft edges. */
export const block = (width: number, height: number, depth: number, softness: number, color: string, placement: Placement = {}, corners = 3): THREE.BufferGeometry =>
  paint(place(isFar ? new THREE.BoxGeometry(width, height, depth) : new RoundedBoxGeometry(width, height, depth, cut(corners, 1), softness), placement), color, placement.finish);

/** A shape around the y axis: `getPoint` places the corners of a net, `getColor` paints whole patches of it, so that stripes have sharp edges. */
export function wrap(columns: number, rows: number, getPoint: (column: number, row: number) => THREE.Vector3, getColor: (column: number, row: number) => string, finish: Finish = 'lacquer'): THREE.BufferGeometry {
  const points: THREE.Vector3[] = [];
  const corners: number[] = [];
  for (let row = 0; row <= rows; row++) for (let column = 0; column < columns; column++) points.push(getPoint(column, row));
  for (let row = 0; row < rows; row++) {
    for (let column = 0; column < columns; column++) {
      const [left, right] = [row * columns + column, row * columns + ((column + 1) % columns)];
      corners.push(left, right, left + columns, right, right + columns, left + columns);
    }
  }
  const net = new THREE.BufferGeometry().setFromPoints(points).setIndex(corners);
  net.computeVertexNormals();
  const wrapped = paint(net, '#ffffff', finish);
  const colors = wrapped.getAttribute('color');
  const color = new THREE.Color();
  for (let vertex = 0; vertex < colors.count; vertex++) {
    const patch = Math.floor(vertex / 6);
    color.set(getColor(patch % columns, Math.floor(patch / columns)));
    colors.setXYZ(vertex, color.r, color.g, color.b);
  }
  return wrapped;
}
