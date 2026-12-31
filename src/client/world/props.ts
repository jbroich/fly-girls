import * as THREE from 'three';
import { PALETTE } from '../palette.ts';
import { ball, block, paint, pill, place, ring, tube } from '../shapes.ts';

/*
 * Small things that fill the places: tufts of grass, garlands with bulbs, lamps, loudspeakers, crates,
 * tyres and tools. They only stand where nobody can run into them, and all have few corners, because there
 * are many of them. Everything stands at y = 0 and looks to z.
 */

type Point = readonly [number, number, number];
const FLAG_COLORS = [PALETTE.coral, PALETTE.sun, PALETTE.mint, PALETTE.cobalt, PALETTE.cream];
const BLADE_COLORS = ['#4fbf45', '#78d552', '#9be764'];

/** Moves a whole thing to its place. */
export const put = (parts: THREE.BufferGeometry[], at: Point, turn = 0, size = 1): THREE.BufferGeometry[] =>
  parts.map((part) => place(part, { at: [...at], turn: [0, turn, 0], scale: [size, size, size] }));

/** Blades of grass that lean apart. `chance` from 0 to 1 makes every tuft a different one. */
export function createTuft([x, y, z]: Point, chance: number, size = 1): THREE.BufferGeometry[] {
  return Array.from({ length: 5 }, (_, blade) => {
    const angle = chance * 9 + blade * 1.26;
    const height = (0.2 + ((chance * 7 + blade * 0.37) % 1) * 0.2) * size;
    const lean = 0.42 + ((blade * 0.61 + chance) % 1) * 0.3;
    return paint(place(new THREE.ConeGeometry(0.045 * size, height, 3, 1, true).translate(0, height / 2, 0), {
      at: [x + Math.cos(angle) * 0.05 * size, y - 0.02, z + Math.sin(angle) * 0.05 * size], turn: [Math.sin(angle) * lean, 0, -Math.cos(angle) * lean],
    }), BLADE_COLORS[(blade + Math.floor(chance * 10)) % BLADE_COLORS.length]!, 'grass');
  });
}

/** A flower with petals on a short stem. */
export function createBlossom([x, y, z]: Point, color: string, size = 1): THREE.BufferGeometry[] {
  return [
    paint(place(new THREE.CylinderGeometry(0.018 * size, 0.026 * size, 0.22 * size, 4, 1, true), { at: [x, y + 0.1 * size, z] }), '#46a83f', 'grass'),
    ...[0, 1, 2, 3, 4].map((petal) => paint(place(new THREE.SphereGeometry(0.075 * size, 5, 3), {
      at: [x + Math.cos(petal * 1.257) * 0.085 * size, y + 0.22 * size, z + Math.sin(petal * 1.257) * 0.085 * size], scale: [1, 0.45, 1],
    }), color)),
    paint(place(new THREE.SphereGeometry(0.062 * size, 6, 4), { at: [x, y + 0.24 * size, z] }), color === PALETTE.sun ? PALETTE.wood : PALETTE.sun),
  ];
}

/** A pebble that lies in the grass. */
export const createPebble = ([x, y, z]: Point, chance: number): THREE.BufferGeometry =>
  paint(place(new THREE.IcosahedronGeometry(0.11 + chance * 0.12, 0), { at: [x, y + 0.02, z], scale: [1.3, 0.6, 1], turn: [0, chance * 6, 0] }), chance > 0.5 ? '#d9cdb8' : '#b9c2c4');

/** How a rope hangs between two points: `share` from 0 to 1 along it. */
function getSagging(from: Point, to: Point, sag: number, share: number): THREE.Vector3 {
  return new THREE.Vector3(...from).lerp(new THREE.Vector3(...to), share).add(new THREE.Vector3(0, -4 * sag * share * (1 - share), 0));
}

/** A rope between two points, with pennants and bulbs that take turns. */
export function createGarland(from: Point, to: Point, sag: number, start = 0): THREE.BufferGeometry[] {
  const length = new THREE.Vector3(...from).distanceTo(new THREE.Vector3(...to));
  const count = Math.max(2, Math.round(length / 1.05));
  const turn = Math.atan2(to[0] - from[0], to[2] - from[2]) + Math.PI / 2;
  const curve = new THREE.CatmullRomCurve3(Array.from({ length: 9 }, (_, knot) => getSagging(from, to, sag, knot / 8)));
  return [
    paint(new THREE.TubeGeometry(curve, 12, 0.03, 4), PALETTE.ink, 'cloth'),
    ...Array.from({ length: count }, (_, index) => {
      const { x, y, z } = getSagging(from, to, sag, (index + 0.5) / count);
      if ((index + start) % 3 === 2) return ball(0.13, '#ffe7a3', { at: [x, y - 0.13, z], finish: 'glass' }, 7);
      return paint(place(new THREE.ConeGeometry(0.36, 0.72, 3), { at: [x, y - 0.38, z], turn: [Math.PI, turn, 0], scale: [1, 1, 0.09] }), FLAG_COLORS[(index + start) % FLAG_COLORS.length]!, 'cloth');
    }),
  ];
}

/** A pole with one or two hanging lamps. */
export const createLampPost = (height = 3.6, arms = 2): THREE.BufferGeometry[] => [
  tube(0.2, 0.3, 0.3, PALETTE.ink, { at: [0, 0.15, 0] }, 10), pill(0.09, height - 0.4, PALETTE.petrol, { at: [0, height / 2, 0] }),
  ring(0.13, 0.045, PALETTE.sun, { at: [0, height * 0.45, 0], turn: [Math.PI / 2, 0, 0] }), ball(0.16, PALETTE.sun, { at: [0, height, 0] }, 8),
  ...(arms > 1 ? [-1, 1] : [1]).flatMap((side) => [
    pill(0.05, 0.6, PALETTE.petrol, { at: [side * 0.36, height - 0.16, 0], turn: [0, 0, Math.PI / 2] }),
    tube(0.1, 0.27, 0.22, PALETTE.coral, { at: [side * 0.7, height - 0.3, 0] }, 10), ball(0.17, '#fff0bd', { at: [side * 0.7, height - 0.44, 0], finish: 'glass' }, 8),
  ]),
];

/** A lamp that shines onto the course. It looks down along z. */
export const createSpotlight = (color: string = PALETTE.ink): THREE.BufferGeometry[] => [
  ring(0.4, 0.05, PALETTE.steel, { turn: [0, 0, 0] }, Math.PI), pill(0.05, 0.3, PALETTE.steel, { at: [0, 0.5, 0] }),
  tube(0.24, 0.36, 0.6, color, { turn: [-Math.PI / 2 + 0.6, 0, 0] }, 12), ball(0.32, '#fff3c4', { at: [0, -0.17, 0.24], turn: [0.6, 0, 0], scale: [1, 1, 0.4], finish: 'glass' }, 10),
  ...[-1, 1].map((side) => ball(0.08, PALETTE.sun, { at: [side * 0.38, 0, 0] }, 6)),
];

/** Two loudspeakers on top of each other, as tall as a pilot and a half. */
export const createLoudspeaker = (color: string = PALETTE.petrol): THREE.BufferGeometry[] => [
  block(1.15, 2.1, 0.9, 0.12, color, { at: [0, 1.05, 0] }, 2), block(1.22, 0.14, 0.96, 0.05, PALETTE.sun, { at: [0, 2.12, 0] }, 1), block(1.22, 0.14, 0.96, 0.05, PALETTE.ink, { at: [0, 0.07, 0] }, 1),
  ...([[0.62, 0.4], [1.5, 0.3]] as const).flatMap(([y, radius]) => [
    ring(radius, 0.06, PALETTE.cream, { at: [0, y, 0.46] }), ball(radius * 0.92, PALETTE.rubber, { at: [0, y, 0.43], scale: [1, 1, 0.16] }, 12), ball(radius * 0.36, PALETTE.sun, { at: [0, y, 0.48], scale: [1, 1, 0.4] }, 8),
  ]),
  ...[-1, 1].flatMap((side) => [0.16, 1.94].map((y) => ball(0.05, PALETTE.steel, { at: [side * 0.47, y, 0.46] }, 5))),
];

/** A wooden crate with boards, a strap and a stamp on it. */
export const createCrate = (size = 1, color = '#dda868'): THREE.BufferGeometry[] => [
  block(size * 0.92, size * 0.92, size * 0.92, 0.03, color, { at: [0, size / 2, 0], finish: 'leather' }, 1),
  ...[0.07, 0.93].flatMap((y) => [-1, 1].flatMap((side) => [
    block(size, size * 0.14, size * 0.08, 0.02, '#b97c43', { at: [0, y * size, side * size * 0.46], finish: 'leather' }, 1), block(size * 0.08, size * 0.14, size, 0.02, '#b97c43', { at: [side * size * 0.46, y * size, 0], finish: 'leather' }, 1),
  ])),
  ...[-1, 1].map((side) => block(size * 1.12, size * 0.11, size * 0.03, 0.01, '#b97c43', { at: [0, size / 2, side * size * 0.475], turn: [0, 0, side * 0.72], finish: 'leather' }, 1)),
];

/** A drum of fuel with a band and a cap. */
export const createBarrel = (color: string = PALETTE.cobalt): THREE.BufferGeometry[] => [
  tube(0.42, 0.42, 1.1, color, { at: [0, 0.55, 0] }, 14), ...[0.05, 0.38, 0.72, 1.06].map((y) => ring(0.42, 0.035, PALETTE.cream, { at: [0, y, 0], turn: [Math.PI / 2, 0, 0] })),
  tube(0.38, 0.38, 0.03, PALETTE.steel, { at: [0, 1.09, 0] }, 14), tube(0.07, 0.07, 0.08, PALETTE.sun, { at: [0.18, 1.13, 0.1] }, 7),
];

/** Old tyres on top of each other, never quite straight. */
export const createTyreStack = (count = 3): THREE.BufferGeometry[] => Array.from({ length: count }, (_, tyre) => [
  place(ring(0.44, 0.2, tyre === 1 ? '#f4ede0' : PALETTE.rubber, { turn: [Math.PI / 2, 0, 0], finish: 'rubber' }), { at: [Math.sin(tyre * 2.4) * 0.07, 0.2 + tyre * 0.37, Math.cos(tyre * 2.4) * 0.07] }),
]).flat();

/** A cone with two bands. */
export const createCone = (): THREE.BufferGeometry[] => [
  block(0.56, 0.07, 0.56, 0.03, PALETTE.ink, { at: [0, 0.035, 0] }, 1), tube(0.05, 0.22, 0.72, PALETTE.coral, { at: [0, 0.42, 0] }, 10),
  tube(0.115, 0.15, 0.13, PALETTE.cream, { at: [0, 0.48, 0] }, 10), tube(0.17, 0.2, 0.1, PALETTE.cream, { at: [0, 0.24, 0] }, 10),
];

/** An open box of tools. */
export const createToolbox = (): THREE.BufferGeometry[] => [
  block(1, 0.42, 0.5, 0.05, PALETTE.coral, { at: [0, 0.21, 0] }, 1), block(1.05, 0.06, 0.54, 0.02, PALETTE.ink, { at: [0, 0.42, 0] }, 1), pill(0.035, 0.7, PALETTE.steel, { at: [0, 0.72, 0], turn: [0, 0, Math.PI / 2] }),
  ...[-1, 1].map((side) => pill(0.03, 0.25, PALETTE.steel, { at: [side * 0.36, 0.57, 0] })), ball(0.06, PALETTE.sun, { at: [0, 0.26, 0.26] }, 6),
  // A wrench that sticks out
  pill(0.035, 0.5, PALETTE.steel, { at: [0.2, 0.6, 0.12], turn: [0.3, 0, -0.5] }), ring(0.08, 0.035, PALETTE.steel, { at: [0.36, 0.86, 0.2], turn: [0.3, 0, -0.5] }, Math.PI * 1.5),
];

/** A bunch of toy balloons that carries a parcel. It hangs around arenas where nobody could mistake it for ground. */
export const createBalloonBunch = (variant: number): THREE.BufferGeometry[] => [
  ...(variant % 2 ? createCrate(0.85, '#e8bf86') : createBarrel(PALETTE.sun)),
  ...Array.from({ length: 5 }, (_, balloon) => {
    const angle = balloon * 1.257 + variant;
    const [x, y, z] = [Math.cos(angle) * (balloon ? 0.72 : 0), 2.9 + (balloon % 3) * 0.55, Math.sin(angle) * (balloon ? 0.72 : 0)];
    return [
      ball(0.6, FLAG_COLORS[(balloon + variant) % FLAG_COLORS.length]!, { at: [x, y, z], scale: [1, 1.18, 1] }, 18), paint(place(new THREE.ConeGeometry(0.1, 0.14, 5), { at: [x, y - 0.76, z] }), FLAG_COLORS[(balloon + variant) % FLAG_COLORS.length]!),
      pill(0.014, y - 1.75, PALETTE.cream, { at: [x / 2, (y - 0.8 + 1) / 2, z / 2], turn: [z / (y - 1.8), 0, -x / (y - 1.8)] }), ball(0.1, '#ffffff', { at: [x - 0.22, y + 0.3, z + 0.42], scale: [1, 1.5, 0.5] }, 6),
    ];
  }).flat(),
];

/** A signpost with boards that point in different directions. */
export const createSignpost = (): THREE.BufferGeometry[] => [
  pill(0.09, 2.5, PALETTE.cream, { at: [0, 1.25, 0] }), ball(0.17, PALETTE.sun, { at: [0, 2.68, 0] }, 8),
  ...([[2.25, 0.35, PALETTE.coral], [1.75, -0.5, PALETTE.cobalt], [1.25, 0.12, PALETTE.mint]] as const).flatMap(([y, turn, color], index) => {
    const side = index % 2 ? -1 : 1;
    return [
      place(block(1.2, 0.34, 0.1, 0.04, color, { at: [side * 0.42, 0, 0.1] }, 1), { at: [0, y, 0], turn: [0, turn, 0] }),
      place(paint(place(new THREE.ConeGeometry(0.26, 0.3, 3), { at: [side * 1.12, 0, 0.1], turn: [0, 0, -side * Math.PI / 2], scale: [1, 1, 0.2] }), color), { at: [0, y, 0], turn: [0, turn, 0] }),
      place(block(0.7, 0.07, 0.03, 0.01, PALETTE.cream, { at: [side * 0.38, 0, 0.16] }, 1), { at: [0, y, 0], turn: [0, turn, 0] }),
    ];
  }),
];

/** Heads of bolts in a row from one point to another. They look to `side`, an angle around the y axis, or up without one. */
export function createBolts(from: Point, to: Point, count: number, side: number | null, color: string = PALETTE.steel, radius = 0.07): THREE.BufferGeometry[] {
  return Array.from({ length: count }, (_, bolt) => {
    const { x, y, z } = new THREE.Vector3(...from).lerp(new THREE.Vector3(...to), count === 1 ? 0.5 : bolt / (count - 1));
    return ball(radius, color, { at: [x, y, z], turn: [0, side ?? 0, 0], scale: side === null ? [1, 0.5, 1] : [1, 1, 0.5] }, 6);
  });
}

/** Scatters small plants over a meadow. `getPlace` turns two numbers from 0 to 1 into a place, or `null` where nothing may grow. */
export function createMeadow(count: number, random: () => number, getPlace: (first: number, second: number) => Point | null): THREE.BufferGeometry[] {
  const parts: THREE.BufferGeometry[] = [];
  for (let plant = 0; plant < count; plant++) {
    const spot = getPlace(random(), random());
    const chance = random();
    if (!spot) continue;
    if (plant % 7 === 3) parts.push(...createBlossom(spot, ['#ffffff', PALETTE.sun, '#ff8f9e', '#b58cff'][Math.floor(chance * 4)]!, 0.9 + chance * 0.5));
    else if (plant % 11 === 5) parts.push(createPebble(spot, chance));
    else parts.push(...createTuft(spot, chance, 0.9 + chance * 0.7));
  }
  return parts;
}
