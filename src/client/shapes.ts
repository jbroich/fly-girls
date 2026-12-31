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
  const [roughness, coat, metal, shine] = FINISHES[finish].map((share) => share * 255) as [number, number, number, number];
  for (let vertex = 0; vertex < count; vertex++) {
    [colors[vertex * 3], colors[vertex * 3 + 1], colors[vertex * 3 + 2]] = [r, g, b];
    [finishes[vertex * 4], finishes[vertex * 4 + 1], finishes[vertex * 4 + 2], finishes[vertex * 4 + 3]] = [roughness, coat, metal, shine];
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

const templates = new Map<string, THREE.BufferGeometry>();
const MOST_TEMPLATES = 600;

/** The same bolt, lamp or board is needed again and again. A copy is made much faster than a new one. */
function createPart(kind: string, sizes: readonly number[], color: string, placement: Placement, build: () => THREE.BufferGeometry): THREE.BufferGeometry {
  const key = `${kind} ${sizes.join(' ')} ${color} ${placement.finish ?? ''}`;
  let template = templates.get(key);
  if (!template) {
    if (templates.size >= MOST_TEMPLATES) templates.clear();
    template = paint(build(), color, placement.finish);
    templates.set(key, template);
  }
  return place(template.clone(), placement);
}

const shared = new Map<string, THREE.BufferGeometry>();

/** Whole things that look the same in every level are only built for the first one. Nobody may change them afterwards. */
export function buildOnce(name: string, build: () => THREE.BufferGeometry): THREE.BufferGeometry {
  const geometry = shared.get(name) ?? build();
  shared.set(name, geometry);
  return geometry;
}

export function ball(radius: number, color: string, placement: Placement = {}, detail = 18): THREE.BufferGeometry {
  const [columns, rows] = [cut(detail, 6), cut(detail * 0.7, 4)];
  return createPart('ball', [radius, columns, rows], color, placement, () => new THREE.SphereGeometry(radius, columns, rows));
}

/** The upper part of a ball, open below. `opening` is the angle from the top to its edge. */
export const dome = (radius: number, opening: number, color: string, placement: Placement = {}, detail = 26): THREE.BufferGeometry =>
  paint(place(new THREE.SphereGeometry(radius, cut(detail, 8), cut(detail * 0.6, 4), 0, Math.PI * 2, 0, opening), placement), color, placement.finish);

export function pill(radius: number, length: number, color: string, placement: Placement = {}): THREE.BufferGeometry {
  const [rows, columns] = [cut(5, 2), cut(12, 5)];
  return createPart('pill', [radius, length, rows, columns], color, placement, () => new THREE.CapsuleGeometry(radius, length, rows, columns));
}

export function ring(radius: number, thickness: number, color: string, placement: Placement = {}, arc = Math.PI * 2): THREE.BufferGeometry {
  const [rows, columns] = [cut(10, 4), cut(26, 8)];
  return createPart('ring', [radius, thickness, rows, columns, arc], color, placement, () => new THREE.TorusGeometry(radius, thickness, rows, columns, arc));
}

export function tube(top: number, bottom: number, height: number, color: string, placement: Placement = {}, segments = 20): THREE.BufferGeometry {
  const columns = cut(segments, 6);
  return createPart('tube', [top, bottom, height, columns], color, placement, () => new THREE.CylinderGeometry(top, bottom, height, columns));
}

/** A box with soft edges. */
export function block(width: number, height: number, depth: number, softness: number, color: string, placement: Placement = {}, corners = 3): THREE.BufferGeometry {
  const steps = isFar ? 0 : cut(corners, 1);
  return createPart('block', [width, height, depth, softness, steps], color, placement, () => (steps ? new RoundedBoxGeometry(width, height, depth, steps, softness) : new THREE.BoxGeometry(width, height, depth)));
}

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
