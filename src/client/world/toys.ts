import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import type { Vec3 } from '../../shared/math.ts';
import { PALETTE } from '../palette.ts';
import { ball, block, buildSimple, dome, join, paint, pill, place, ring, tube } from '../shapes.ts';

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

/** A small flag on a stick for the audience. White, because every copy has its own color. */
export function createCheerFlag(): THREE.BufferGeometry {
  return join([
    paint(new THREE.CylinderGeometry(0.022, 0.022, 0.95, 4, 1, true).translate(0, 0.4, 0), '#ffffff'),
    paint(place(new THREE.PlaneGeometry(0.52, 0.34, 3, 1), { at: [0.27, 0.68, 0] }), '#ffffff', 'cloth'), paint(place(new THREE.PlaneGeometry(0.52, 0.34, 3, 1), { at: [0.27, 0.68, -0.01], turn: [0, Math.PI, 0] }), '#ffffff', 'cloth'),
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
    block(half.x * 2, half.y * 2 - planter, half.z * 1.7, 0.3, '#34b56a', { at: [0, planter / 2 - 0.12, 0], finish: 'grass' }),
    ...Array.from({ length: humps }, (_, hump) => {
      const x = ((hump + 0.5) / humps - 0.5) * half.x * 2;
      return [
        block((half.x * 2) / humps, planter, half.z * 2, 0.12, hump % 2 ? PALETTE.cream : PALETTE.coral, { at: [x, planter / 2 - half.y, 0] }),
        ball(half.x / humps, '#4fd07c', { at: [x, half.y - 0.2, 0], scale: [1.08, 0.8, 0.95], finish: 'grass' }, 12),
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
  // A band of patches, weave on the basket and bags of sand
  parts.push(...buildSimple(() => [
    ring(3.02, 0.07, PALETTE.sun, { at: [0, 1.5, 0], turn: [Math.PI / 2, 0, 0] }), ring(1.35, 0.09, PALETTE.sun, { at: [0, -1.5, 0], turn: [Math.PI / 2, 0, 0] }), ...[-3.72, -3.95, -4.18].map((y) => ring(0.88 + (y + 3.95) * 0.25, 0.03, '#8a5527', { at: [0, y, 0], turn: [Math.PI / 2, 0, 0] })),
    ...[0, 1, 2, 3, 4, 5].flatMap((bag) => [ball(0.17, '#e3c08c', { at: [Math.cos(bag * 1.047) * 0.98, -3.95, Math.sin(bag * 1.047) * 0.98], scale: [1, 1.4, 1], finish: 'cloth' }, 7), pill(0.02, 0.3, PALETTE.ink, { at: [Math.cos(bag * 1.047) * 0.97, -3.65, Math.sin(bag * 1.047) * 0.97] })]),
  ]));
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
    // Goggles and a scarf in the wind, circles on the wings, wires between them, exhausts and a skid
    ...buildSimple(() => [
      ...[-1, 1].flatMap((side) => [
        ring(0.1, 0.035, PALETTE.sun, { at: [side * 0.11, 0.72, -0.09] }), tube(0.42, 0.42, 0.03, PALETTE.coral, { at: [side * 2.25, 0.94, -0.6] }, 14), tube(0.24, 0.24, 0.04, PALETTE.sun, { at: [side * 2.25, 0.945, -0.6] }, 12),
        ...[-1, 1].map((lean) => pill(0.018, 1.5, PALETTE.ink, { at: [side * 1.25, 0.25, -0.6 + lean * 0.2], turn: [0, 0, lean * 0.86] })), pill(0.07, 0.5, PALETTE.steel, { at: [side * 0.5, -0.12, -1.25], turn: [Math.PI / 2 - 0.2, 0, 0] }),
        ...[-0.6, 0.2, 0.9].map((z) => ring(0.6 - Math.abs(z) * 0.12, 0.018, PALETTE.cream, { at: [0, 0, z] })), pill(0.05, 0.6, PALETTE.wood, { at: [side * 0.42, -0.72, -0.7], turn: [0, 0, side * 0.4] }),
      ]),
      block(0.16, 0.05, 0.9, 0.02, PALETTE.sun, { at: [0.1, 0.55, 0.75], turn: [0.15, 0.1, 0], finish: 'cloth' }), pill(0.05, 0.3, PALETTE.wood, { at: [0, -0.4, 1.6], turn: [0.5, 0, 0] }),
    ]),
  ]);
}

/** Fills one opening of a wall. The real ones and the painted ones look the same, that is the joke. */
export function createDoor(half: Vec3): THREE.BufferGeometry {
  const [width, height] = [half.x * 2, half.y * 2];
  const [windowY, face] = [height * 0.24, 0.13];
  return join([
    block(width, height, 0.2, 0.09, PALETTE.coral),
    // A frame of darker boards around it
    ...[-1, 1].flatMap((side) => [
      block(0.17, height * 0.98, 0.27, 0.05, '#d9492c', { at: [side * (width / 2 - 0.1), 0, 0] }, 2), block(width * 0.96, 0.15, 0.27, 0.05, '#d9492c', { at: [0, side * (height / 2 - 0.09), 0] }, 2),
      block(width * 0.36, height * 0.34, 0.3, 0.07, PALETTE.cream, { at: [side * width * 0.2, -height * 0.23, 0] }), block(width * 0.25, height * 0.23, 0.33, 0.05, '#f3dcb4', { at: [side * width * 0.2, -height * 0.23, 0] }, 2),
      // A handle on each side, hinges and rivets
      ring(0.13, 0.05, PALETTE.sun, { at: [side * 0.16, -0.02, side * 0.17] }), ball(0.09, PALETTE.sun, { at: [side * 0.16, 0.1, side * 0.15] }, 8),
      ...[-0.32, 0.32].map((share) => block(0.42, 0.13, 0.31, 0.04, PALETTE.steel, { at: [-width / 2 + 0.24, share * height, 0] }, 1)),
      ...[-0.32, 0.32].flatMap((share) => [0.12, 0.34].map((away) => ball(0.04, PALETTE.ink, { at: [-width / 2 + away, share * height, side * 0.16] }, 5))),
      ring(0.42, 0.09, PALETTE.sun, { at: [0, windowY, side * 0.06] }),
      ...Array.from({ length: 8 }, (_, rivet) => ball(0.032, '#b8771a', { at: [Math.cos(rivet * 0.785) * 0.42, windowY + Math.sin(rivet * 0.785) * 0.42, side * (face + 0.02)] }, 5)),
      pill(0.025, 0.7, PALETTE.sun, { at: [0, windowY, side * 0.14] }), pill(0.025, 0.7, PALETTE.sun, { at: [0, windowY, side * 0.14], turn: [0, 0, Math.PI / 2] }),
      // A light spot on the glass
      pill(0.03, 0.12, '#ffffff', { at: [-0.17, windowY + 0.18, side * 0.135], turn: [0, 0, -0.8] }),
    ]),
    tube(0.4, 0.4, 0.26, '#8fe0ee', { at: [0, windowY, 0], turn: [Math.PI / 2, 0, 0], finish: 'glass' }),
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
    // Grooves of the rubber, a brass plate with the winged propeller, corners of brass and rings on the handle
    ...[0, 1, 2, 3].flatMap((side) => {
      const turn = (side * Math.PI) / 2;
      const put = (part: THREE.BufferGeometry): THREE.BufferGeometry => place(part, { turn: [0, turn, 0] });
      return [
        ...Array.from({ length: 9 }, (_, groove) => put(block(0.12, 0.3, 0.06, 0.02, '#8f2436', { at: [(groove - 4) * size * 0.105, 0.24, half + 0.01] }, 1))),
        put(block(size * 0.46, 0.62, 0.1, 0.05, '#f0b63a', { at: [0, 1.02, half * 1.06 + 0.02], finish: 'metal' }, 1)), put(ball(0.15, PALETTE.coral, { at: [0, 1.02, half * 1.06 + 0.08], scale: [1, 1, 0.4] }, 10)),
        ...[-1, 1].map((wing) => put(pill(0.08, 0.36, PALETTE.cream, { at: [wing * 0.4, 1.05, half * 1.06 + 0.07], turn: [0, 0, wing * 1.42], scale: [1, 1, 0.4] }))),
        put(block(0.5, 1.02, 0.5, 0.08, '#f0b63a', { at: [half * 1.06 - 0.22, 1, half * 1.06 - 0.22], finish: 'metal' }, 1)),
        ...[0.72, 1.28].map((y) => put(ball(0.07, PALETTE.ink, { at: [half * 1.06 - 0.22, y, half * 1.06 + 0.03] }, 6))),
      ];
    }),
    ...([[1.95, 0.98], [3.1, 0.6]] as const).map(([y, radius]) => ring(radius, 0.09, PALETTE.sun, { at: [0, y, 0], turn: [Math.PI / 2, 0, 0] })), ...[5.4, 7.2].map((y) => ring(0.32, 0.08, PALETTE.ink, { at: [0, y, 0], turn: [Math.PI / 2, 0, 0] })),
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

export const ROLLER_PANELS = 20;

/** A roller around the y axis, with stripes so that everybody sees how it turns. */
export function createRoller(radius: number, halfHeight: number, colors: readonly [string, string]): THREE.BufferGeometry {
  const panels = ROLLER_PANELS;
  return join([
    ...Array.from({ length: panels }, (_, panel) => paint(
      new THREE.CylinderGeometry(radius, radius, halfHeight * 2, 3, 1, true, (panel / panels) * Math.PI * 2, (Math.PI * 2) / panels + 0.002), colors[panel % 2]!, 'cloth',
    )),
    ...[-1, 1].flatMap((side) => [
      ring(radius - 0.1, 0.18, PALETTE.cream, { at: [0, side * (halfHeight - 0.1), 0], turn: [Math.PI / 2, 0, 0] }),
      tube(radius - 0.2, radius - 0.2, 0.06, PALETTE.petrol, { at: [0, side * (halfHeight - 0.12), 0] }, 40),
      // Rivets on the rims, and spokes on the faces
      ...Array.from({ length: panels }, (_, rivet) => {
        const angle = (rivet / panels) * Math.PI * 2;
        return ball(0.11, PALETTE.sun, { at: [Math.sin(angle) * (radius - 0.02), side * (halfHeight - 0.16), Math.cos(angle) * (radius - 0.02)], turn: [0, angle, 0], scale: [1, 1, 0.45] }, 7);
      }),
      ...[0, 1, 2, 3].map((spoke) => block(radius * 1.8, 0.09, 0.42, 0.04, colors[spoke % 2]!, { at: [0, side * (halfHeight - 0.08), 0], turn: [0, (spoke * Math.PI) / 4, 0] }, 1)),
      tube(0.9, 0.9, 0.14, PALETTE.sun, { at: [0, side * (halfHeight - 0.05), 0] }, 22),
    ]),
  ]);
}

/** The hub that turns a big airscrew lying on its back. */
export function createTower(radius: number, halfHeight: number): THREE.BufferGeometry {
  return join([
    tube(radius * 0.8, radius, halfHeight * 2, PALETTE.petrol, {}, 30),
    ...[-0.8, 0, 0.8].map((share) => ring(radius * 0.9, 0.12, PALETTE.sun, { at: [0, share * halfHeight, 0], turn: [Math.PI / 2, 0, 0] })),
    dome(radius * 0.92, Math.PI / 2, PALETTE.coral, { at: [0, halfHeight, 0] }, 28), ball(0.3, PALETTE.sun, { at: [0, halfHeight + radius * 0.95, 0] }),
    // Portholes with light behind them, rivets above and below, and a ladder for the mechanics
    ...buildSimple(() => [
      ...Array.from({ length: 6 }, (_, porthole) => {
        const angle = (porthole / 6) * Math.PI * 2;
        const at: [number, number, number] = [Math.sin(angle) * radius * 0.89, halfHeight * 0.4, Math.cos(angle) * radius * 0.89];
        return [ring(0.3, 0.08, PALETTE.sun, { at, turn: [0, angle, 0] }), ball(0.29, '#ffeeb0', { at, turn: [0, angle, 0], scale: [1, 1, 0.3], finish: 'glass' }, 14)];
      }).flat(),
      ...[-0.42, 0.72].flatMap((share) => Array.from({ length: 14 }, (_, rivet) => {
        const angle = (rivet / 14) * Math.PI * 2;
        const reach = radius * (0.9 - share * 0.1);
        return ball(0.075, PALETTE.steel, { at: [Math.sin(angle) * reach, share * halfHeight, Math.cos(angle) * reach] }, 6);
      })),
    ]),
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
    // A zip, pockets, a badge and buttons, seams where the balloon is glued, and the valve somebody blew into
    ...buildSimple(() => [
      pill(0.09, 2.2, PALETTE.sun, { at: [0, 4.75, -2.28], turn: [-0.1, 0, 0] }), pill(0.1, 0.5, PALETTE.wood, { at: [2.42, 7.3, 1.2], turn: [Math.PI / 2, 0, 0] }), ball(0.17, PALETTE.coral, { at: [2.42, 7.3, 1.65] }, 8),
      ...[-1, 1].flatMap((side) => [
        block(0.95, 0.8, 0.22, 0.1, scarf, { at: [side * 1.15, 3.95, -2.02], turn: [0.05, side * -0.5, 0] }), block(1.02, 0.3, 0.28, 0.1, jacket, { at: [side * 1.15, 4.28, -2.03], turn: [0.05, side * -0.5, 0] }), ball(0.11, PALETTE.sun, { at: [side * 1.22, 4.22, -2.2] }, 7),
        ring(1.12, 0.07, PALETTE.cream, { at: [side * 1.05, 1.65, 0], turn: [Math.PI / 2, 0, 0] }), ball(0.3, PALETTE.cream, { at: [side * 0.32 - 1, 5.35, -2.1], scale: [1.4, 0.55, 0.4], turn: [0, 0.4, 0] }, 9),
        place(ring(2.8, 0.05, '#8a5527', {}, Math.PI), { at: [0, 9.1, 0.1], turn: [0.1, Math.PI / 2 + side * 0.6, 0] }), pill(0.07, 0.42, hair, { at: [side * 0.88, 9.72, -2.32], turn: [0, 0, Math.PI / 2 - side * 0.2] }),
      ]),
      ball(0.22, PALETTE.sun, { at: [-1, 5.35, -2.2], scale: [1, 1, 0.5] }, 9),
    ]),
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
    ...Array.from({ length: 8 }, (_, bolt) => ball(0.085, PALETTE.sun, { at: [Math.cos(bolt * 0.785) * radius * 0.86, top, Math.sin(bolt * 0.785) * radius * 0.86], scale: [1, 0.35, 1] }, 7)),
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
