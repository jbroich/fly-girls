import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import type { Vec3 } from '../../shared/math.ts';
import { PALETTE } from '../palette.ts';
import { ball, join, paint, pill, place, ring, tube } from '../shapes.ts';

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

export function createPropeller(halfLength: number): THREE.BufferGeometry {
  const parts = [tube(0.6, 0.72, 0.5, PALETTE.sun, { at: [0, 0.32, 0] }), ball(0.5, PALETTE.coral, { at: [0, 0.6, 0], scale: [1, 0.75, 1] })];
  for (const side of [-1, 1]) {
    for (let part = 0; part < 4; part++) {
      const length = halfLength / 4;
      parts.push(paint(place(new RoundedBoxGeometry(length * 1.03, 0.48, 0.46 + part * 0.07, 3, 0.18), { at: [side * (part + 0.5) * length, 0, 0] }), part % 2 ? PALETTE.cream : PALETTE.coral));
    }
  }
  return join(parts);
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
