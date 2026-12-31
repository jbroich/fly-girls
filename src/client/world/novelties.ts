import * as THREE from 'three';
import type { Vec3 } from '../../shared/math.ts';
import { PALETTE } from '../palette.ts';
import { ball, block, dome, join, paint, pill, place, ring, tube, wrap } from '../shapes.ts';

/* The movable things of the plane wash, the pinball table, the alarm clocks and the paper snakes. */

const FOAM = '#ffffff';
const YELLOW = '#ffd23a';

// ---------------------------------------------------------------- Waschstraße

/** A sponge with pores, a rough green side below and foam on top. */
export function createSponge({ x, y, z }: Vec3, variant: number): THREE.BufferGeometry {
  const color = [YELLOW, '#ff9fc4', '#8fd4ff'][variant % 3]!;
  const pore = ['#e0a81a', '#e0709e', '#5aa9dc'][variant % 3]!;
  const pores = [[-0.62, 0.3, 0.16], [-0.2, -0.32, 0.12], [0.25, 0.25, 0.18], [0.66, -0.2, 0.14], [-0.8, -0.35, 0.1], [0.05, 0.62, 0.09]] as const;
  return join([
    block(x * 2, y * 1.5, z * 2, 0.2, color, { at: [0, y * 0.25, 0], finish: 'cloth' }), block(x * 2 + 0.05, y * 0.5, z * 2 + 0.05, 0.1, '#2f9f6a', { at: [0, -y * 0.72, 0], finish: 'cloth' }),
    ...[-1, 1].flatMap((side) => pores.map(([across, up, size]) => ball(size, pore, { at: [across * x, y * (0.25 + up * 0.8), side * z], scale: [1.2, 1, 0.25], finish: 'cloth' }, 8))),
    ...[[-0.6, 0.34], [-0.2, 0.46], [0.24, 0.38], [0.62, 0.3]].map(([across, size]) => ball(size!, FOAM, { at: [across! * x, y * 0.95, (across! * 7) % 0.4], scale: [1.2, 0.6, 1], finish: 'fluff' }, 10)),
  ]);
}

/** Bristles in two colors that wind around a pole, along the y axis. */
export function createBrush(radius: number, height: number, colors: readonly [string, string]): THREE.BufferGeometry {
  const columns = 40;
  const rows = Math.max(8, Math.round(height * 3.2));
  const bristles = wrap(columns, rows, (column, row) => {
    const share = row / rows;
    const angle = (column / columns) * Math.PI * 2;
    // Every second bristle is shorter, and at both ends they lean inwards.
    const end = Math.min(1, Math.min(share, 1 - share) * rows * 0.45 + 0.35);
    const reach = radius * end * (column % 2 ? 0.8 : 1.03) * (row % 2 ? 0.9 : 1);
    return new THREE.Vector3(Math.cos(angle) * reach, (0.5 - share) * height, -Math.sin(angle) * reach);
  }, (column, row) => colors[Math.floor((column / columns) * 6 + (row / rows) * height * 0.9) % 2]!, 'cloth');
  return join([
    bristles,
    ...[-1, 1].flatMap((side) => [
      tube(radius * 0.42, radius * 0.42, 0.24, PALETTE.steel, { at: [0, side * (height / 2 - 0.06), 0] }, 22), tube(radius * 0.36, radius * 0.36, 0.02, colors[1], { at: [0, side * (height / 2 + 0.07), 0] }, 20), ball(radius * 0.16, PALETTE.sun, { at: [0, side * (height / 2 + 0.08), 0], scale: [1, 0.6, 1] }, 12),
    ]),
  ]);
}

/** A rubber duck with goggles on a flat back, where pilots stand. It swims to +x. */
export function createDuck(radius: number, halfHeight: number, variant: number): THREE.BufferGeometry {
  const color = [YELLOW, '#ffb23c', '#ffe06a'][variant % 3]!;
  const head = radius + 0.24;
  return join([
    tube(radius, radius * 0.96, 0.34, color, { at: [0, halfHeight - 0.17, 0] }, 40), ring(radius - 0.08, 0.17, color, { at: [0, halfHeight - 0.16, 0], turn: [Math.PI / 2, 0, 0] }), ball(radius * 1.02, color, { at: [0, halfHeight - 0.2, 0], scale: [1.08, 0.62, 1] }, 26).translate(0, -0.3, 0),
    tube(radius * 0.72, radius * 0.72, 0.03, PALETTE.cream, { at: [0, halfHeight + 0.006, 0] }, 34), tube(radius * 0.5, radius * 0.5, 0.03, color, { at: [0, halfHeight + 0.014, 0] }, 30),
    ball(0.72, color, { at: [head, halfHeight + 0.78, 0] }, 20), tube(0.42, 0.6, 0.7, color, { at: [head - 0.14, halfHeight + 0.12, 0] }, 18), ball(0.38, '#ff7a3d', { at: [head + 0.74, halfHeight + 0.66, 0], scale: [1.25, 0.42, 1.1] }, 14),
    // A flying cap, because everybody here flies
    dome(0.77, Math.PI * 0.42, PALETTE.wood, { at: [head - 0.02, halfHeight + 0.8, 0] }, 18),
    ...[-1, 1].flatMap((side) => [
      ring(0.21, 0.07, PALETTE.cream, { at: [head + 0.55, halfHeight + 1.16, side * 0.26], turn: [0, Math.PI / 2, 0.35] }), ball(0.13, PALETTE.ink, { at: [head + 0.62, halfHeight + 0.86, side * 0.32] }, 10),
      ball(0.62, color, { at: [-0.1, halfHeight - 0.36, side * (radius * 0.94)], scale: [1.5, 0.62, 0.42], turn: [0, 0, 0.12] }, 16),
    ]),
    ball(0.46, color, { at: [-radius - 0.18, halfHeight - 0.02, 0], scale: [1, 0.7, 0.8], turn: [0, 0, -0.7] }, 14),
  ]);
}

/** Many small bubbles that stick together. */
export function createFoamBall(radius: number): THREE.BufferGeometry {
  const bubbles = 16;
  return join([
    ball(radius * 0.84, FOAM, { finish: 'fluff' }, 16),
    ...Array.from({ length: bubbles }, (_, bubble) => {
      const height = 1 - ((bubble + 0.5) / bubbles) * 2;
      const [angle, away] = [bubble * 2.4, Math.sqrt(1 - height ** 2)];
      return ball(radius * (0.3 + (bubble % 3) * 0.06), ['#ffffff', '#e6f5ff', '#ffeaf4'][bubble % 3]!, { at: [Math.cos(angle) * away * radius * 0.74, height * radius * 0.74, Math.sin(angle) * away * radius * 0.74], finish: 'fluff' }, 9);
    }),
  ]);
}

/** A bottle of shampoo as tall as a house. Its foot is at y = 0. */
export function createBottle(height: number, colors: readonly [string, string]): THREE.BufferGeometry {
  const radius = height * 0.2;
  return join([
    tube(radius, radius * 1.05, height * 0.68, colors[0], { at: [0, height * 0.34, 0], scale: [1, 1, 0.72] }, 30), dome(radius, Math.PI / 2, colors[0], { at: [0, height * 0.68, 0], scale: [1, 0.6, 0.72] }, 28),
    tube(radius * 1.03, radius * 1.06, height * 0.34, PALETTE.cream, { at: [0, height * 0.36, 0], scale: [1, 1, 0.74] }, 30), ball(radius * 0.55, colors[1], { at: [0, height * 0.36, radius * 0.72], scale: [1, 1, 0.16] }, 20), ball(radius * 0.16, FOAM, { at: [-radius * 0.18, height * 0.4, radius * 0.8], scale: [1.2, 1, 0.3] }, 10),
    tube(radius * 0.34, radius * 0.42, height * 0.1, colors[1], { at: [0, height * 0.84, 0] }, 20), pill(radius * 0.12, height * 0.1, PALETTE.steel, { at: [0, height * 0.92, 0] }), pill(radius * 0.2, radius * 0.95, colors[1], { at: [radius * 0.28, height, 0], turn: [0, 0, Math.PI / 2] }),
  ]);
}

/** Where the water comes from: a box with a wide mouth that looks to +x. */
export function createNozzle(height: number, halfWidth: number): THREE.BufferGeometry {
  return join([
    block(1.2, height, halfWidth * 2 + 0.7, 0.24, PALETTE.cobalt, { at: [-0.7, height / 2, 0] }), block(1.4, 0.3, halfWidth * 2 + 0.95, 0.12, PALETTE.sun, { at: [-0.7, height, 0] }), pill(0.32, 12, PALETTE.steel, { at: [-0.9, -6, 0] }),
    ...[0.3, 0.58, 0.86].map((share) => tube(0.3, 0.2, 0.5, PALETTE.steel, { at: [0.05, height * share, 0], turn: [0, 0, -Math.PI / 2], scale: [1, 1, (halfWidth * 2) / 0.62] }, 16)),
  ]);
}

// ---------------------------------------------------------------- Flipper

const BUMPER_COLORS = [['#ff3f7f', '#ffd23a'], ['#19c4ff', '#fff3dc'], ['#8a4fe0', '#ffc22e'], ['#ff8a2a', '#fff3dc']] as const;

/** Throws back whatever touches it. The ring in the middle is drawn on its own, because it lights up. */
export function createPopBumper(radius: number, height: number, variant: number): THREE.BufferGeometry {
  const [color, star] = BUMPER_COLORS[variant % BUMPER_COLORS.length]!;
  const top = height / 2;
  return join([
    tube(radius * 0.96, radius * 1.02, 0.26, PALETTE.ink, { at: [0, -top + 0.13, 0] }, 34), tube(radius * 0.72, radius * 0.8, height - 0.4, PALETTE.cream, { at: [0, -0.05, 0] }, 30),
    ring(radius * 0.88, 0.13, color, { at: [0, -top + 0.42, 0], turn: [Math.PI / 2, 0, 0], finish: 'rubber' }), dome(radius * 1.02, Math.PI / 2, color, { at: [0, top - 0.42, 0], scale: [1, 0.42, 1] }, 34), tube(radius * 1.02, radius * 0.94, 0.14, PALETTE.sun, { at: [0, top - 0.46, 0] }, 34),
    ...Array.from({ length: 5 }, (_, ray) => ball(radius * 0.26, star, { at: [Math.cos((ray / 5) * Math.PI * 2) * radius * 0.42, top - 0.13, -Math.sin((ray / 5) * Math.PI * 2) * radius * 0.42], scale: [1.5, 0.3, 0.6], turn: [0, (ray / 5) * Math.PI * 2, 0] }, 10)),
    ball(radius * 0.22, star, { at: [0, top + 0.02, 0], scale: [1, 0.5, 1] }, 12),
  ]);
}

/** A rubber band between two posts, along the x axis. */
export function createSling({ x, y, z }: Vec3): THREE.BufferGeometry {
  return join([
    ...[-1, 1].flatMap((side) => [tube(z * 0.95, z * 1.05, y * 2, PALETTE.cream, { at: [side * (x - z), 0, 0] }, 20), ball(z * 0.95, '#ff3f7f', { at: [side * (x - z), y, 0], scale: [1, 0.55, 1] }, 16)]),
    ...[-0.35, 0.3].map((height) => pill(z * 0.62, x * 2 - z * 2, '#19c4ff', { at: [0, y * height, 0], turn: [0, 0, Math.PI / 2], finish: 'rubber' })), block(x * 2 - z * 2, y * 1.1, z * 0.7, 0.08, PALETTE.ink, { at: [0, 0, 0] }),
  ]);
}

/** A flipper that turns around its thick end. `side` is where its pivot is. */
export function createFlipper({ x, y, z }: Vec3, side: number): THREE.BufferGeometry {
  const parts = 7;
  return join([
    ...Array.from({ length: parts }, (_, part) => {
      const share = part / (parts - 1);
      return tube(z * (1.25 - share * 0.55), z * (1.25 - share * 0.55), y * 2, '#ff4f5e', { at: [side * (x * 0.93 - share * x * 1.86), 0, 0] }, 18);
    }),
    block(x * 1.9, y * 1.96, z * 1.7, 0.2, '#ff4f5e'), block(x * 1.86, y * 0.7, z * 2.02, 0.16, PALETTE.cream, { finish: 'rubber' }), block(x * 1.5, 0.05, z * 0.7, 0.02, PALETTE.sun, { at: [0, y, 0] }), tube(z * 0.72, z * 0.72, 0.16, PALETTE.steel, { at: [side * x * 0.92, y + 0.05, 0] }, 20),
  ]);
}

/** A ball of steel with a groove, so that one sees it roll. */
export function createSteelBall(radius: number): THREE.BufferGeometry {
  return join([ball(radius, '#dfe8f2', { finish: 'metal' }, 30), ...[0, 1].map((side) => ring(radius * 0.99, radius * 0.045, '#7f93b8', { turn: [side * 1.2, side * 0.6, 0], finish: 'metal' }))]);
}

// ---------------------------------------------------------------- Weckeralarm

/** A hand of the giant clock along the x axis, its pivot at -x. */
export function createClockHand({ x, y, z }: Vec3, isLong: boolean): THREE.BufferGeometry {
  const color = isLong ? '#e8365d' : PALETTE.cobalt;
  const tip = paint(place(new THREE.ConeGeometry(z * 2.3, 1.5, 4), { at: [x - 0.72, 0, 0], turn: [0, 0, -Math.PI / 2], scale: [1, 1, 1] }), color);
  return join([
    block(x * 2 - 1.2, y * 1.8, z * 1.7, 0.16, color, { at: [-0.5, 0, 0] }), block(x * 2 - 2.4, 0.05, z * 0.7, 0.02, PALETTE.cream, { at: [-0.5, y * 0.9, 0] }), place(tip, { scale: [1, y / z / 1.3, 1] }),
    ring(z * 1.5, 0.12, PALETTE.sun, { at: [x * 0.45, y * 0.2, 0], turn: [Math.PI / 2, 0, 0] }),
  ]);
}

/** A flat cog that carries whoever stands on it. */
export function createCog(radius: number, halfHeight: number, variant: number): THREE.BufferGeometry {
  const color = variant % 2 ? '#e89a3a' : '#c9d6e6';
  const teeth = 14;
  return join([
    tube(radius * 0.93, radius * 0.93, halfHeight * 2, color, {}, 42), ...Array.from({ length: teeth }, (_, tooth) => {
      const angle = (tooth / teeth) * Math.PI * 2;
      return block(0.5, halfHeight * 1.9, 0.52, 0.1, color, { at: [Math.cos(angle) * (radius - 0.12), 0, -Math.sin(angle) * (radius - 0.12)], turn: [0, angle, 0] });
    }),
    ring(radius * 0.72, 0.07, PALETTE.ink, { at: [0, halfHeight, 0], turn: [Math.PI / 2, 0, 0], scale: [1, 1, 0.4] }),
    ...Array.from({ length: 6 }, (_, hole) => tube(radius * 0.13, radius * 0.13, 0.03, hole % 3 ? PALETTE.petrol : PALETTE.coral, { at: [Math.cos((hole / 6) * Math.PI * 2) * radius * 0.46, halfHeight + 0.008, -Math.sin((hole / 6) * Math.PI * 2) * radius * 0.46] }, 16)),
    dome(0.3, Math.PI / 2, PALETTE.sun, { at: [0, halfHeight, 0], scale: [1, 0.4, 1] }, 16),
  ]);
}

/** One of the big bells of an alarm clock. */
export function createBell(radius: number, height: number, variant: number): THREE.BufferGeometry {
  const color = [PALETTE.sun, '#ff8a6d', PALETTE.mint, '#8fd4ff'][variant % 4]!;
  const top = height / 2;
  return join([
    tube(radius * 0.5, radius * 0.62, height * 0.4, PALETTE.petrol, { at: [0, -top + height * 0.2, 0] }, 24), dome(radius * 1.02, Math.PI / 2, color, { at: [0, -top + height * 0.34, 0], scale: [1, 0.98, 1] }, 34), ring(radius * 0.98, 0.12, PALETTE.cream, { at: [0, -top + height * 0.35, 0], turn: [Math.PI / 2, 0, 0] }),
    ball(0.24, PALETTE.ink, { at: [0, top + 0.12, 0] }, 14), ball(radius * 0.3, FOAM, { at: [-radius * 0.35, top - height * 0.22, radius * 0.5], scale: [1, 0.8, 0.4], turn: [0.6, -0.5, 0] }, 10),
  ]);
}

/** What nobody wants to have: small, red and with two bells on top. Its middle is at y = 0. */
export function createAlarmClock(): THREE.BufferGeometry {
  return join([
    tube(0.36, 0.36, 0.26, '#f01818', { turn: [Math.PI / 2, 0, 0] }, 26), ...[-1, 1].flatMap((side) => [
      tube(0.3, 0.3, 0.02, PALETTE.cream, { at: [0, 0, side * 0.135], turn: [Math.PI / 2, 0, 0] }, 24), ring(0.32, 0.045, PALETTE.sun, { at: [0, 0, side * 0.13] }), pill(0.026, 0.15, PALETTE.ink, { at: [0, 0.07, side * 0.155] }), pill(0.026, 0.1, PALETTE.ink, { at: [side * 0.055, 0, side * 0.155], turn: [0, 0, Math.PI / 2] }),
      dome(0.19, Math.PI / 2, PALETTE.sun, { at: [side * 0.23, 0.34, 0], turn: [0, 0, -side * 0.55] }, 16), pill(0.045, 0.14, PALETTE.ink, { at: [side * 0.22, -0.38, 0], turn: [0, 0, side * 0.5] }),
    ]),
    pill(0.035, 0.12, PALETTE.ink, { at: [0, 0.42, 0] }), ball(0.075, PALETTE.ink, { at: [0, 0.52, 0] }, 10),
  ]);
}

// ---------------------------------------------------------------- Luftschlange

/** Colors are multiplied with those of the instance. A tile of the dance floor with a lamp in it. */
export function createDanceTile(size: number, halfHeight: number): THREE.BufferGeometry {
  return join([
    block(size - 0.06, halfHeight * 2, size - 0.06, 0.12, '#8f86c8', { at: [0, 0, 0] }, 2), block(size - 0.26, 0.05, size - 0.26, 0.02, '#ffffff', { at: [0, halfHeight + 0.004, 0] }, 1), tube(size * 0.3, size * 0.3, 0.02, '#f0ecff', { at: [0, halfHeight + 0.028, 0] }, 24), tube(size * 0.16, size * 0.05, 0.24, '#6d63ad', { at: [0, -halfHeight - 0.1, 0] }, 10),
  ]);
}

/** One fold of the paper body. Colors are multiplied with those of the instance. Its axis is z. */
export function createSnakeFold(radius: number): THREE.BufferGeometry {
  return join([
    ...[-0.34, 0, 0.34].map((at, fold) => ring(radius * 0.62, radius * 0.3, fold === 1 ? '#ffffff' : '#e2dcf4', { at: [0, 0, at * radius * 1.35], finish: 'cloth' })), tube(radius * 0.66, radius * 0.66, radius * 1.7, '#bdb2dc', { turn: [Math.PI / 2, 0, 0], finish: 'cloth' }, 18),
    // A comb of paper fringes
    ...[-0.3, 0.02, 0.34].map((at) => paint(place(new THREE.ConeGeometry(0.17, 0.46, 4), { at: [0, radius * 0.98, at * radius], turn: [0.5, 0, 0], scale: [0.4, 1, 1] }), '#fff1c4', 'cloth')),
  ]);
}

/** The head looks to -z. It wears goggles and a party hat. Colors are multiplied with those of the instance. */
export function createSnakeHead(radius: number): THREE.BufferGeometry {
  return join([
    ball(radius, '#ffffff', { at: [0, 0, 0.12], scale: [0.96, 0.8, 1.08], finish: 'cloth' }, 28), ball(radius * 0.8, '#ffffff', { at: [0, -radius * 0.1, -radius * 0.62], scale: [1, 0.62, 0.85], finish: 'cloth' }, 24),
    // The open mouth
    ball(radius * 0.62, '#5a1230', { at: [0, -radius * 0.3, -radius * 0.86], scale: [1, 0.36, 0.72], finish: 'cloth' }, 18), ...[-1, 1].map((side) => paint(place(new THREE.ConeGeometry(0.1, 0.26, 8), { at: [side * radius * 0.32, -radius * 0.24, -radius * 1.22], turn: [Math.PI, 0, 0] }), '#ffffff')),
    ...[-1, 1].flatMap((side) => [
      ball(radius * 0.36, '#fffdf4', { at: [side * radius * 0.42, radius * 0.56, -radius * 0.42] }, 18), ball(radius * 0.17, '#1b1530', { at: [side * radius * 0.44, radius * 0.62, -radius * 0.72] }, 12), ring(radius * 0.36, 0.08, '#ffc22e', { at: [side * radius * 0.42, radius * 0.56, -radius * 0.5], turn: [-0.2, side * 0.15, 0] }),
      ball(0.07, '#5a1230', { at: [side * radius * 0.2, radius * 0.1, -radius * 1.27] }, 6),
    ]),
    ...[0, 1, 2, 3].map((part) => tube(0.34 - (part + 1) * 0.085, 0.34 - part * 0.085, 0.3, part % 2 ? '#fff3dc' : '#ff4f8b', { at: [0, radius * 0.82 + 0.15 + part * 0.3, radius * 0.25 + part * 0.03] }, 16)), ball(0.13, '#ffc22e', { at: [0, radius * 0.82 + 1.3, radius * 0.4], finish: 'fluff' }, 10),
  ]);
}

/** The tongue of the snake: a party blower, rolled out to -z, one meter long. */
export function createBlower(): THREE.BufferGeometry {
  return join([
    ...Array.from({ length: 6 }, (_, part) => block(0.24, 0.07, 1 / 6 + 0.004, 0.02, part % 2 ? '#fff3dc' : '#ff4f8b', { at: [0, 0, -(part + 0.5) / 6], finish: 'cloth' }, 1)), ring(0.1, 0.05, '#ffc22e', { at: [0, 0.06, -1], turn: [0, Math.PI / 2, 0], finish: 'cloth' }),
  ]);
}
