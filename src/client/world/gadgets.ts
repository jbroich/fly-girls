import * as THREE from 'three';
import type { Vec3 } from '../../shared/math.ts';
import { PALETTE } from '../palette.ts';
import { ball, block, dome, join, paint, pill, place, ring, tube, wrap } from '../shapes.ts';
import type { Placement } from '../shapes.ts';

/* The movable things of the levels that came with the second flight plan, built from code like those in toys.ts. */

const DRAWER_COLORS = [PALETTE.sun, PALETTE.mint, '#8fd4ff', '#ff9d5c', '#b9a4ff'];
const LABEL_COLORS = [PALETTE.coral, PALETTE.sun, PALETTE.mint, '#8fd4ff', '#ff9d8a', '#b9a4ff'];

/** A drawer of a giant tool cabinet. Its lid is where pilots stand, its handle looks to z. */
export function createDrawer({ x, y, z }: Vec3, variant: number): THREE.BufferGeometry {
  const color = DRAWER_COLORS[variant % DRAWER_COLORS.length]!;
  return join([
    block(x * 2, y * 2 - 0.12, z * 2, 0.12, color, { at: [0, -0.06, 0] }),
    block(x * 2 - 0.16, 0.14, z * 2 - 0.16, 0.06, PALETTE.cream, { at: [0, y - 0.07, 0] }),
    pill(0.1, x * 0.9, PALETTE.steel, { at: [0, -0.05, z + 0.17], turn: [0, 0, Math.PI / 2] }),
    ...[-1, 1].map((side) => ball(0.12, PALETTE.steel, { at: [side * x * 0.5, -0.05, z + 0.08] }, 10)),
  ]);
}

/** One step of the cabinet, with a soft rim that shows where it begins. */
export function createCabinet({ x, y, z }: Vec3): THREE.BufferGeometry {
  return join([
    pill(0.13, x * 2 - 0.3, PALETTE.cream, { at: [0, y - 0.05, z], turn: [0, 0, Math.PI / 2] }),
    ...[-1, 1].flatMap((side) => [
      pill(0.11, z * 2 - 0.3, PALETTE.cream, { at: [side * x, y - 0.05, 0], turn: [Math.PI / 2, 0, 0] }),
      block(0.36, y * 2 - 0.5, 0.36, 0.1, PALETTE.petrol, { at: [side * (x - 0.02), -0.2, z - 0.02] }),
    ]),
  ]);
}

/** A giant record. The bright stripe on its label shows how fast it turns. */
export function createRecord(radius: number, halfHeight: number, variant: number): THREE.BufferGeometry {
  const label = LABEL_COLORS[variant % LABEL_COLORS.length]!;
  return join([
    tube(radius, radius, halfHeight * 2, '#2b3350', {}, 48), ring(radius - 0.06, 0.1, label, { at: [0, halfHeight - 0.08, 0], turn: [Math.PI / 2, 0, 0] }),
    // Grooves that catch the light, and between them a broad shiny band
    ...[0.9, 0.78, 0.66, 0.54].map((share) => ring(radius * share, 0.035, '#566195', { at: [0, halfHeight, 0], turn: [Math.PI / 2, 0, 0], scale: [1, 1, 0.5] })),
    ...[0, 1].map((side) => paint(place(new THREE.RingGeometry(radius * 0.42, radius * 0.95, 8, 1, side * Math.PI, 0.35), { at: [0, halfHeight + 0.012, 0], turn: [-Math.PI / 2, 0, 0] }), '#7d89c4')),
    tube(radius * 0.38, radius * 0.38, 0.03, label, { at: [0, halfHeight + 0.015, 0] }, 34),
    paint(place(new THREE.CircleGeometry(radius * 0.36, 12, 0, Math.PI / 2), { at: [0, halfHeight + 0.034, 0], turn: [-Math.PI / 2, 0, 0] }), PALETTE.cream),
    paint(place(new THREE.CircleGeometry(radius * 0.36, 12, Math.PI, Math.PI / 2), { at: [0, halfHeight + 0.034, 0], turn: [-Math.PI / 2, 0, 0] }), PALETTE.cream),
    dome(0.2, Math.PI / 2, PALETTE.steel, { at: [0, halfHeight, 0] }, 14),
  ]);
}

/** The double arm of a record player, from rim to rim across the middle. */
export function createArm({ x, y, z }: Vec3): THREE.BufferGeometry {
  return join([
    pill(z * 0.8, x * 2 - 0.5, PALETTE.cream, { turn: [0, 0, Math.PI / 2] }), ball(y * 1.5, PALETTE.sun, {}, 16), ring(y * 1.3, 0.07, PALETTE.petrol, { at: [0, 0.05, 0], turn: [Math.PI / 2, 0, 0] }),
    ...[-1, 1].flatMap((side) => [
      block(0.95, y * 2.1, z * 3, 0.12, side > 0 ? PALETTE.coral : PALETTE.cobalt, { at: [side * (x - 0.42), 0, 0] }), block(0.5, 0.05, z * 1.6, 0.02, PALETTE.cream, { at: [side * (x - 0.42), y * 1.05, 0] }),
      pill(0.05, 0.4, PALETTE.steel, { at: [side * (x - 0.1), y * 0.4, 0], turn: [0, 0, side * -1.1] }), ...[0.3, 0.55].map((at) => ring(z * 0.95, 0.05, PALETTE.petrol, { at: [side * x * at, 0, 0], turn: [0, Math.PI / 2, 0] })),
    ]),
  ]);
}

const MARBLE_COLORS: readonly (readonly [string, string, string])[] = [['#7fd8ff', '#ff5f6b', '#ffd24a'], ['#b6f2c8', '#2d6bff', '#ffffff'], ['#ffd0e6', '#8a4fe0', '#ffc22e'], ['#ffe6a8', '#ff7a3d', '#1fb883']];

/** A glass marble with a twisted ribbon of color inside. */
export function createMarble(radius: number, variant: number): THREE.BufferGeometry {
  const [glass, first, second] = MARBLE_COLORS[variant % MARBLE_COLORS.length]!;
  const bands = 5;
  return join([
    ball(radius * 0.985, glass, { finish: 'glass' }, 26),
    ...Array.from({ length: bands * 7 }, (_, piece) => {
      const [band, step] = [Math.floor(piece / 7), piece % 7];
      const latitude = ((step + 0.5) / 7 - 0.5) * 2.3;
      const angle = (band / bands) * Math.PI * 2 + latitude * 0.9;
      return ball(radius * 0.2, band % 2 ? first : second, { at: [Math.cos(angle) * Math.cos(latitude) * radius * 0.86, Math.sin(latitude) * radius * 0.86, Math.sin(angle) * Math.cos(latitude) * radius * 0.86], finish: 'glass' }, 8);
    }),
  ]);
}

/** A lifting platform with a striped rim and the long rod that carries it. */
export function createLift({ x, y, z }: Vec3, rodLength: number, variant: number): THREE.BufferGeometry {
  const stripes = 7;
  return join([
    block(x * 2, y * 1.5, z * 2, 0.14, variant % 2 ? '#8fd4ff' : PALETTE.mint, { at: [0, y * 0.25, 0] }), block(x * 2 - 0.5, 0.04, z * 2 - 0.5, 0.02, PALETTE.cream, { at: [0, y + 0.005, 0] }),
    ...[-1, 1].flatMap((side) => Array.from({ length: stripes }, (_, stripe) => block((x * 2) / stripes, 0.24, 0.1, 0.03, stripe % 2 ? PALETTE.sun : PALETTE.ink, { at: [((stripe + 0.5) / stripes - 0.5) * x * 2, y * 0.35, side * z] }))),
    tube(0.42, 0.42, rodLength, PALETTE.steel, { at: [0, -rodLength / 2, 0] }, 18), tube(0.8, 0.6, 0.4, PALETTE.petrol, { at: [0, -y - 0.1, 0] }, 20),
  ]);
}

/** A boxing glove that punches to -x. */
export function createGlove({ x, y, z }: Vec3, variant: number): THREE.BufferGeometry {
  const color = variant % 2 ? PALETTE.cobalt : '#e8365d';
  return join([
    ball(1, color, { at: [-x * 0.25, 0, 0], scale: [x * 1.0, y * 1.25, z * 1.05] }, 26), ball(0.36, color, { at: [-x * 0.45, y * 0.75, z * 0.55], scale: [1.35, 0.9, 1] }, 16),
    tube(y * 0.86, y * 0.72, 0.55, PALETTE.cream, { at: [x * 0.78, 0, 0], turn: [0, 0, Math.PI / 2] }, 22), ring(y * 0.82, 0.08, PALETTE.sun, { at: [x * 0.55, 0, 0], turn: [0, Math.PI / 2, 0] }),
  ]);
}

/** A coil one meter long that stretches along x behind a glove. */
export function createCoil(): THREE.BufferGeometry {
  const turns = 9;
  const points = Array.from({ length: turns * 10 + 1 }, (_, point) => new THREE.Vector3(point / (turns * 10), Math.sin((point / 10) * Math.PI * 2) * 0.33, Math.cos((point / 10) * Math.PI * 2) * 0.33));
  return paint(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points), turns * 12, 0.07, 6), PALETTE.steel);
}

/** A round floor painted like the ring of a circus: wedges around the rim, a broad band, and a star in the middle. */
export function createRoundFloor(radius: number, thickness: number, colors: { rim: readonly [string, string]; band: readonly [string, string]; middle: readonly [string, string] }): THREE.BufferGeometry {
  const columns = Math.max(24, Math.round(radius * 4) * 2);
  const edge = Math.min(0.22, thickness * 0.4);
  const profile: [reach: number, y: number][] = [
    [0.001, 0], [radius * 0.24, 0], [radius * 0.27, 0], [radius * 0.55, 0], [radius * 0.8, 0], [radius * 0.835, 0], [radius - edge, 0], [radius - edge * 0.3, -edge * 0.3], [radius, -edge], [radius, -thickness + edge], [radius - edge, -thickness], [0.001, -thickness],
  ];
  return wrap(columns, profile.length - 1, (column, row) => {
    const angle = (column / columns) * Math.PI * 2;
    const [reach, y] = profile[row]!;
    // Seen from above the corners have to run the other way round.
    return new THREE.Vector3(Math.cos(angle) * reach, y, Math.sin(angle) * reach);
  }, (column, row) => {
    if (row === 1 || row === 4) return PALETTE.cream;
    if (row === 0) return colors.middle[Math.floor((column / columns) * 12) % 2]!;
    if (row < 4) return colors.band[(Math.floor((column / columns) * 24) + (row === 3 ? 1 : 0)) % 2]!;
    return colors.rim[Math.floor(column / 3) % 2]!;
  }, 'leather');
}

/** A bouncy buoy. */
export function createBuoy(radius: number, halfHeight: number, variant: number): THREE.BufferGeometry {
  const color = LABEL_COLORS[(variant * 2) % LABEL_COLORS.length]!;
  return join([
    ...[0, 1, 2].map((tyre) => ring(radius - 0.3, 0.31, tyre === 1 ? PALETTE.cream : color, { at: [0, -halfHeight + 0.32 + tyre * 0.5, 0], turn: [Math.PI / 2, 0, 0] })),
    tube(radius * 0.7, radius * 0.7, halfHeight * 1.8, PALETTE.petrol, {}, 22), dome(radius * 0.72, Math.PI / 2, PALETTE.sun, { at: [0, halfHeight * 0.85, 0], scale: [1, 0.7, 1] }, 20), ball(0.16, PALETTE.coral, { at: [0, halfHeight + 0.4, 0] }, 10),
  ]);
}

/** One arm of a turnstile. */
export function createTurnstileArm({ x, y }: Vec3): THREE.BufferGeometry {
  const parts = 4;
  return join([
    ...Array.from({ length: parts }, (_, part) => tube(y, y, (x * 2) / parts, part % 2 ? PALETTE.cream : PALETTE.coral, { at: [((part + 0.5) / parts - 0.5) * x * 2, 0, 0], turn: [0, 0, Math.PI / 2] }, 14)),
    ball(y * 1.7, PALETTE.sun, { at: [x, 0, 0] }, 14),
  ]);
}

/** A balcony on two legs. Its open side looks to -z, the rail is behind it. */
export function createBalcony({ x, y, z }: Vec3, height: number, variant: number): THREE.BufferGeometry {
  const color = [PALETTE.mint, '#8fd4ff', '#ff9d5c', '#b9a4ff'][variant % 4]!;
  return join([
    block(x * 2, y * 2, z * 2, 0.16, color), block(x * 2 - 0.4, 0.05, z * 2 - 0.4, 0.02, PALETTE.cream, { at: [0, y, 0] }),
    ...[-1, 1].flatMap((side) => [tube(0.28, 0.4, height, PALETTE.petrol, { at: [side * (x - 0.7), -height / 2, 0] }, 16), ring(0.42, 0.1, PALETTE.sun, { at: [side * (x - 0.7), -y - 0.05, 0], turn: [Math.PI / 2, 0, 0] })]),
    ...Array.from({ length: 7 }, (_, flag) => paint(place(new THREE.ConeGeometry(0.26, 0.5, 3), { at: [((flag + 0.5) / 7 - 0.5) * x * 2, -y - 0.3, -z], turn: [Math.PI, 0, 0], scale: [1, 1, 0.15] }), flag % 2 ? PALETTE.coral : PALETTE.sun, 'cloth')),
  ]);
}

/** The scarf that everybody wants: a thick collar around the neck, and a long end that trails behind. */
export function createGoldenCollar(): THREE.BufferGeometry {
  return join([ring(0.27, 0.15, GOLD, { turn: [Math.PI / 2, 0, 0], scale: [1, 1, 0.95], finish: 'cloth' }), ball(0.17, GOLD, { at: [0.08, -0.02, 0.3], finish: 'cloth' }, 14)]);
}

const GOLD = '#ffa800';

/** With sharp edges, for thin parts of things that are there a hundred times. */
function createPlank(size: [number, number, number], color: string, placement: Placement): THREE.BufferGeometry {
  return paint(place(new THREE.BoxGeometry(...size), placement), color, placement.finish);
}

/** Starts at the neck and leads to z, one meter long. A ribbon in waves with cream stripes at its end. */
export function createGoldenTail(): THREE.BufferGeometry {
  const parts = 14;
  const wave = (share: number): number => Math.sin(share * 8.5) * 0.1 * share;
  return join(Array.from({ length: parts }, (_, part) => {
    const [from, to] = [part / parts, (part + 1) / parts];
    const [low, high] = [wave(from), wave(to)];
    return createPlank([0.3 + from * 0.16, 0.075, Math.hypot(1 / parts, high - low) + 0.012], part === parts - 2 || part === parts - 4 ? '#fff3dc' : GOLD, {
      at: [0, (low + high) / 2, (from + to) / 2], turn: [-Math.atan2(high - low, 1 / parts), 0, 0], finish: 'cloth',
    });
  }));
}

/** A paper lantern with six sides, ribs, a dark frame and a tassel. Its top is where pilots stand. Colors are multiplied with those of the instance. */
export function createLantern(inside: number, halfHeight: number): THREE.BufferGeometry {
  // From the middle to a corner, with a small gap to the next one
  const corner = (inside / Math.cos(Math.PI / 6)) * 0.975;
  const layer = (top: number, bottom: number, height: number, color: string, y: number): THREE.BufferGeometry => paint(place(new THREE.CylinderGeometry(top, bottom, height, 6), { at: [0, y, 0] }), color, 'cloth');
  const paper = layer(corner * 0.89, corner * 0.89, 0.02, '#ffffff', halfHeight + 0.006);
  // As if a light was in the middle
  const [position, colors] = [paper.getAttribute('position'), paper.getAttribute('color')];
  for (let vertex = 0; vertex < position.count; vertex++) {
    if (Math.hypot(position.getX(vertex), position.getZ(vertex)) > 0.1) colors.setXYZ(vertex, 0.62, 0.42, 0.42);
  }
  return join([
    layer(corner, corner, 0.14, '#7d4a5c', halfHeight - 0.07), paper,
    ...Array.from({ length: 6 }, (_, rib) => {
      const angle = (rib / 6) * Math.PI * 2;
      return createPlank([0.045, 0.03, corner * 0.86], '#b57f80', { at: [Math.sin(angle) * corner * 0.43, halfHeight + 0.012, Math.cos(angle) * corner * 0.43], turn: [0, angle, 0], finish: 'cloth' });
    }),
    layer(corner * 0.95, corner * 0.8, halfHeight * 1.7, '#d8b0a8', -0.1), layer(corner * 0.84, corner * 0.6, 0.12, '#7d4a5c', -halfHeight - 0.06), layer(0.05, 0.13, 0.55, '#ffd9a0', -halfHeight - 0.36),
  ]);
}
