import * as THREE from 'three';
import { CABINET_END, CABINET_START, CABINET_STEPS, CHECKPOINTS as CLIMB_CHECKPOINTS, FAN_LEDGES, FAN_START, FINISH_DISTANCE as CLIMB_FINISH, HALF_WIDTH as CLIMB_HALF_WIDTH, LIFT_START, STAIRS_END, SUMMIT as CLIMB_SUMMIT, getClimbHeight } from '../../shared/levels/climb.ts';
import {
  BRUSH_COUNT, CHECKPOINTS as WASH_CHECKPOINTS, FINISH_DISTANCE as WASH_FINISH, GROUND, HALF_WIDTH as WASH_HALF_WIDTH, HILL_END, HILL_START, JETS, POOL_END, POOL_START, ROOF_BRUSHES, SOAP_END, SOAP_START, SUMMIT as WASH_SUMMIT, getBrushDistance, getWashHeight,
} from '../../shared/levels/wash.ts';
import { PALETTE } from '../palette.ts';
import { ball, block, pill, place, ring, tube } from '../shapes.ts';
import { CHALK, scatterTraces } from './floor-details.ts';
import { Markings } from './markings.ts';
import { createSequence } from './place.ts';
import { createBolts, createGarland, createLoudspeaker, createSpotlight, put } from './props.ts';

/* Small things along the races: what hangs between their arches, and what is painted on their floors. */

/** An arch across the course: distance, height of the course there and how high the garlands hang above it. */
export type Arch = readonly [distance: number, height: number, top: number];

/** Garlands from arch to arch on both sides, with loudspeakers and lamps on every arch. */
export function createArchProps(arches: readonly Arch[], halfWidth: number): THREE.BufferGeometry[] {
  return arches.flatMap(([distance, height, top], index) => {
    const next = arches[index + 1];
    return [-1, 1].flatMap((side) => {
      const x = side * (halfWidth + 0.55);
      return [
        ...(next ? createGarland([x, height + top, -distance], [x, next[1] + next[2], -next[0]], 1.5, index + side) : []),
        ...put(createLoudspeaker(side > 0 ? PALETTE.petrol : PALETTE.cobalt), [x + side * 0.95, height + top - 3.1, -distance], 0, 0.62),
        pill(0.07, 0.8, PALETTE.ink, { at: [x + side * 0.5, height + top - 2.4, -distance], turn: [0, 0, Math.PI / 2] }),
        ...put(createSpotlight(side > 0 ? PALETTE.sun : PALETTE.mint), [side * (halfWidth - 1.6), height + top - 0.62, -distance + 0.05], side * 0.35, 1.05),
      ];
    });
  });
}

/** Arrows and hatches on the mats between two sections, and stripes where a floor ends. */
export function markCourse(markings: Markings, halfWidth: number, pads: readonly (readonly [number, number])[], edges: readonly (readonly [number, number])[]): void {
  for (const [distance, height] of edges) markings.add('hazard', { at: [0, height, -(distance - 0.42)], size: [halfWidth * 2 - 0.5, 0.42], color: PALETTE.ink, strength: 0.8, repeat: 10 });
  for (const [distance, height] of pads) {
    for (const x of [-4.8, 0, 4.8]) markings.add('chevrons', { at: [x, height, -distance], size: [1.7, 2.1], color: CHALK, strength: 0.75 });
    for (const side of [-1, 1]) markings.add('hatch', { at: [side * (halfWidth - 0.95), height, -(distance - side * 0.8)], size: [1.15, 1.15], color: '#0d5a42', strength: 0.55 });
  }
}

/** Traces on a rectangle of the course. */
export function scatterAlong(markings: Markings, count: number, random: () => number, halfWidth: number, from: number, to: number, height: number, dark = '#8a4a1c'): void {
  scatterTraces(markings, count, random, dark, (first, second) => [(first - 0.5) * (halfWidth * 2 - 2.4), height, -(from + 0.8 + second * (to - from - 1.6))]);
}

// ---------------------------------------------------------------- Wolkenflucht

const CABINET_TOP = CLIMB_CHECKPOINTS[1]!.height;

export function createClimbMarkings(): THREE.BufferGeometry {
  const markings = new Markings();
  const random = createSequence(83);
  const lifts = getClimbHeight(LIFT_START - 1);
  const fans = getClimbHeight(FAN_START - 1);
  markings.add('keys', { at: [0, 0, -2.2], size: [CLIMB_HALF_WIDTH * 2 - 2, 1.7], color: CHALK, strength: 0.85, repeat: 3 });
  for (let distance = -12; distance < -1; distance += 3.2) for (const x of [-4.6, -1.55, 1.55, 4.6]) markings.add('dash', { at: [x, 0, -distance], size: [0.16, 1.6], color: CHALK, strength: 0.6 });
  markCourse(markings, CLIMB_HALF_WIDTH, [[7, 0], [LIFT_START - 2.6, lifts], [FAN_START - 2.8, fans], [FAN_LEDGES[1]!.from + 3, FAN_LEDGES[1]!.top]], [[CABINET_END, CABINET_TOP], [LIFT_START, lifts], [FAN_START, fans], [FAN_LEDGES[0]!.to, FAN_LEDGES[0]!.top]]);
  scatterAlong(markings, 7, random, CLIMB_HALF_WIDTH, CABINET_END - 6.4, CABINET_END - 1, CABINET_TOP, '#5a2320');
  for (let step = 0; step < CABINET_STEPS - 1; step++) for (const x of [-6, -3, 0, 3, 6]) markings.add('steps', { at: [x + random() - 0.5, (step + 1) * 2.2, -(CABINET_START + step * 4.8 + 1.2 + random() * 2)], size: [0.62, 0.86], color: '#5a2320', strength: 0.34, turn: (random() - 0.5) * 1.4 });
  scatterAlong(markings, 6, random, CLIMB_HALF_WIDTH, FAN_LEDGES[0]!.from, FAN_LEDGES[0]!.to, FAN_LEDGES[0]!.top);
  // An arrow at the end of every stair, and the winged propeller behind the finish
  for (let stair = 0; stair < 5; stair++) for (const x of [-5.4, 0, 5.4]) markings.add('arrow', { at: [x, CLIMB_SUMMIT - 4 + stair, -(STAIRS_END - 17 + 1.7 + stair * 3.4)], size: [1.25, 1.25], color: CHALK, strength: 0.6 });
  markings.add('wings', { at: [0, CLIMB_SUMMIT, -(CLIMB_FINISH + 4.2)], size: [6.4, 6.4], color: CHALK, strength: 0.7 });
  scatterAlong(markings, 6, random, CLIMB_HALF_WIDTH, CLIMB_FINISH + 7, CLIMB_FINISH + 14, CLIMB_SUMMIT);
  return markings.build();
}

export function createClimbProps(): THREE.BufferGeometry[] {
  const lifts = getClimbHeight(LIFT_START - 1);
  const parts = createArchProps([[0, 0, 6.4], [CABINET_END - 0.6, CABINET_TOP, 6.7], [LIFT_START - 0.7, lifts, 8.8], [FAN_START - 0.7, getClimbHeight(FAN_START - 1), 7.2], [STAIRS_END - 17.4, CLIMB_SUMMIT - 5, 7.2], [CLIMB_FINISH, CLIMB_SUMMIT, 6]], CLIMB_HALF_WIDTH);
  // Rivets and labels on the front of every step of the cabinet, and tools that somebody has leaned against its side
  for (let step = 0; step < CABINET_STEPS; step++) {
    const [top, front] = [(step + 1) * 2.2, -(CABINET_START + step * 4.8) + 0.02];
    parts.push(...createBolts([-7.1, top - 0.32, front], [7.1, top - 0.32, front], 16, 0, PALETTE.sun, 0.09), ...createBolts([-7.1, top - 1.95, front], [7.1, top - 1.95, front], 16, 0, PALETTE.sun, 0.09));
    for (const side of [-1, 1]) {
      const x = side * (CLIMB_HALF_WIDTH + 0.12);
      const middle = -(CABINET_START + step * 4.8 + 2.4);
      if ((step + side) % 2) parts.push(pill(0.17, 1.7, PALETTE.steel, { at: [x, top - 1.1, middle], turn: [0.5, 0, 0] }), pill(0.26, 0.8, PALETTE.coral, { at: [x, top - 2.1, middle + 0.55], turn: [0.5, 0, 0] }));
      else parts.push(pill(0.16, 1.7, PALETTE.steel, { at: [x, top - 1.2, middle], turn: [-0.4, 0, 0] }), ring(0.36, 0.14, PALETTE.steel, { at: [x, top - 0.1, middle - 0.45], turn: [-0.4, Math.PI / 2, 0] }, Math.PI * 1.55));
      parts.push(...createBolts([side * (CLIMB_HALF_WIDTH + 0.03), top - 0.3, middle + 2], [side * (CLIMB_HALF_WIDTH + 0.03), top - 0.3, middle - 2], 5, Math.PI / 2, PALETTE.sun, 0.09));
    }
  }
  return parts;
}

// ---------------------------------------------------------------- Waschstraße

/** Shirts, socks and towels on a line. They look to both sides. */
function createLaundry(from: readonly [number, number, number], to: readonly [number, number, number], start: number): THREE.BufferGeometry[] {
  const colors = [PALETTE.coral, '#ffffff', PALETTE.sun, '#8fd4ff', '#ff9fc4', PALETTE.mint];
  const length = new THREE.Vector3(...from).distanceTo(new THREE.Vector3(...to));
  const count = Math.floor(length / 1.7);
  const turn = Math.atan2(to[0] - from[0], to[2] - from[2]) + Math.PI / 2;
  const parts: THREE.BufferGeometry[] = [];
  const curve = new THREE.CatmullRomCurve3(Array.from({ length: 7 }, (_, knot) => new THREE.Vector3(...from).lerp(new THREE.Vector3(...to), knot / 6).add(new THREE.Vector3(0, -3.2 * (knot / 6) * (1 - knot / 6), 0))));
  for (let item = 0; item < count; item++) {
    const at = curve.getPoint((item + 0.5) / count);
    const color = colors[(item + start) % colors.length]!;
    const lean = Math.sin(item * 2.3 + start) * 0.16;
    const clothes = [
      // A towel with stripes, a shirt with a star, two socks
      () => [block(0.95, 1.35, 0.06, 0.03, color, { at: [0, -0.7, 0], finish: 'cloth' }, 1), ...[-1.12, -1, -0.3].map((y) => block(0.97, 0.07, 0.075, 0.02, PALETTE.cobalt, { at: [0, y, 0], finish: 'cloth' }, 1))],
      () => [block(0.8, 0.95, 0.12, 0.05, color, { at: [0, -0.6, 0], finish: 'cloth' }, 1), ...[-1, 1].map((side) => block(0.44, 0.3, 0.11, 0.05, color, { at: [side * 0.52, -0.3, 0], turn: [0, 0, side * -0.6], finish: 'cloth' }, 1)), ball(0.16, PALETTE.sun, { at: [0, -0.55, 0], scale: [1, 1, 0.5] }, 5), ring(0.14, 0.03, PALETTE.ink, { at: [0, -0.14, 0], turn: [Math.PI / 2, 0, 0], finish: 'cloth' })],
      () => [-0.24, 0.24].flatMap((x) => [pill(0.12, 0.6, color, { at: [x, -0.42, 0], finish: 'cloth' }), ball(0.15, color, { at: [x + 0.1, -0.82, 0], scale: [1.5, 0.8, 0.9], finish: 'cloth' }, 8), ring(0.12, 0.04, PALETTE.coral, { at: [x, -0.14, 0], turn: [Math.PI / 2, 0, 0], finish: 'cloth' })]),
    ][(item + start) % 3]!();
    parts.push(...clothes.map((part) => place(part, { at: [at.x, at.y, at.z], turn: [lean, turn, 0] })), ...[-0.3, 0.3].map((along) => place(block(0.07, 0.2, 0.1, 0.02, PALETTE.wood, { at: [along, 0, 0] }, 1), { at: [at.x, at.y, at.z], turn: [0, turn, 0] })));
  }
  for (const [x, y, z] of [from, to]) parts.push(pill(0.13, 7, PALETTE.cream, { at: [x, y - 3.4, z] }), ball(0.26, PALETTE.sun, { at: [x, y + 0.25, z] }, 10));
  return parts;
}

export function createWashMarkings(): THREE.BufferGeometry {
  const markings = new Markings();
  const random = createSequence(59);
  markings.add('keys', { at: [0, 0, -2.2], size: [WASH_HALF_WIDTH * 2 - 2, 1.7], color: CHALK, strength: 0.85, repeat: 3 });
  for (let distance = -12; distance < -1; distance += 3.2) for (const x of [-4.6, -1.55, 1.55, 4.6]) markings.add('dash', { at: [x, 0, -distance], size: [0.16, 1.6], color: CHALK, strength: 0.6 });
  markCourse(markings, WASH_HALF_WIDTH, [[SOAP_END + 2.4, GROUND], [POOL_START - 14.5, GROUND], [POOL_END + 2.4, GROUND], [HILL_START - 2.6, GROUND]], [[POOL_START, GROUND]]);
  for (let brush = 0; brush < BRUSH_COUNT; brush += 3) {
    const distance = getBrushDistance(brush);
    for (const x of [-4.4, 0, 4.4]) markings.add('splat', { at: [x + (random() - 0.5) * 2, GROUND, -(distance + random() - 0.5)], size: [2.3, 2.3], color: '#ffffff', strength: 0.4, turn: random() * 6 });
  }
  for (const distance of ROOF_BRUSHES) for (const side of [-1, 1]) markings.add('hazard', { at: [0, GROUND, -(distance + side * 1.5)], size: [WASH_HALF_WIDTH * 2 - 1, 0.32], color: PALETTE.cobalt, strength: 0.7, repeat: 12 });
  for (const { distance, side } of JETS) for (const x of [-5, -1.7, 1.7, 5]) markings.add('arrow', { at: [x, GROUND + 0.012, -distance], size: [1.3, 1.3], color: PALETTE.cobalt, strength: 0.45, turn: side > 0 ? -Math.PI / 2 : Math.PI / 2 });
  markings.add('wings', { at: [0, WASH_SUMMIT, -(WASH_FINISH + 4.2)], size: [6.4, 6.4], color: CHALK, strength: 0.7 });
  scatterAlong(markings, 7, random, WASH_HALF_WIDTH, WASH_FINISH + 7, WASH_FINISH + 13, WASH_SUMMIT);
  return markings.build();
}

export function createWashProps(): THREE.BufferGeometry[] {
  const arches = [0, SOAP_START - 0.6, WASH_CHECKPOINTS[1]!.distance + 1.6, POOL_END + 4.4, WASH_FINISH].map((distance): Arch => [distance, getWashHeight(distance), 5.8]);
  const parts = createArchProps(arches, WASH_HALF_WIDTH);
  for (const [index, [side, from, to]] of ([[1, SOAP_START + 2, SOAP_START + 14], [-1, SOAP_START + 16, SOAP_END - 1], [1, HILL_START + 9, HILL_END - 1], [-1, HILL_START, HILL_START + 11], [-1, 46, 58]] as const).entries()) {
    const x = side * (WASH_HALF_WIDTH + 3.6);
    parts.push(...createLaundry([x, getWashHeight(from) + 4.6, -from], [x, getWashHeight(to) + 4.6, -to], index * 2));
  }
  // Valves and gauges on the posts of the brushes
  for (let brush = 0; brush < BRUSH_COUNT; brush += 3) {
    for (const side of [-1, 1]) {
      const at: [number, number, number] = [side * (WASH_HALF_WIDTH + 0.55), GROUND + 1.5, -getBrushDistance(brush)];
      parts.push(...[-1.1, 0.9, 2].map((up) => ring(0.29, 0.07, PALETTE.sun, { at: [at[0], at[1] + up, at[2]], turn: [Math.PI / 2, 0, 0] })));
      if (brush % 2) parts.push(ring(0.3, 0.06, PALETTE.coral, { at: [at[0] - side * 0.42, at[1], at[2]], turn: [0, Math.PI / 2, 0] }), pill(0.05, 0.5, PALETTE.coral, { at: [at[0] - side * 0.42, at[1], at[2]] }), pill(0.05, 0.5, PALETTE.coral, { at: [at[0] - side * 0.42, at[1], at[2]], turn: [Math.PI / 2, 0, 0] }));
      else parts.push(tube(0.34, 0.34, 0.14, PALETTE.cream, { at: [at[0], at[1], at[2] + 0.3], turn: [Math.PI / 2, 0, 0] }, 16), ring(0.34, 0.06, PALETTE.ink, { at: [at[0], at[1], at[2] + 0.36] }), pill(0.03, 0.2, PALETTE.coral, { at: [at[0] + 0.06, at[1] + 0.06, at[2] + 0.4], turn: [0, 0, -0.8] }));
    }
  }
  return parts;
}
