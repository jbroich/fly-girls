import * as THREE from 'three';
import type { Vec3 } from '../../shared/math.ts';
import { PALETTE } from '../palette.ts';
import { createGlow, painted } from '../materials.ts';
import { ball, block, buildOnce, buildSimple, dome, join, paint, pill, place, ring, tube, wrap } from '../shapes.ts';
import { createBarrel, createCone, createCrate, createLampPost, createMeadow, createSignpost, createToolbox, createTyreStack, put } from './props.ts';
import { createBiplane, createGull } from './toys.ts';

/*
 * Islands are humming tops: a cushion of lawn on a lacquered hull with spiral stripes, a golden tip and a
 * propeller that keeps them in the air. The small ones spin, bob and carry a scene each.
 */

/** Stripes of the hulls. */
export const HULLS = {
  coral: [PALETTE.coral, PALETTE.cream], cobalt: [PALETTE.cobalt, PALETTE.sun], mint: ['#1fb883', PALETTE.cream], violet: ['#7a45d8', '#ffb23c'], petrol: [PALETTE.petrol, '#1c8298'],
} as const;
export type Hull = keyof typeof HULLS;
const LAWN = ['#8be05a', '#5fc84a'] as const;
const LAWN_EDGE = ['#6fd04c', '#45b04a'] as const;
const VIOLET = '#8a4fe0';

/** How far the hull reaches out at which depth, both as a share. Wide shoulders and a slender foot. */
const HULL_PROFILE = new THREE.SplineCurve(([[0.9, 0], [0.955, 0.07], [0.965, 0.17], [0.88, 0.33], [0.66, 0.51], [0.4, 0.68], [0.2, 0.84], [0.1, 1]] as const).map(([reach, depth]) => new THREE.Vector2(reach, depth)));
const HULL_ROWS = 13;
/** The dark band with the lamps at the top of the hull, in rows. */
const COLLAR_ROWS = 3;
/** The lamps sit in the middle of the band, below the edge of the lawn. */
const LAMP_DEPTH = 0.15;
/** So far below the top of the lawn the hull begins. */
const HULL_TOP = 0.75;
const HULL_TWIST = 1.15;
/** Where along the profile the portholes and the ropes are, as a share. */
const PORTHOLE_DEPTH = 0.42;
const ROPE_DEPTH = 0.31;
const SCALLOP_WIDTH = 1.75;
const SCALLOP_COLUMNS = 4;

const getPerimeter = (width: number, depth: number): number => Math.PI * 2 * Math.sqrt((width ** 2 + depth ** 2) / 2);

/** A cushion of lawn in two greens. Its edge hangs over in scallops, like the curtain between the rounds. The top is at y = 0. */
function createLawn(width: number, depth: number): THREE.BufferGeometry {
  // An even number, so that the two greens take turns all the way around
  const scallops = Math.round(getPerimeter(width, depth) / SCALLOP_WIDTH / 2) * 2;
  /** Shares of the width, height, and how much the scallops pull the row down. */
  const rows = [[0, 0.06, 0], [0.62, 0.05, 0], [0.9, 0, 0], [0.975, -0.12, 0], [1.005, -0.36, 0], [1.005, -0.62, 0.55], [0.965, -0.6, 0.55], [0.9, -0.45, 0]] as const;
  return wrap(scallops * SCALLOP_COLUMNS, rows.length - 1, (column, row) => {
    const angle = (column / (scallops * SCALLOP_COLUMNS)) * Math.PI * 2;
    const across = ((column % SCALLOP_COLUMNS) / SCALLOP_COLUMNS) * 2 - 1;
    const [reach, y, pull] = rows[row]!;
    return new THREE.Vector3(Math.cos(angle) * width * reach, y - Math.sqrt(1 - across ** 2) * pull, Math.sin(angle) * depth * reach);
  }, (column, row) => (row < 3 ? LAWN : LAWN_EDGE)[Math.floor(column / SCALLOP_COLUMNS) % 2]!, 'grass');
}

/** The lacquered body below the lawn, from y = 0 down to the golden tip. */
function createHull(width: number, depth: number, height: number, hull: Hull): THREE.BufferGeometry {
  const stripes = Math.max(5, Math.round(getPerimeter(width, depth) / 6.4)) * 2;
  const columns = stripes * 3;
  const colors = HULLS[hull];
  const profile = Array.from({ length: HULL_ROWS + 1 }, (_, row) => HULL_PROFILE.getPoint(row / HULL_ROWS));
  const body = wrap(columns, HULL_ROWS, (column, row) => {
    const { x: reach, y: down } = profile[row]!;
    const angle = (column / columns) * Math.PI * 2 + down * HULL_TWIST;
    return new THREE.Vector3(Math.cos(angle) * width * reach, -down * height, Math.sin(angle) * depth * reach);
  }, (column, row) => (row < COLLAR_ROWS ? PALETTE.ink : colors[Math.floor(column / 3) % 2]!));
  const collar = profile[COLLAR_ROWS]!;
  const tip = Math.min(width, depth) * 0.13;
  return join([
    body,
    ...buildSimple(() => createHullFittings(width, depth, height, stripes)),
    place(ring(1, 0.028, PALETTE.sun, { turn: [Math.PI / 2, 0, 0] }), { scale: [width * collar.x, Math.min(width, depth) * 1.1, depth * collar.x], at: [0, -collar.y * height, 0] }),
    ball(tip, PALETTE.sun, { at: [0, -height * 0.985, 0], scale: [width / Math.min(width, depth), 1.25, depth / Math.min(width, depth)] }, 16),
  ]);
}

/** Portholes with light behind them on every other stripe, and ropes that hang from one stripe to the next. */
function createHullFittings(width: number, depth: number, height: number, stripes: number): THREE.BufferGeometry[] {
  const getPoint = (angle: number, down: number, out = 1): [number, number, number] => {
    const reach = HULL_PROFILE.getPoint(down).x * out;
    const turned = angle + HULL_PROFILE.getPoint(down).y * HULL_TWIST;
    return [Math.cos(turned) * width * reach, -HULL_PROFILE.getPoint(down).y * height, Math.sin(turned) * depth * reach];
  };
  return Array.from({ length: stripes }, (_, stripe) => {
    const angle = ((stripe + 0.5) / stripes) * Math.PI * 2;
    const at = getPoint(angle, PORTHOLE_DEPTH, 1.004);
    const turn: [number, number, number] = [0.32, Math.atan2(at[0] / width ** 2, at[2] / depth ** 2), 0];
    const knots = [-0.5, -0.25, 0, 0.25, 0.5].map((share) => new THREE.Vector3(...getPoint(angle + (share / stripes) * Math.PI * 2, ROPE_DEPTH + (0.25 - share * share) * 0.24, 1.012)));
    return [
      paint(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(knots), 6, 0.075, 4), PALETTE.sun, 'cloth'), ball(0.17, PALETTE.sun, { at: [knots[0]!.x, knots[0]!.y, knots[0]!.z] }, 8),
      ...(stripe % 2 ? [] : [
        place(ring(0.4, 0.11, PALETTE.sun), { at, turn }), place(ball(0.38, '#ffeeb0', { scale: [1, 1, 0.22], finish: 'glass' }, 14), { at, turn }),
      ]),
    ];
  }).flat();
}

export interface IslandPlan {
  width: number;
  depth: number;
  height: number;
  hull: Hull;
  at: [number, number, number];
  /** Without a lawn where nobody can land, because green looks like solid ground. */
  hasLawn?: boolean;
}

/** An island that stands still, for whatever carries a course. `at` is the middle of its lawn. */
export function createIsland({ width, depth, height, hull, at, hasLawn = true }: IslandPlan): THREE.BufferGeometry {
  const lamps = Math.round(getPerimeter(width, depth) / 3.2);
  const { x: reach, y: down } = HULL_PROFILE.getPoint(LAMP_DEPTH);
  return place(join([
    hasLawn ? createLawn(width, depth) : place(dome(1, Math.PI / 2, PALETTE.petrol, {}, 40), { scale: [width * 0.9, 0.5, depth * 0.9], at: [0, -HULL_TOP, 0] }), place(createHull(width, depth, height, hull), { at: [0, -HULL_TOP, 0] }),
    ...Array.from({ length: lamps }, (_, lamp) => {
      const angle = (lamp / lamps) * Math.PI * 2;
      return ball(0.24, '#ffe9b0', { at: [Math.cos(angle) * width * reach, -HULL_TOP - down * height, Math.sin(angle) * depth * reach] }, 6);
    }),
  ]), { at });
}

/** Three broad blades around a hub, one meter long. Turns around the y axis. */
function createRotor(): THREE.BufferGeometry {
  return join([
    ball(0.17, PALETTE.coral, { scale: [1, 0.8, 1] }, 12),
    ...[0, 1, 2].map((blade) => {
      const angle = (blade / 3) * Math.PI * 2;
      return ball(0.36, blade ? PALETTE.cream : PALETTE.sun, { at: [Math.cos(angle) * 0.58, 0, -Math.sin(angle) * 0.58], scale: [1.2, 0.1, 0.44], turn: [0.35, angle, 0] }, 9);
    }),
  ]);
}

/** A pinwheel of folded paper, one meter in radius. Looks to z and turns around that axis. */
function createPinwheel(): THREE.BufferGeometry {
  const colors = [PALETTE.coral, PALETTE.sun, PALETTE.mint, PALETTE.cobalt];
  return join([
    ball(0.14, PALETTE.cream, { at: [0, 0, 0.12] }, 10),
    ...colors.flatMap((color, blade) => {
      const angle = (blade / colors.length) * Math.PI * 2;
      const sail = new THREE.Shape([[0, 0], [0.2, 0.98], [0.72, 0.62]].map(([x, y]) => new THREE.Vector2(x, y)));
      const fold = new THREE.Shape([[0, 0], [0.2, 0.98], [-0.06, 0.6]].map(([x, y]) => new THREE.Vector2(x, y)));
      const extrude = (shape: THREE.Shape): THREE.BufferGeometry => new THREE.ExtrudeGeometry(shape, { depth: 0.05, bevelEnabled: false });
      return [paint(place(extrude(sail), { turn: [0, 0.2, angle] }), color), paint(place(extrude(fold), { at: [0, 0, 0.05], turn: [0, -0.2, angle] }), PALETTE.cream)];
    }),
  ]);
}

/* What stands on the small islands. Everything is made for a lawn with a radius of 5 and looks to z. */

const SCENE_RADIUS = 5;
type Point = [number, number, number];

/** A painted shadow under whatever stands on the lawn. The real ones do not reach that far. */
const createShade = (x: number, z: number, radius: number): THREE.BufferGeometry => paint(place(new THREE.CircleGeometry(radius, 14), { at: [x, 0.085, z], turn: [-Math.PI / 2, 0, 0] }), '#3f9e41', 'grass');

/** Round trees like lollipops, in one, two or three scoops. */
function createTree(x: number, z: number, scoops: number, color: string, size = 1): THREE.BufferGeometry[] {
  const parts = [createShade(x - 0.25, z + 0.2, 1.05 * size), pill(0.17 * size, 1.3 * size, PALETTE.cream, { at: [x, 0.6 * size, z] })];
  let y = 1.5 * size;
  for (let scoop = 0; scoop < scoops; scoop++) {
    const radius = (1.12 - scoop * 0.27) * size;
    parts.push(ball(radius, color, { at: [x, y + radius * 0.55, z], scale: [1, 0.86, 1] }, 14));
    y += radius * 1.12;
  }
  if (scoops > 1) parts.push(ball(0.2 * size, PALETTE.sun, { at: [x, y + 0.25 * size, z] }, 8));
  return parts;
}

/** A bush with blossoms. */
function createBush(x: number, y: number, z: number, size: number, variant: number): THREE.BufferGeometry[] {
  const blossom = ['#ffffff', PALETTE.sun, '#ffc9d6'][variant % 3]!;
  return [
    ball(0.72 * size, '#41c46c', { at: [x, y + 0.3 * size, z], scale: [1.15, 0.85, 1.05], finish: 'grass' }, 12), ball(0.5 * size, '#5ad67c', { at: [x + 0.62 * size, y + 0.18 * size, z + 0.25 * size], scale: [1.1, 0.8, 1], finish: 'grass' }, 10),
    ...([[0.1, 0.86, 0.35], [-0.5, 0.6, 0.35], [0.72, 0.56, 0.45], [-0.25, 0.72, -0.4]] as const).map(([side, up, front]) => ball(0.17 * size, blossom, { at: [x + side * size, y + up * size, z + front * size] }, 6)),
  ];
}

export const createFlowers = (points: readonly (readonly [number, number])[], y = 0, variant = 0): THREE.BufferGeometry[] => points.map(([x, z], index) => ball(0.19, ['#ffffff', PALETTE.sun, '#ff9d8a'][(index + variant) % 3]!, { at: [x, y + 0.1, z], scale: [1, 0.55, 1] }, 6));

interface Scene {
  build(): THREE.BufferGeometry[];
  /** Pinwheels that turn in the wind: place and radius. */
  pinwheels?: readonly (readonly [...Point, number])[];
}

const SCENES = {
  mill: {
    build: () => [
      createShade(-0.7, -0.3, 2.1), ...[0, 1, 2, 3, 4].map((part) => tube(1.5 - part * 0.15, 1.65 - part * 0.15, 1.06, part % 2 ? PALETTE.coral : PALETTE.cream, { at: [-0.4, 0.5 + part * 1.04, -0.6] }, 22)),
      dome(1.15, Math.PI / 2, PALETTE.petrol, { at: [-0.4, 5.2, -0.6], scale: [1, 1.15, 1] }, 20), ball(0.24, PALETTE.sun, { at: [-0.4, 6.6, -0.6] }, 10),
      block(0.95, 1.5, 0.3, 0.14, PALETTE.petrol, { at: [-0.4, 0.75, 1] }), ring(0.36, 0.09, PALETTE.sun, { at: [-0.4, 2.75, 0.78] }), pill(0.12, 0.8, PALETTE.steel, { at: [-0.4, 4.5, 0.65], turn: [Math.PI / 2, 0, 0] }),
      ...createTree(2.7, 0.6, 2, '#2fb573', 0.95), ...createBush(-3.2, 0, 0.9, 1, 1), ...createFlowers([[1.2, 2.9], [2, 2.5], [-1.8, 3.1], [3.4, -1.2]]),
    ],
    pinwheels: [[-0.4, 4.5, 1.2, 2.7]],
  },
  hangar: {
    build: () => [
      createShade(-0.9, -1.2, 2.9), ...[0, 1, 2, 3].map((part) => paint(place(new THREE.CylinderGeometry(2.3, 2.3, 0.92, 22, 1, false, -Math.PI / 2, Math.PI), { at: [-0.7, 0, -3 + part * 0.9], turn: [-Math.PI / 2, 0, 0] }), part % 2 ? PALETTE.cream : PALETTE.cobalt)),
      paint(place(new THREE.CircleGeometry(1.95, 20, 0, Math.PI), { at: [-0.7, 0, 0.18] }), PALETTE.ink), ring(2.2, 0.2, PALETTE.sun, { at: [-0.7, 0, 0.16] }, Math.PI),
      block(2.5, 0.12, 4.2, 0.05, '#4d6470', { at: [-0.7, 0.06, 2.3] }), ...[0.9, 2.1, 3.3].map((z) => block(0.2, 0.05, 0.7, 0.02, PALETTE.cream, { at: [-0.7, 0.14, z] })),
      place(createBiplane(0), { at: [-0.7, 0.72, 1.9], turn: [0.12, Math.PI + 0.35, 0], scale: [0.48, 0.48, 0.48] }),
      pill(0.08, 3, PALETTE.cream, { at: [3, 1.5, 0.4] }), ...[0, 1, 2, 3].map((part) => tube(0.36 - part * 0.06, 0.42 - part * 0.06, 0.42, part % 2 ? PALETTE.cream : PALETTE.coral, { at: [3.3 + part * 0.4, 2.95 - part * 0.06, 0.4], turn: [0, 0, -Math.PI / 2 - 0.15] }, 12)),
      ...createTree(2.8, -2, 3, '#ffa23a', 0.9), ...createBush(-3.6, 0, 1.3, 0.85, 0), ...createFlowers([[1.6, 3], [2.4, 2.2], [-3, 2.8]]),
    ],
  },
  tower: {
    build: () => [
      createShade(0.6, 0, 2.5), ...[0, 1, 2, 3, 4, 5].map((part) => tube(1.02 - part * 0.06, 1.08 - part * 0.06, 0.92, part % 2 ? PALETTE.cream : PALETTE.coral, { at: [0, 0.4 + part * 0.9, -0.5] }, 20)),
      tube(1.75, 1.05, 0.6, PALETTE.petrol, { at: [0, 5.6, -0.5] }, 20), tube(1.7, 1.45, 1.1, '#8fe0ee', { at: [0, 6.4, -0.5], finish: 'glass' }, 10), dome(1.95, Math.PI / 2, PALETTE.sun, { at: [0, 6.9, -0.5], scale: [1, 0.5, 1] }, 20),
      pill(0.07, 1, PALETTE.steel, { at: [0, 8.2, -0.5] }), ball(0.24, PALETTE.coral, { at: [0, 8.9, -0.5] }, 10), ring(1.75, 0.13, PALETTE.sun, { at: [0, 5.85, -0.5], turn: [Math.PI / 2, 0, 0] }),
      block(2.6, 1.5, 1.8, 0.35, PALETTE.cream, { at: [1.6, 0.7, 0.4] }), block(2.9, 0.35, 2.1, 0.16, PALETTE.coral, { at: [1.6, 1.6, 0.4] }), ...[1, 2.2].map((x) => ball(0.34, '#8fe0ee', { at: [x, 0.85, 1.3], scale: [1, 1, 0.3], finish: 'glass' }, 12)),
      ...createTree(-2.9, 0.4, 1, '#2fb573', 1.15), ...createBush(-1.8, 0, 2.6, 0.8, 2), ...createFlowers([[0.6, 3.2], [3.2, 2.2], [-3.2, -1.8]]),
    ],
  },
  tent: {
    build: () => {
      const slices = 14;
      return [
        createShade(-0.25, -0.2, 3.2), createShade(2.55, 2.3, 0.8), createShade(-2.6, 2.7, 0.6), ...Array.from({ length: slices }, (_, slice) => {
          const color = slice % 2 ? PALETTE.cream : VIOLET;
          const from = (slice / slices) * Math.PI * 2;
          return join([
            paint(new THREE.CylinderGeometry(2.7, 2.5, 1.7, 2, 1, true, from, (Math.PI * 2) / slices).translate(0, 0.85, -0.4), color),
            paint(new THREE.LatheGeometry([[3.05, 1.55], [2.95, 1.8], [1.7, 2.6], [0.8, 3.7], [0.12, 5]].map(([x, y]) => new THREE.Vector2(x, y)), 2, from, (Math.PI * 2) / slices).translate(0, 0, -0.4), color),
          ]);
        }),
        dome(0.95, Math.PI / 2, PALETTE.ink, { at: [0, 0, 1.85], scale: [0.75, 1.6, 0.4] }, 16), pill(0.07, 1, PALETTE.cream, { at: [0, 5.4, -0.4] }), ball(0.2, PALETTE.sun, { at: [0, 6, -0.4] }, 10),
        paint(place(new THREE.ConeGeometry(0.4, 1.1, 3), { at: [0.55, 5.65, -0.4], turn: [0, 0, -Math.PI / 2], scale: [1, 1, 0.2] }), PALETTE.coral, 'cloth'),
        ball(0.75, PALETTE.coral, { at: [2.7, 0.75, 2.2] }, 16), ring(0.75, 0.09, PALETTE.cream, { at: [2.7, 0.75, 2.2], turn: [0.5, 0.6, 0] }), ball(0.24, PALETTE.sun, { at: [2.7, 1.5, 2.2], scale: [1, 0.4, 1] }, 10),
        place(createGull(), { at: [-2.5, 0, 2.6], turn: [0, Math.PI - 0.5, 0], scale: [1.15, 1.15, 1.15] }), ...createBush(-3.6, 0, -0.6, 0.85, 1), ...createFlowers([[-1.2, 3.4], [1.3, 3.3], [3.8, 0.2]]),
      ];
    },
  },
  cap: {
    build: () => [
      createShade(-0.2, -0.3, 3.9), dome(3.1, Math.PI / 2, PALETTE.wood, { at: [0, 0.2, -0.5], scale: [1, 1.12, 1] }, 26), pill(0.12, 0.1, PALETTE.sun, { at: [0, 3.75, -0.5] }),
      ...[-1, 0, 1].map((seam) => paint(place(new THREE.TorusGeometry(3.12, 0.07, 5, 22, Math.PI), { at: [0, 0.2, -0.5], turn: [0, Math.PI / 2 + seam * 0.8, 0], scale: [1, 1.12, 1] }), '#9c6233', 'leather')),
      ring(3.12, 0.42, '#fff3e4', { at: [0, 0.35, -0.5], turn: [Math.PI / 2, 0, 0], finish: 'fluff' }),
      ...[-1, 1].flatMap((side) => [
        ring(0.95, 0.27, PALETTE.sun, { at: [side * 1.12, 2, 2.05], turn: [-0.32, side * 0.28, 0] }), ball(0.94, '#8fe6f6', { at: [side * 1.12, 2, 2.02], turn: [-0.32, side * 0.28, 0], scale: [1, 1, 0.42], finish: 'glass' }, 18),
        ball(0.2, '#ffffff', { at: [side * 1.12 - 0.3, 2.4, 2.32], scale: [1.3, 0.8, 0.4] }, 8), ball(0.95, PALETTE.wood, { at: [side * 3.1, 0.3, 0.3], scale: [0.5, 1, 1.05], finish: 'leather' }, 14),
      ]),
      pill(0.2, 0.3, PALETTE.ink, { at: [0, 2.05, 2.35], turn: [0, 0, Math.PI / 2] }), ring(3.06, 0.2, PALETTE.ink, { at: [0, 1.7, -0.5], turn: [Math.PI / 2 - 0.1, 0, 0], finish: 'rubber', scale: [0.9, 0.9, 1] }),
      ...createTree(-3.9, 1.4, 1, '#ffa23a', 0.6), ...createBush(3.5, 0, 2, 0.75, 2), ...createFlowers([[-1.4, 3.7], [0.2, 4], [1.8, 3.6]]),
    ],
  },
  beach: {
    build: () => [
      createShade(0.1, -0.1, 2.3), createShade(2.2, 2, 0.95), ...Array.from({ length: 10 }, (_, slice) => paint(new THREE.ConeGeometry(2.5, 1.15, 2, 1, true, (slice / 10) * Math.PI * 2, Math.PI / 5).translate(0.4, 3.9, -0.4), slice % 2 ? PALETTE.cream : PALETTE.coral)),
      pill(0.1, 3.8, PALETTE.cream, { at: [0.4, 2, -0.4] }), ball(0.2, PALETTE.sun, { at: [0.4, 4.55, -0.4] }, 10),
      block(1.3, 0.2, 2.2, 0.09, PALETTE.cobalt, { at: [-0.7, 0.55, 1.2] }), block(1.3, 0.2, 1.5, 0.09, PALETTE.cream, { at: [-0.7, 1, -0.4], turn: [0.7, 0, 0] }), ...[-1.2, -0.2].flatMap((x) => [0.4, 2].map((z) => pill(0.08, 0.4, PALETTE.wood, { at: [x, 0.25, z] }))),
      place(createGull(), { at: [-0.7, 0.62, 0.9], turn: [-0.35, Math.PI, 0], scale: [1.15, 1.15, 1.15] }),
      ring(0.62, 0.25, PALETTE.coral, { at: [2.3, 0.3, 1.9], turn: [Math.PI / 2 - 0.15, 0, 0] }), ...createTree(-3, -1.6, 3, '#2fb573', 1), ...createTree(3.1, -1.6, 2, '#ff8f7a', 0.9), ...createBush(-3.4, 0, 1.7, 0.75, 1), ...createFlowers([[1.2, 3.4], [-2.2, 3.2]]),
    ],
  },
  garden: {
    build: () => [
      ...([[0, 4.4, -0.8], [-2.3, 2.9, 0.4], [2.2, 3.2, 0.2], [-0.9, 1.9, 2.2], [1.4, 1.5, 2.6]] as const).flatMap(([x, y, z]) => [createShade(x - 0.2, z + 0.15, 0.7), pill(0.09, y, '#ffffff', { at: [x, y / 2, z] }), ball(0.42, '#3cbc72', { at: [x + 0.25, 0.5, z], scale: [1.3, 0.35, 0.7], turn: [0, 0, 0.5] }, 10)]),
      ...createBush(3.4, 0, -1.6, 1, 0), ...createBush(-3.4, 0, -1.4, 0.9, 2), ...createFlowers([[-2.4, 2.8], [0.2, 3.6], [2.9, 2], [-3.6, 1], [3.8, 0.6]]),
    ],
    pinwheels: [[0, 4.5, -0.6, 1.75], [-2.3, 3, 0.6, 1.2], [2.2, 3.3, 0.4, 1.3], [-0.9, 2, 2.4, 0.85], [1.4, 1.6, 2.8, 0.75]],
  },
} satisfies Record<string, Scene>;
type SceneName = keyof typeof SCENES;
/** What somebody has left on the lawn of each scene. */
const LEFTOVERS: Record<SceneName, () => THREE.BufferGeometry[]> = {
  mill: () => [...put(createCrate(0.8), [1.9, 0.05, 2.2], 0.4), ...put(createCrate(0.55, '#e8bf86'), [2.6, 0.05, 1.7], 1.1), ...put(createCrate(0.5), [1.95, 0.84, 2.15], 0.9)],
  hangar: () => [...put(createBarrel(PALETTE.coral), [1.5, 0.05, 1.5], 0), ...put(createBarrel(PALETTE.sun), [2.3, 0.05, 1.1], 1), ...put(createToolbox(), [0.9, 0.05, 3.6], 0.5, 0.8), ...put(createCone(), [-2.6, 0.05, 3.2]), ...put(createCone(), [-2.4, 0.05, 1.9])],
  tower: () => [...put(createLampPost(2.8), [2.6, 0.05, 2.5], 0.6), ...put(createCrate(0.7), [-2.9, 0.05, 2.3], 0.3)],
  tent: () => [...put(createSignpost(), [3.2, 0.05, 2.3], -0.3, 0.85), ...put(createLampPost(2.5, 1), [-3.3, 0.05, 2.1], 0.2)],
  cap: () => [...put(createSignpost(), [-3.2, 0.05, 2.9], 0.3, 0.7)],
  beach: () => [...put(createCrate(0.55, '#8fd6ee'), [1.1, 0.05, 1.2], 0.5), ...put(createSignpost(), [-2.9, 0.05, 2.4], 0.4, 0.75)],
  garden: () => [...put(createTyreStack(2), [3.1, 0.05, 2.4], 0, 0.8), ...put(createLampPost(2.6), [-3.1, 0.05, 2.1], 0.5)],
};

/** Grass and flowers around whatever stands on the lawn. */
function createIsletMeadow(seed: number): THREE.BufferGeometry[] {
  let state = seed * 7919 + 1;
  const random = (): number => {
    state = (state * 16807) % 2147483647;
    return state / 2147483647;
  };
  return createMeadow(34, random, (first, second) => {
    const away = SCENE_RADIUS * (0.52 + Math.sqrt(second) * 0.38);
    return [Math.cos(first * Math.PI * 2) * away, 0.06, Math.sin(first * Math.PI * 2) * away];
  });
}

/** In this order, so that neighbours never look alike. */
const SCENE_ORDER: readonly SceneName[] = ['mill', 'cap', 'tent', 'hangar', 'garden', 'tower', 'beach'];
const HULL_ORDER: readonly Hull[] = ['coral', 'cobalt', 'mint', 'violet'];

/** A small island in the air. */
export interface Islet extends Vec3 {
  /** Radius of its lawn. */
  size: number;
  /** Where its scene looks. */
  turn: number;
}

const HULL_HEIGHT = 6.2;
const LAMP_COUNT = 16;
const ROTOR_SPEED = 7;

/** How far an islet reaches down with its propeller. */
export const getIsletDepth = (size: number): number => (size / SCENE_RADIUS) * (HULL_HEIGHT + 1);

interface Part {
  mesh: THREE.InstancedMesh;
  /** Which of the islets each copy belongs to, and how it is placed on it. */
  copies: { islet: number; getLocal(time: number): THREE.Matrix4 }[];
}

/** All small islands of a place, and the propellers under the large ones. Copies of a kind share one draw call. */
export class Islets {
  readonly group = new THREE.Group();
  private readonly islets: readonly Islet[];
  /** So many of them bob in the air, the others are engines. */
  private readonly floating: number;
  private readonly parts: Part[] = [];
  private readonly lamps: readonly THREE.MeshBasicMaterial[] = [createGlow('#ffd27a'), createGlow('#ffd27a')];

  /** `engines` are propellers below something that stands still. */
  constructor(islets: readonly Islet[], engines: readonly Islet[] = []) {
    // An engine is an islet without anything but its propeller, and it stays where it is.
    this.islets = [...islets, ...engines];
    this.floating = islets.length;
    const indices = islets.map((_, index) => index);
    const still = new THREE.Matrix4();
    for (const [order, name] of SCENE_ORDER.entries()) {
      this.addPart(`scene ${name}`, () => join([createLawn(SCENE_RADIUS, SCENE_RADIUS), ...SCENES[name].build(), ...buildSimple(() => [...LEFTOVERS[name](), ...createIsletMeadow(order + 1)])]), painted, indices.filter((index) => index % SCENE_ORDER.length === order).map((islet) => ({ islet, getLocal: () => still })));
    }
    const getSpin = (islet: number) => (time: number): THREE.Matrix4 => new THREE.Matrix4().makeRotationY(time * (islet % 2 ? 0.35 : -0.35) + islet).setPosition(0, -HULL_TOP, 0);
    for (const [order, hull] of HULL_ORDER.entries()) {
      this.addPart(`hull ${hull}`, () => createHull(SCENE_RADIUS, SCENE_RADIUS, HULL_HEIGHT, hull), painted, indices.filter((index) => index % HULL_ORDER.length === order).map((islet) => ({ islet, getLocal: getSpin(islet) })));
    }
    const { x: reach, y: down } = HULL_PROFILE.getPoint(LAMP_DEPTH);
    this.lamps.forEach((material, parity) => this.addPart(`lamps ${parity}`, () => join(Array.from({ length: LAMP_COUNT / 2 }, (_, lamp) => {
      const angle = ((lamp * 2 + parity) / LAMP_COUNT) * Math.PI * 2;
      return ball(0.25, '#ffffff', { at: [Math.cos(angle) * SCENE_RADIUS * reach, -down * HULL_HEIGHT, Math.sin(angle) * SCENE_RADIUS * reach] }, 6);
    })), material, indices.map((islet) => ({ islet, getLocal: getSpin(islet) }))));
    this.addPart('rotor', createRotor, painted, this.islets.map((_, islet) => ({
      islet, getLocal: (time) => new THREE.Matrix4().makeRotationY(time * ROTOR_SPEED + islet).scale(new THREE.Vector3(2.3, 2.3, 2.3)).setPosition(0, islet < islets.length ? -HULL_TOP - HULL_HEIGHT - 0.55 : 0, 0),
    })));
    this.addPart('pinwheel', createPinwheel, painted, indices.flatMap((islet) => {
      const scene: Scene = SCENES[SCENE_ORDER[islet % SCENE_ORDER.length]!];
      return (scene.pinwheels ?? []).map(([x, y, z, radius], wheel) => ({
        islet, getLocal: (time: number) => new THREE.Matrix4().makeRotationZ(-time * (2.4 / radius + 0.4) + wheel).scale(new THREE.Vector3(radius, radius, radius)).setPosition(x, y, z),
      }));
    }));
  }

  private addPart(name: string, build: () => THREE.BufferGeometry, material: THREE.Material, copies: Part['copies']): void {
    if (copies.length === 0) return;
    const mesh = new THREE.InstancedMesh(buildOnce(`islet ${name}`, build), material, copies.length);
    // Spread all around, and too far away for shadows.
    mesh.frustumCulled = false;
    this.group.add(mesh);
    this.parts.push({ mesh, copies });
  }

  update(time: number, beat: number): void {
    const places = this.islets.map(({ x, y, z, size, turn }, index) => {
      const scale = size / SCENE_RADIUS;
      const sway = index < this.floating ? 1 : 0;
      const tilt = new THREE.Euler(Math.sin(time * 0.5 + index * 2) * 0.035 * sway, turn, Math.cos(time * 0.43 + index) * 0.035 * sway, 'YXZ');
      return new THREE.Matrix4().compose(new THREE.Vector3(x, y + Math.sin(time * 0.7 + index * 1.9) * 0.45 * sway, z), new THREE.Quaternion().setFromEuler(tilt), new THREE.Vector3(scale, scale, scale));
    });
    for (const { mesh, copies } of this.parts) {
      copies.forEach(({ islet, getLocal }, copy) => mesh.setMatrixAt(copy, places[islet]!.clone().multiply(getLocal(time))));
      mesh.instanceMatrix.needsUpdate = true;
    }
    // Every other lamp takes turns with the beat, like on a carousel.
    this.lamps.forEach((lamp, parity) => lamp.color.set('#ffd27a').multiplyScalar(Math.floor(beat) % 2 === parity ? 2.1 : 0.8));
  }
}
