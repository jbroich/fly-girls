import * as THREE from 'three';
import {
  BEAMS, BEAM_END, BELT_START, BRIDGE_START, CATAPULT_DISTANCE, DOOR_WALLS, FINISH_DISTANCE, FINISH_HEIGHT, FINISH_START, HALF_WIDTH, ISLANDS, LAWN_DROP, MAILBAGS, MAILBAG_PIVOT, PROPELLERS, RAMP_END,
  RAMP_HEIGHT, RAMP_START, STAMPS, START_LINE, TYRE_LANES, getTyreLaneX,
} from '../../shared/levels/morning.ts';
import { PALETTE } from '../palette.ts';
import { ball, block, pill, ring, tube } from '../shapes.ts';
import { CHALK } from './floor-details.ts';
import { Markings } from './markings.ts';
import { createSequence } from './place.ts';
import { createBolts, createLampPost, createMeadow, put } from './props.ts';
import { createArchProps, markCourse, scatterAlong } from './race-details.ts';
import type { Arch } from './race-details.ts';

/* The small things of the Morgenflug: what is painted on its floors, grows beside it and hangs above it. */

const RAMP_SLOPE = Math.atan2(RAMP_HEIGHT, RAMP_END - RAMP_START);
/** Where a floor ends and a gap begins, with the height of the floor. */
const EDGES: readonly (readonly [number, number])[] = [[59.7, 0], [64.5, 0], [69.3, 0], [78.5, 0], [BRIDGE_START, 0], [CATAPULT_DISTANCE + 0.6, RAMP_HEIGHT]];
/** Mats between two sections, with their height. */
const PADS: readonly (readonly [number, number])[] = [[32.5, 0], [56, 0], [76, 0], [102, 0], [126, 0], [159.6, 0], [185.6, RAMP_HEIGHT]];
/** Arches along the course: distance, height of the course and how high the garlands hang. */
const ARCHES: readonly Arch[] = [
  [START_LINE, 0, 6.6], [33.4, 0, 7.2], [57.2, 0, 7.2], [77.4, 0, 7.2], [104.2, 0, 7.2], [BRIDGE_START - 0.8, 0, 7.2], [BEAM_END + 3.4, 0, 7.2], [CATAPULT_DISTANCE - 2.2, RAMP_HEIGHT, 7.2], [FINISH_DISTANCE, FINISH_HEIGHT, 6.2],
];

export function createMorningMarkings(): THREE.BufferGeometry {
  const markings = new Markings();
  const random = createSequence(71);
  // The runway: keys at its end, dashes between the lanes
  markings.add('keys', { at: [0, 0, -(START_LINE + 2.1)], size: [14.2, 1.9], color: CHALK, strength: 0.85, repeat: 3 });
  for (let distance = -11.5; distance < START_LINE - 1; distance += 3.4) for (const x of [-4.9, -1.65, 1.65, 4.9]) markings.add('dash', { at: [x, 0, -distance], size: [0.16, 1.7], color: CHALK, strength: 0.6 });
  // As far as the blades reach
  for (const { x, distance, halfLength } of PROPELLERS) markings.add('target', { at: [x, 0, -distance], size: [halfLength * 2.32, halfLength * 2.32], color: '#8a4a1c', strength: 0.16 });
  markCourse(markings, HALF_WIDTH, PADS, EDGES);
  // Boots in front of the doors, where everybody hesitates
  for (const wall of DOOR_WALLS) {
    for (let step = 0; step < 13; step++) markings.add('steps', { at: [(random() - 0.5) * 14.4, 0, -(wall - 0.9 - random() * 2.6)], size: [0.62, 0.86], color: '#8a4a1c', strength: 0.3, turn: (random() - 0.5) * 1.2 });
  }
  for (const beam of BEAMS) for (const distance of [142.6, 145, 147]) markings.add('arrow', { at: [beam, 0, -distance], size: [0.95, 0.95], color: CHALK, strength: 0.7 });
  // Every tyre comes down its own lane.
  for (let lane = 0; lane < TYRE_LANES; lane++) {
    for (let part = 0; part < 4; part++) {
      const distance = RAMP_START + 2.8 + part * 4.9;
      markings.add('skid', { at: [getTyreLaneX(lane), (distance - RAMP_START) * (RAMP_HEIGHT / (RAMP_END - RAMP_START)), -distance], size: [1, 5.4], color: '#5a2320', strength: 0.32, slope: RAMP_SLOPE });
    }
  }
  for (const [from, to, height, count] of [[8, 30, 0, 10], [35, 54, 0, 7], [105, 123.6, 0, 4], [FINISH_START + 3, FINISH_START + 16, FINISH_HEIGHT, 7]] as const) scatterAlong(markings, count, random, HALF_WIDTH, from, to, height);
  markings.add('wings', { at: [0, FINISH_HEIGHT, -(FINISH_DISTANCE + 4.2)], size: [6.6, 6.6], color: CHALK, strength: 0.7 });
  return markings.build();
}

/** Everything that stands still. Lies beside the course or out of reach above it. */
export function createMorningProps(): THREE.BufferGeometry[] {
  const parts: THREE.BufferGeometry[] = [];
  const random = createSequence(37);
  ISLANDS.forEach(({ distance, width, depth, top }) => {
    parts.push(...createMeadow(Math.round(width * depth * 0.95), random, (first, second) => {
      const [x, along] = [(first * 2 - 1) * width, (second * 2 - 1) * depth];
      const isOnLawn = Math.hypot(x / width, along / depth) < 0.93;
      return isOnLawn && Math.abs(x) > HALF_WIDTH + 0.15 ? [x, top - LAWN_DROP + 0.03, along - distance] : null;
    }));
  });
  parts.push(...createArchProps(ARCHES, HALF_WIDTH));
  // Lamps on the hedges beside the propellers and stamps
  for (const distance of [12.98, 19.8, 26.6, ...new Set(STAMPS.map((stamp) => stamp.distance))]) for (const side of [-1, 1]) parts.push(...put(createLampPost(2.1), [side * (HALF_WIDTH + 0.5), 1.7, -distance], 0.4));
  // Bolts and warning lamps on everything that is made of steel
  for (const distance of new Set(STAMPS.map((stamp) => stamp.distance))) {
    parts.push(...createBolts([-8, 10.85, -distance + 0.56], [8, 10.85, -distance + 0.56], 12, 0, PALETTE.sun, 0.12), ...createBolts([-8, 10.35, -distance + 0.56], [8, 10.35, -distance + 0.56], 12, 0, PALETTE.sun, 0.12));
    for (const side of [-1, 1]) {
      for (const y of [0.6, 3.2, 5.8, 8.4]) parts.push(ring(0.32, 0.075, PALETTE.sun, { at: [side * (HALF_WIDTH + 0.7), y, -distance], turn: [Math.PI / 2, 0, 0] }));
      parts.push(ball(0.3, '#ffb199', { at: [side * (HALF_WIDTH + 0.7), 11.2, -distance], finish: 'glass' }, 10), pill(0.14, 3.2, PALETTE.petrol, { at: [side * (HALF_WIDTH - 0.5), 9.5, -distance], turn: [0, 0, side * -0.85] }));
    }
  }
  const gantry = -(RAMP_END - 1.5);
  parts.push(...createBolts([-8.2, RAMP_HEIGHT + 7.6, gantry + 1.2], [8.2, RAMP_HEIGHT + 7.6, gantry + 1.2], 14, 0, PALETTE.sun, 0.13), ...createBolts([-8.2, RAMP_HEIGHT + 6.85, gantry + 1.2], [8.2, RAMP_HEIGHT + 6.85, gantry + 1.2], 14, 0, PALETTE.sun, 0.13));
  for (let lane = 0; lane < TYRE_LANES; lane++) {
    const x = getTyreLaneX(lane);
    parts.push(ring(0.95, 0.12, PALETTE.ink, { at: [x, RAMP_HEIGHT + 5.85, gantry], turn: [Math.PI / 2, 0, 0] }), ball(0.17, '#ffb199', { at: [x, RAMP_HEIGHT + 6.5, gantry + 1], finish: 'glass' }, 8));
    parts.push(ring(0.42, 0.18, PALETTE.rubber, { at: [x + 0.25, RAMP_HEIGHT + 8.25, gantry - 0.3], turn: [0, 0.5 + lane, 0] }));
  }
  for (const side of [-1, 1]) for (const y of [0.4, 2.4, 4.4, 6.2]) parts.push(ring(0.33, 0.07, PALETTE.sun, { at: [side * 8.4, RAMP_HEIGHT + y, gantry], turn: [Math.PI / 2, 0, 0] }));
  // Pulleys of the mailbags
  for (const { distance } of MAILBAGS) {
    for (const side of [-1, 1]) parts.push(ring(0.45, 0.14, PALETTE.sun, { at: [side * 6.4, MAILBAG_PIVOT + 0.55, -distance], turn: [0, 0, 0] }), ball(0.2, PALETTE.ink, { at: [side * 6.4, MAILBAG_PIVOT + 0.55, -distance] }, 8), ball(0.34, PALETTE.sun, { at: [side * 9.4, MAILBAG_PIVOT + 0.5, -distance] }, 10));
    parts.push(block(1.2, 0.5, 0.9, 0.15, PALETTE.petrol, { at: [0, MAILBAG_PIVOT + 0.55, -distance] }, 1));
  }
  // Rollers at the ends of the belts and the motor that drives them
  for (let belt = 0; belt < 3; belt++) {
    const from = BELT_START + 1.2 + belt * 4.8;
    for (const side of [-1, 1]) {
      parts.push(block(0.9, 0.55, 3.5, 0.15, PALETTE.petrol, { at: [side * (HALF_WIDTH + 0.5), -0.75, -(from + 1.8)] }, 2), ...createBolts([side * (HALF_WIDTH + 0.5), -0.46, -(from + 0.4)], [side * (HALF_WIDTH + 0.5), -0.46, -(from + 3.2)], 4, null, PALETTE.sun, 0.1));
      parts.push(tube(0.34, 0.34, 0.7, PALETTE.coral, { at: [side * (HALF_WIDTH + 0.62), -0.32, -(from + 1.8)], turn: [Math.PI / 2, 0, 0] }, 12));
    }
  }
  return parts;
}
