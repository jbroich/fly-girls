import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import type { Vec3 } from '../../shared/math.ts';
import { PALETTE } from '../palette.ts';
import { ball, block, dome, join, paint, pill, place, ring, tube } from '../shapes.ts';

/* The movable things of the levels, built from code. */

const SUITCASE_COLORS = ['#ff6b4a', '#2d5bff', '#ffc22e', '#3ecf9b', '#8a4fe0', '#e8365d'];

export function createMailbag(radius: number, halfHeight: number, ropeLength: number): THREE.BufferGeometry {
  return join([
    ball(radius, PALETTE.cobalt, { at: [0, -halfHeight * 0.18, 0], scale: [1, 1.02, 1] }, 24),
    tube(radius * 0.42, radius * 0.78, halfHeight * 0.9, PALETTE.cobalt, { at: [0, halfHeight * 0.62, 0] }),
    ring(radius * 0.46, 0.09, PALETTE.sun, { at: [0, halfHeight * 0.98, 0], turn: [Math.PI / 2, 0, 0] }),
    tube(radius * 0.6, radius * 0.36, 0.3, '#5b80ff', { at: [0, halfHeight * 1.15, 0] }),
    // An envelope on both sides
    ...[-1, 1].flatMap((side) => [
      paint(place(new RoundedBoxGeometry(radius * 0.95, radius * 0.62, 0.12, 2, 0.05), { at: [0, -0.1, side * radius * 0.95] }), PALETTE.cream),
      ball(0.11, PALETTE.coral, { at: [0, -0.08, side * (radius * 0.95 + 0.08)], scale: [1, 1, 0.5] }, 12),
    ]),
    pill(0.055, ropeLength - halfHeight, PALETTE.wood, { at: [0, ropeLength / 2 + halfHeight * 0.4, 0] }),
  ]);
}

export function createSpring(radius: number, halfHeight: number): THREE.BufferGeometry {
  return join([
    tube(radius, radius, halfHeight * 1.2, PALETTE.petrol, { at: [0, -halfHeight * 0.3, 0] }, 28),
    tube(radius * 0.84, radius * 0.88, halfHeight * 1.7, PALETTE.sun, { at: [0, halfHeight * 0.15, 0] }, 28),
    tube(radius * 0.5, radius * 0.5, 0.03, PALETTE.coral, { at: [0, halfHeight, 0] }, 24),
    tube(radius * 0.24, radius * 0.24, 0.04, PALETTE.cream, { at: [0, halfHeight + 0.01, 0] }, 20),
  ]);
}

/** Looks to -z like the pilots. */
export function createGull(): THREE.BufferGeometry {
  return join([
    ball(0.42, '#ffffff', { at: [0, 0.42, 0], scale: [0.92, 1, 1], finish: 'cloth' }, 12),
    ball(0.3, '#ffffff', { at: [0, 0.86, -0.06], finish: 'cloth' }, 12),
    ball(0.31, PALETTE.wood, { at: [0, 0.93, 0], scale: [1, 0.8, 1] }, 10),
    ...[-1, 1].flatMap((side) => [
      ball(0.11, PALETTE.steel, { at: [side * 0.4, 0.5, 0.04], scale: [0.7, 2.2, 1.6], turn: [0, 0, side * 0.5], finish: 'cloth' }, 8),
      ball(0.045, '#1c2a30', { at: [side * 0.12, 0.88, -0.32] }, 6),
      ball(0.08, PALETTE.sun, { at: [side * 0.13, 1.1, -0.2], scale: [1, 1, 0.5] }, 6),
    ]),
    paint(place(new THREE.ConeGeometry(0.085, 0.26, 8), { at: [0, 0.78, -0.42], turn: [-Math.PI / 2, 0, 0] }), '#ff9a3d'),
  ]);
}

export function createSuitcase(half: Vec3, variant: number): THREE.BufferGeometry {
  const color = SUITCASE_COLORS[variant % SUITCASE_COLORS.length]!;
  const box = (x: number, y: number, z: number, radius: number): THREE.BufferGeometry => new RoundedBoxGeometry(x * 2, y * 2, z * 2, 3, radius);
  return join([
    paint(box(half.x, half.y, half.z, 0.16), color),
    ...[-0.5, 0.5].map((share) => paint(place(box(half.x + 0.025, half.y + 0.025, 0.07, 0.04), { at: [0, 0, half.z * share] }), PALETTE.wood)),
    ring(0.2, 0.055, PALETTE.ink, { at: [0, half.y, 0], turn: [0, Math.PI / 2, 0] }, Math.PI),
    ball(0.24, PALETTE.cream, { at: [half.x, 0.06, 0], scale: [0.12, 1, 1] }),
    ball(0.24, PALETTE.sun, { at: [-half.x, -0.05, half.z * 0.1], scale: [0.12, 0.8, 1.1] }),
    // Corners of brass, two locks, and wheels with a long handle for the tall ones that roll
    ...[-1, 1].flatMap((x) => [-1, 1].flatMap((z) => [-1, 1].map((y) => ball(0.13, '#f0b63a', { at: [x * (half.x - 0.05), y * (half.y - 0.05), z * (half.z - 0.05)], finish: 'metal' }, 8)))),
    ...[-0.5, 0.5].flatMap((share) => [-1, 1].map((side) => block(0.06, 0.16, 0.2, 0.03, '#f0b63a', { at: [side * (half.x + 0.03), half.y * 0.55, half.z * share], finish: 'metal' }))),
    ...(half.y < 0.7 ? [] : [
      ...[-1, 1].flatMap((x) => [-1, 1].map((z) => ball(0.17, PALETTE.ink, { at: [x * (half.x - 0.12), -half.y + 0.08, z * (half.z - 0.1)], scale: [1, 1, 0.6] }, 12))),
      ...[-1, 1].map((side) => pill(0.045, 0.7, PALETTE.steel, { at: [half.x * 0.7, half.y + 0.3, side * 0.24] })), pill(0.07, 0.5, PALETTE.ink, { at: [half.x * 0.7, half.y + 0.66, 0], turn: [Math.PI / 2, 0, 0] }),
      ...[-0.45, 0, 0.45].map((share) => block(half.x * 2 + 0.04, 0.06, half.z * 1.5, 0.02, '#ffffff', { at: [0, share * half.y, 0] })),
    ]),
  ]);
}

/** Around the y axis, as the cylinder of the course. */
export function createTyre(radius: number, halfHeight: number): THREE.BufferGeometry {
  const thickness = radius * 0.34;
  return join([
    ring(radius - thickness, thickness, PALETTE.rubber, { turn: [Math.PI / 2, 0, 0], scale: [1, 1, halfHeight / thickness] }),
    ...Array.from({ length: 12 }, (_, tread) => {
      const angle = (tread / 12) * Math.PI * 2;
      return paint(place(new RoundedBoxGeometry(0.12, halfHeight * 1.5, 0.16, 1, 0.04), { at: [Math.cos(angle) * radius * 0.97, 0, Math.sin(angle) * radius * 0.97], turn: [0, -angle, 0] }), '#22303a');
    }),
    tube(radius * 0.5, radius * 0.5, halfHeight * 1.3, PALETTE.sun),
    ...[0, 1, 2].map((spoke) => paint(place(new RoundedBoxGeometry(radius * 0.95, halfHeight * 1.45, 0.14, 1, 0.05), { turn: [0, (spoke * Math.PI) / 3, 0] }), PALETTE.coral)),
  ]);
}

/** The low ones are red. A high one is blue and has lights below, because it is another kind of danger. */
export function createPropeller(halfLength: number, isHigh = false): THREE.BufferGeometry {
  const [color, cap] = isHigh ? [PALETTE.cobalt, PALETTE.sun] : [PALETTE.coral, PALETTE.coral];
  const parts = [tube(0.6, 0.72, 0.5, isHigh ? PALETTE.cream : PALETTE.sun, { at: [0, 0.32, 0] }), ball(0.5, cap, { at: [0, 0.6, 0], scale: [1, 0.75, 1] })];
  for (const side of [-1, 1]) {
    for (let part = 0; part < 4; part++) {
      const length = halfLength / 4;
      parts.push(paint(place(new RoundedBoxGeometry(length * 1.03, 0.48, 0.46 + part * 0.07, 3, 0.18), { at: [side * (part + 0.5) * length, 0, 0] }), part % 2 ? PALETTE.cream : color));
      // Rivets along the blade, and a grip where the parts meet
      parts.push(ball(0.07, PALETTE.sun, { at: [side * (part + 0.5) * length, 0.22, 0.1] }, 6), ball(0.07, PALETTE.sun, { at: [side * (part + 0.5) * length, 0.22, -0.1] }, 6));
      if (isHigh) parts.push(ball(0.11, '#fff2a8', { at: [side * (part + 0.5) * length, -0.24, 0] }, 8));
    }
    parts.push(ball(0.27, PALETTE.ink, { at: [side * (halfLength - 0.02), 0, 0], scale: [0.5, 0.9, 1.1] }, 12));
  }
  return join(parts);
}

/** A clipped hedge in a striped planter, with blossoms. */
export function createHedge(half: Vec3): THREE.BufferGeometry {
  const humps = Math.max(1, Math.round((half.x * 2) / 0.95));
  const planter = 0.42;
  return join([
    block(half.x * 2, half.y * 2 - planter, half.z * 1.7, 0.3, '#34b56a', { at: [0, planter / 2 - 0.12, 0], finish: 'leather' }),
    ...Array.from({ length: humps }, (_, hump) => {
      const x = ((hump + 0.5) / humps - 0.5) * half.x * 2;
      return [
        block((half.x * 2) / humps, planter, half.z * 2, 0.12, hump % 2 ? PALETTE.cream : PALETTE.coral, { at: [x, planter / 2 - half.y, 0] }),
        ball(half.x / humps, '#4fd07c', { at: [x, half.y - 0.2, 0], scale: [1.08, 0.8, 0.95], finish: 'leather' }, 12),
        ...[-1, 1].map((side) => ball(0.12, hump % 2 ? PALETTE.sun : '#ffffff', { at: [x, half.y * (hump % 2 ? 0.35 : -0.1), side * half.z * 0.86] }, 6)),
      ];
    }).flat(),
  ]);
}

export function createCushion(radius: number, halfHeight: number, variant: number): THREE.BufferGeometry {
  const accent = [PALETTE.coral, PALETTE.sun, PALETTE.cobalt, PALETTE.mint][variant % 4]!;
  return join([
    tube(radius * 0.93, radius * 0.86, halfHeight * 1.8, '#fffaf0', { at: [0, -halfHeight * 0.08, 0] }, 30),
    ring(radius * 0.86, halfHeight * 0.52, accent, { turn: [Math.PI / 2, 0, 0], at: [0, halfHeight * 0.35, 0] }),
    tube(radius * 0.45, radius * 0.45, 0.02, accent, { at: [0, halfHeight * 0.85, 0] }, 24),
    ...Array.from({ length: 7 }, (_, puff) => {
      const angle = (puff / 7) * Math.PI * 2;
      return ball(radius * 0.43, '#ffffff', { at: [Math.cos(angle) * radius * 0.62, -halfHeight * 1.15, Math.sin(angle) * radius * 0.62], scale: [1, 0.75, 1], finish: 'fluff' }, 14);
    }),
  ]);
}

export function createBalloon(variant: number): THREE.BufferGeometry {
  const colors = [[PALETTE.coral, PALETTE.cream], [PALETTE.sun, PALETTE.cobalt], [PALETTE.mint, PALETTE.cream], ['#8a4fe0', PALETTE.sun]][variant % 4]!;
  const parts: THREE.BufferGeometry[] = [];
  for (let slice = 0; slice < 12; slice++) {
    parts.push(paint(place(new THREE.SphereGeometry(3, 5, 18, (slice / 12) * Math.PI * 2, Math.PI / 6 + 0.01), { scale: [1, 1.12, 1], at: [0, 1.5, 0] }), colors[slice % 2]!));
  }
  parts.push(tube(0.95, 0.75, 0.8, PALETTE.wood, { at: [0, -3.9, 0] }), ring(0.95, 0.1, PALETTE.cream, { at: [0, -3.5, 0], turn: [Math.PI / 2, 0, 0] }));
  for (const [x, z] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) parts.push(pill(0.035, 1.9, PALETTE.ink, { at: [x * 0.8, -2.5, z * 0.8], turn: [z * 0.18, 0, -x * 0.18] }));
  return join(parts);
}

export function createBiplane(variant: number): THREE.BufferGeometry {
  const color = [PALETTE.coral, PALETTE.cobalt, PALETTE.sun][variant % 3]!;
  const wing = (y: number): THREE.BufferGeometry => paint(place(new RoundedBoxGeometry(6, 0.16, 1.1, 2, 0.08), { at: [0, y, -0.6] }), PALETTE.cream);
  return join([
    ball(0.62, color, { scale: [1, 1, 2.9] }), wing(0.85), wing(-0.35), ball(0.3, PALETTE.sun, { at: [0, 0, -1.8] }),
    ...[-1, 1].flatMap((side) => [pill(0.05, 1, PALETTE.wood, { at: [side * 1.9, 0.25, -0.6] }), ball(0.26, PALETTE.rubber, { at: [side * 0.55, -0.95, -0.7], scale: [0.5, 1, 1] })]),
    paint(place(new RoundedBoxGeometry(2, 0.12, 0.6, 2, 0.06), { at: [0, 0.15, 1.6] }), PALETTE.cream),
    paint(place(new RoundedBoxGeometry(0.12, 0.9, 0.6, 2, 0.06), { at: [0, 0.6, 1.65] }), color),
    ball(0.28, '#f2b98c', { at: [0, 0.62, 0.15] }), ball(0.3, PALETTE.petrol, { at: [0, 0.7, 0.2] }),
  ]);
}

/** Fills one opening of a wall. The real ones and the painted ones look the same, that is the joke. */
export function createDoor(half: Vec3): THREE.BufferGeometry {
  const [width, height] = [half.x * 2, half.y * 2];
  return join([
    block(width, height, 0.2, 0.09, PALETTE.coral),
    ...[-1, 1].flatMap((side) => [
      block(width * 0.4, height * 0.4, 0.3, 0.07, PALETTE.cream, { at: [side * width * 0.225, -height * 0.24, 0] }),
      ring(0.13, 0.05, PALETTE.sun, { at: [side * 0.16, -0.02, side * 0.17] }),
    ]),
    ring(0.42, 0.09, PALETTE.sun, { at: [0, height * 0.24, 0] }), tube(0.4, 0.4, 0.26, '#8fe0ee', { at: [0, height * 0.24, 0], turn: [Math.PI / 2, 0, 0], finish: 'glass' }),
  ]);
}

/** One meter of a spring that leads to positive z. A dummy door sits on its end. */
export function createDoorCoil(): THREE.BufferGeometry {
  const turns = 5;
  return join(Array.from({ length: turns * 2 }, (_, half) => ring(0.42, 0.07, half % 2 ? PALETTE.steel : PALETTE.sun, { at: [0, 0, (half + 0.5) / (turns * 2)], turn: [half % 2 ? 0.1 : -0.1, 0, 0] })));
}

/** A rubber stamp that hangs on its handle. Its origin is the middle of the rubber below. */
export function createStamp(half: number): THREE.BufferGeometry {
  const size = half * 2;
  return join([
    block(size, 0.5, size, 0.16, '#c93a4e', { at: [0, 0.25, 0] }),
    block(size * 1.06, 1.1, size * 1.06, 0.3, PALETTE.wood, { at: [0, 1, 0] }),
    block(size * 0.8, 0.5, size * 0.8, 0.2, PALETTE.sun, { at: [0, 1.75, 0] }),
    tube(0.55, 0.95, 1.3, PALETTE.wood, { at: [0, 2.5, 0] }), ball(1.05, PALETTE.coral, { at: [0, 3.5, 0], scale: [1, 0.82, 1] }, 24),
    tube(0.3, 0.3, 9, PALETTE.steel, { at: [0, 8, 0] }),
  ]);
}

/** A blade that is as long as the whole platform is wide, striped like a barrier. */
export function createLongBlade(halfLength: number, halfHeight: number, halfDepth: number, colors: readonly [string, string]): THREE.BufferGeometry {
  const count = 10;
  const length = halfLength / count;
  return join([-1, 1].flatMap((side) => Array.from({ length: count }, (_, part) => (
    block(length * 1.02, halfHeight * 2, halfDepth * 2, 0.14, colors[part % 2]!, { at: [side * (part + 0.5) * length, 0, 0] })
  ))));
}

/** A roller around the y axis, with stripes so that everybody sees how it turns. */
export function createRoller(radius: number, halfHeight: number, colors: readonly [string, string]): THREE.BufferGeometry {
  const panels = 20;
  return join([
    ...Array.from({ length: panels }, (_, panel) => paint(
      new THREE.CylinderGeometry(radius, radius, halfHeight * 2, 3, 1, true, (panel / panels) * Math.PI * 2, (Math.PI * 2) / panels + 0.002), colors[panel % 2]!, 'cloth',
    )),
    ...[-1, 1].flatMap((side) => [
      ring(radius - 0.1, 0.18, PALETTE.cream, { at: [0, side * (halfHeight - 0.1), 0], turn: [Math.PI / 2, 0, 0] }),
      tube(radius - 0.2, radius - 0.2, 0.06, PALETTE.petrol, { at: [0, side * (halfHeight - 0.12), 0] }, 40),
    ]),
  ]);
}

/** The hub that turns a big airscrew lying on its back. */
export function createTower(radius: number, halfHeight: number): THREE.BufferGeometry {
  return join([
    tube(radius * 0.8, radius, halfHeight * 2, PALETTE.petrol, {}, 30),
    ...[-0.8, 0, 0.8].map((share) => ring(radius * 0.9, 0.12, PALETTE.sun, { at: [0, share * halfHeight, 0], turn: [Math.PI / 2, 0, 0] })),
    dome(radius * 0.92, Math.PI / 2, PALETTE.coral, { at: [0, halfHeight, 0] }, 28), ball(0.3, PALETTE.sun, { at: [0, halfHeight + radius * 0.95, 0] }),
  ]);
}

/** An inflated pilot as tall as a house, with one arm up. She looks to -z like the real ones and stands on y = 0. */
export function createGiantPilot(jacket: string, scarf: string, hair: string): THREE.BufferGeometry {
  const skin = '#ffd9b8';
  return join([
    ...[-1, 1].flatMap((side) => [ball(1.25, '#5a3f37', { at: [side * 1.15, 0.8, -0.35], scale: [1, 0.85, 1.45] }), tube(0.95, 1.05, 1.5, jacket, { at: [side * 1.05, 2, 0] })]),
    ball(2.5, jacket, { at: [0, 4.2, 0], scale: [1, 1.12, 0.9] }, 28), ring(1.65, 0.42, scarf, { at: [0, 6.35, 0], turn: [Math.PI / 2, 0, 0] }),
    ring(2.42, 0.2, PALETTE.wood, { at: [0, 3.3, 0], turn: [Math.PI / 2, 0, 0], scale: [1, 0.92, 1] }), ball(0.42, PALETTE.sun, { at: [0, 3.3, -2.3], scale: [1.2, 1, 0.5] }),
    pill(0.72, 2.6, jacket, { at: [2.9, 6.1, 0], turn: [0, 0, -0.75] }), ball(0.85, PALETTE.cream, { at: [4.2, 7.6, 0] }),
    pill(0.72, 2.2, jacket, { at: [-2.7, 3.9, 0], turn: [0, 0, -0.55] }), ball(0.85, PALETTE.cream, { at: [-3.55, 2.5, 0] }),
    ball(2.6, skin, { at: [0, 9, 0], scale: [1, 0.94, 0.95] }, 30), dome(2.78, 1.72, PALETTE.wood, { at: [0, 9.1, 0.1], turn: [0.55, 0, 0] }, 30),
    ...[-1, 1].flatMap((side) => [
      ball(0.3, PALETTE.ink, { at: [side * 0.85, 8.9, -2.3], scale: [0.8, 1.35, 0.5] }), ball(0.42, '#ff9d8a', { at: [side * 1.5, 8.2, -2], scale: [1.1, 0.7, 0.4] }),
      ring(0.82, 0.24, PALETTE.ink, { at: [side * 0.95, 10.65, -2.05], turn: [-0.45, 0, 0] }), ball(0.8, '#9fe4f2', { at: [side * 0.95, 10.65, -1.98], scale: [1, 1, 0.35], turn: [-0.45, 0, 0], finish: 'glass' }),
      ball(0.85, hair, { at: [side * 2.35, 7.7, 0.5] }), ball(0.62, hair, { at: [side * 2.6, 6.6, 0.45] }),
    ]),
    ring(0.6, 0.11, '#a9483b', { at: [0, 8.15, -2.42], turn: [0.15, 0, Math.PI] }, Math.PI),
    ...[-1, 1].map((side) => pill(0.4, 1.9, scarf, { at: [side * 0.7 + 0.6, 5.6, 2.3], turn: [0.9, 0, side * 0.35], scale: [1, 1, 0.4] })),
  ]);
}

/** Flies to -z like the planes. */
export function createAirship(): THREE.BufferGeometry {
  const slices = 14;
  return join([
    ...Array.from({ length: slices }, (_, slice) => paint(place(new THREE.SphereGeometry(4, 5, 22, (slice / slices) * Math.PI * 2, (Math.PI * 2) / slices + 0.01), { turn: [Math.PI / 2, 0, 0], scale: [1, 1, 2.5] }), slice % 2 ? PALETTE.cream : PALETTE.coral)),
    ball(0.9, PALETTE.sun, { at: [0, 0, -9.8], scale: [1, 1, 0.7] }),
    block(1.9, 1.7, 5, 0.6, PALETTE.wood, { at: [0, -4.5, 0] }), ...[-1.5, 0, 1.5].map((z) => ball(0.42, '#9fe4f2', { at: [0, -4.4, z], scale: [2.4, 1, 1], finish: 'glass' })),
    ...[0, 1, 2, 3].map((fin) => block(0.3, 3.4, 3.2, 0.14, fin % 2 ? PALETTE.sun : PALETTE.cobalt, { at: [Math.sin((fin * Math.PI) / 2) * 3.3, Math.cos((fin * Math.PI) / 2) * 3.3, 7.6], turn: [0, 0, (-fin * Math.PI) / 2] })),
  ]);
}

/** A piston of the big engine. Its top is where pilots stand. */
export function createPiston(radius: number, halfHeight: number): THREE.BufferGeometry {
  const top = halfHeight;
  return join([
    tube(radius, radius, 0.42, PALETTE.cream, { at: [0, top - 0.21, 0] }, 34), tube(radius * 0.72, radius * 0.72, 0.02, PALETTE.coral, { at: [0, top + 0.005, 0] }, 30),
    tube(radius * 0.42, radius * 0.42, 0.03, PALETTE.cream, { at: [0, top + 0.01, 0] }, 26), tube(radius * 0.9, radius * 0.9, halfHeight * 2 - 0.4, PALETTE.steel, { at: [0, -0.2, 0] }, 30),
    ...[0.55, 0.95, 1.35].map((down) => ring(radius * 0.92, 0.075, PALETTE.ink, { at: [0, top - down, 0], turn: [Math.PI / 2, 0, 0] })),
  ]);
}

/** An engine on the wing of a plane that points upwards. The propeller turns above it. */
export function createEngine(color: string): THREE.BufferGeometry {
  return join([
    tube(2.3, 2.6, 4.2, color, { at: [0, -2.4, 0] }, 28), dome(2.6, Math.PI / 2, color, { at: [0, -4.4, 0], turn: [Math.PI, 0, 0], scale: [1, 1.9, 1] }),
    ring(2.15, 0.36, PALETTE.cream, { at: [0, -0.3, 0], turn: [Math.PI / 2, 0, 0] }), tube(1.8, 1.8, 0.1, PALETTE.ink, { at: [0, -0.4, 0] }, 26),
    ...Array.from({ length: 7 }, (_, part) => pill(0.24, 1, PALETTE.steel, { at: [Math.cos((part / 7) * Math.PI * 2) * 1.2, -0.2, Math.sin((part / 7) * Math.PI * 2) * 1.2], turn: [Math.PI / 2, 0, -(part / 7) * Math.PI * 2 + Math.PI / 2] })),
  ]);
}

export function createLyingPropeller(halfLength: number): THREE.BufferGeometry {
  return join([
    dome(0.8, Math.PI / 2, PALETTE.sun, { scale: [1, 1.7, 1] }),
    ...[0, 1, 2].flatMap((blade) => {
      const angle = (blade / 3) * Math.PI * 2;
      return [0.32, 0.68].map((share, part) => block(halfLength * 0.4, 0.16, 0.95 - part * 0.2, 0.07, part ? PALETTE.coral : PALETTE.cream, { at: [Math.cos(angle) * halfLength * (share + 0.05), 0.35, -Math.sin(angle) * halfLength * (share + 0.05)], turn: [0.25, angle, 0] }));
    }),
  ]);
}
