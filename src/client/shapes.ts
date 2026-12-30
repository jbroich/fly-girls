import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';
import { PALETTE } from './palette.ts';

/** Roughness, clear coat, metal and how much light shines through, each from 0 to 1. */
const FINISHES = {
  lacquer: [0.44, 1, 0, 0],
  leather: [0.5, 0.55, 0, 0],
  cloth: [0.8, 0.12, 0, 0.18],
  skin: [0.55, 0.3, 0, 0.22],
  metal: [0.24, 0.5, 0.75, 0.06],
  glass: [0.06, 1, 0, 0.35],
  rubber: [0.62, 0.35, 0, 0],
  matte: [0.95, 0, 0, 0],
  grass: [1, 0, 0, 0.42],
  fluff: [1, 0, 0, 0.5],
} as const;

export type Finish = keyof typeof FINISHES;

/** What a color is made of, unless a part says otherwise. */
const FINISH_OF_COLOR = new Map<string, Finish>([
  [PALETTE.grass, 'grass'], [PALETTE.earth, 'matte'], [PALETTE.wood, 'leather'], [PALETTE.rubber, 'rubber'], [PALETTE.steel, 'metal'],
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
const TINY_RADIUS = 0.05;

/** Whatever is built inside has fewer corners, and tiny parts are left out. */
export function buildCoarse<Result>(share: number, build: () => Result): Result {
  fineness = share;
  try {
    return build();
  } finally {
    fineness = 1;
  }
}

/** Number of corners for the current fineness, but never fewer than `least`. */
const cut = (count: number, least: number): number => Math.max(least, Math.round(count * fineness));

export function join(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  const isBigEnough = (part: THREE.BufferGeometry): boolean => {
    part.computeBoundingSphere();
    return part.boundingSphere!.radius > TINY_RADIUS;
  };
  return mergeGeometries(fineness < 1 ? parts.filter(isBigEnough) : parts)!;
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
  paint(place(fineness < 1 ? new THREE.BoxGeometry(width, height, depth) : new RoundedBoxGeometry(width, height, depth, corners, softness), placement), color, placement.finish);

/** An island that floats: a soft green top that hangs over the edge, and below it earth and rock in layers. */
export function createIsland(width: number, depth: number, height: number, seed: number, { at = [0, 0, 0] }: Placement = {}): THREE.BufferGeometry {
  const getBump = (angle: number, down: number): number =>
    Math.sin(angle * 3 + seed) * 0.45 + Math.sin(angle * 5 - seed * 2 + down * 4) * 0.3 + Math.sin(angle * 9 + seed * 3 - down * 7) * 0.25;
  const shape = (geometry: THREE.BufferGeometry, move: (point: THREE.Vector3) => void): THREE.BufferGeometry => {
    const position = geometry.getAttribute('position');
    const point = new THREE.Vector3();
    for (let vertex = 0; vertex < position.count; vertex++) {
      move(point.fromBufferAttribute(position, vertex));
      position.setXYZ(vertex, point.x, point.y, point.z);
    }
    geometry.computeVertexNormals();
    return geometry;
  };
  const tint = (geometry: THREE.BufferGeometry, getTint: (point: THREE.Vector3) => THREE.Color): THREE.BufferGeometry => {
    const position = geometry.getAttribute('position');
    const colors = geometry.getAttribute('color');
    const point = new THREE.Vector3();
    for (let vertex = 0; vertex < position.count; vertex++) {
      const color = getTint(point.fromBufferAttribute(position, vertex));
      colors.setXYZ(vertex, color.r, color.g, color.b);
    }
    return geometry;
  };
  const rock = shape(new THREE.CylinderGeometry(1, 1, 1, 36, 12), (point) => {
    const down = 0.5 - point.y;
    const angle = Math.atan2(point.z, point.x);
    // Every layer sticks out a little below its upper edge.
    const layer = (down * 5 + seed) % 1;
    const radius = 0.94 * (1 - down) ** 0.72 * (1 + getBump(angle, down) * 0.13) + 0.035 * layer * (1 - down) + 0.02;
    const reach = Math.hypot(point.x, point.z);
    point.set(Math.cos(angle) * radius * reach, -down * (1 + Math.sin(angle * 2 + seed) * 0.05), Math.sin(angle) * radius * reach);
  });
  const [light, middle, dark] = ['#d59a63', '#b0693f', '#6f4654'].map((color) => new THREE.Color(color)) as [THREE.Color, THREE.Color, THREE.Color];
  const painted = tint(paint(rock, PALETTE.earth, 'matte'), ({ y }) => {
    const color = y > -0.4 ? light.clone().lerp(middle, -y / 0.4) : middle.clone().lerp(dark, (-y - 0.4) / 0.6);
    return color.multiplyScalar(((-y * 5 + seed) % 1) > 0.5 ? 1.08 : 0.94);
  });
  const grass = shape(new THREE.SphereGeometry(1, 40, 14), (point) => {
    const angle = Math.atan2(point.z, point.x);
    const reach = Math.hypot(point.x, point.z);
    const swell = 1 + getBump(angle, 0) * 0.07 * reach;
    point.set(point.x * swell * 1.03, point.y > 0 ? point.y : point.y * (1.5 + Math.sin(angle * 11 + seed) * 0.55 + Math.sin(angle * 7) * 0.3), point.z * swell * 1.03);
  });
  const [meadow, edge] = ['#7fd355', '#3f9a48'].map((color) => new THREE.Color(color)) as [THREE.Color, THREE.Color];
  const thickness = 0.55 + Math.min(width, depth) * 0.045;
  return join([
    place(painted, { scale: [width, height, depth], at: [at[0], at[1] - thickness * 0.75, at[2]] }),
    place(tint(paint(grass, PALETTE.grass), ({ y }) => meadow.clone().lerp(edge, THREE.MathUtils.clamp(0.35 - y * 0.8, 0, 1))), { scale: [width, thickness, depth], at: [at[0], at[1] - thickness * 0.4, at[2]] }),
  ]);
}
