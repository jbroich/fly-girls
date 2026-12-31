import * as THREE from 'three';
import { PALETTE } from '../palette.ts';
import type { Markings } from './markings.ts';

/* Traces of a long life on the floors: patches, spilled paint, hatches and boot prints. */

export const CHALK = '#fff8ec';
const PATCH_COLORS = ['#ff8a5c', '#5cc8f0', '#ffe9b8', '#8fe0b4'];
const SPLAT_COLORS = [PALETTE.coral, PALETTE.mint, PALETTE.cobalt, PALETTE.sun, CHALK];

/** `getPlace` turns two numbers from 0 to 1 into a place, or `null` where nothing should be. `dark` is the color of hatches and boots. */
export function scatterTraces(markings: Markings, count: number, random: () => number, dark: string, getPlace: (first: number, second: number) => readonly [number, number, number] | null): void {
  for (let trace = 0; trace < count; trace++) {
    const at = getPlace(random(), random());
    const [turn, chance] = [random() * Math.PI * 2, random()];
    if (!at) continue;
    const pick = (colors: readonly string[]): string => colors[Math.floor(chance * colors.length)]!;
    if (trace % 4 === 0) markings.add('patch', { at, size: [1.2, 1.2], color: pick(PATCH_COLORS), strength: 0.7, turn });
    else if (trace % 4 === 1) markings.add('splat', { at, size: [0.9 + chance * 0.7, 0.9 + chance * 0.7], color: pick(SPLAT_COLORS), strength: 0.4, turn });
    else if (trace % 4 === 2) markings.add('steps', { at, size: [0.62, 0.86], color: dark, strength: 0.32, turn });
    else markings.add('hatch', { at, size: [1.05, 1.05], color: dark, strength: 0.42, turn: Math.round(turn) * 0.3 });
  }
}

/** Traces between two circles. */
export const scatterAround = (markings: Markings, count: number, random: () => number, dark: string, inner: number, outer: number, y = 0): void =>
  scatterTraces(markings, count, random, dark, (first, second) => {
    const [angle, away] = [first * Math.PI * 2, Math.sqrt(inner ** 2 + second * (outer ** 2 - inner ** 2))];
    return [Math.cos(angle) * away, y, Math.sin(angle) * away];
  });

/** The same marking again and again on a circle. It points along the circle, or outwards. */
export function circleMarkings(markings: Markings, marking: Parameters<Markings['add']>[0], { count, radius, size, color, strength, y = 0, isOutwards = false, start = 0 }: {
  count: number; radius: number; size: readonly [number, number]; color: string; strength: number; y?: number; isOutwards?: boolean; start?: number;
}): void {
  for (let copy = 0; copy < count; copy++) {
    const angle = start + (copy / count) * Math.PI * 2;
    markings.add(marking, { at: [Math.cos(angle) * radius, y, Math.sin(angle) * radius], size, color, strength, turn: -angle - (isOutwards ? Math.PI / 2 : Math.PI) });
  }
}

/** Decorates a roller around the y axis: seams with rivets, and motifs all around, so that everybody sees how it turns. */
export function markRoller(markings: Markings, radius: number, halfHeight: number, panels: number): void {
  // The facets of the roller are flat, so everything lies on the middle of one.
  const getRotation = (angle: number, turn = Math.PI / 2): THREE.Quaternion => new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI / 2, angle, 0, 'YXZ')).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), turn));
  const reach = radius * Math.cos(Math.PI / (panels * 3));
  for (let panel = 0; panel < panels; panel++) {
    const angle = ((panel + 0.5) / panels) * Math.PI * 2;
    const at = (y: number, turned = angle): readonly [number, number, number] => [Math.sin(turned) * reach, y, Math.cos(turned) * reach];
    const width = ((Math.PI * 2 * radius) / panels) * 0.62;
    if (panel % 2 === 0) {
      const motif = (['star', 'propeller', 'wings'] as const)[(panel / 2) % 3]!;
      for (const share of [-0.52, 0, 0.52]) markings.add(motif, { at: at(share * halfHeight), size: [width * 0.8, width * 0.8], color: CHALK, strength: 0.5, rotation: getRotation(angle), lift: 0.03 });
    } else if (panel % 4 === 1) markings.add('patch', { at: at((((panel * 7) % 11) / 11 - 0.5) * halfHeight * 1.3), size: [width * 0.85, width * 0.85], color: PATCH_COLORS[panel % PATCH_COLORS.length]!, strength: 0.6, rotation: getRotation(angle), lift: 0.03 });
    else markings.add('hatch', { at: at((((panel * 5) % 9) / 9 - 0.5) * halfHeight * 1.3), size: [width * 0.75, width * 0.75], color: PALETTE.ink, strength: 0.4, rotation: getRotation(angle), lift: 0.03 });
    // Stitches on both sides of the seam
    for (const side of [-1, 1]) {
      const seam = (panel / panels) * Math.PI * 2 + (side * 0.09) / radius;
      for (let stitch = 0; stitch < 12; stitch++) markings.add('dash', { at: at(((stitch + 0.5) / 12 - 0.5) * halfHeight * 1.86, seam + (side * 0.06) / radius), size: [0.045, (halfHeight * 1.86) / 21], color: CHALK, strength: 0.75, rotation: getRotation(seam, 0), lift: 0.012 });
    }
  }
}
