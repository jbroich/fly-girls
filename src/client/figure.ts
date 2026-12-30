import * as THREE from 'three';
import { mergeVertices } from 'three/addons/utils/BufferGeometryUtils.js';
import { HAIR_COUNT } from '../shared/protocol.ts';
import { HAIR_COLORS, JACKETS, PALETTE, SKINS } from './palette.ts';
import { ball, block, buildCoarse, dome, join, pill, ring, tube } from './shapes.ts';

/*
 * The parts of a little pilot: a big head with flying cap and goggles, padded jacket, boots and folding
 * canvas wings on her back. Everybody shares them. Where a color depends on the pilot, a part is painted
 * with one of the dyes, which are too dark to be real colors, and the material replaces it.
 */

const DYES = {
  jacket: '#000001', darkJacket: '#000002', cap: '#000003', hair: '#000004', skin: '#000005', canvas: '#000006', panel: '#000007',
} as const;
const DYE_COUNT = Object.keys(DYES).length;

const darken = (color: string, amount: number): THREE.Color => new THREE.Color(color).offsetHSL(0, 0, -amount);
/** In the order in which `createDyedLacquer` reads them. */
export const DYE_COLORS: readonly THREE.Color[] = [
  ...JACKETS.map((jacket) => new THREE.Color(jacket)), ...JACKETS.map((jacket) => darken(jacket, 0.08)), ...JACKETS.map((jacket) => darken(jacket, 0.1)),
  ...HAIR_COLORS.map((hair) => new THREE.Color(hair)), ...SKINS.map((skin) => new THREE.Color(skin)),
  // Canvas, and for the champion gold and light gold
  ...[PALETTE.cream, '#ffc62e', '#fff0b8'].map((color) => new THREE.Color(color)),
];

function buildHair(style: number): THREE.BufferGeometry[] {
  const color = DYES.hair;
  const fringe = [-0.17, 0, 0.17].map((x) => ball(0.1, color, { at: [x, 0.17, -0.31], scale: [1.15, 0.75, 0.6] }, 12));
  switch (style) {
    case 0: // two buns
      return [...fringe, ...[-1, 1].map((side) => ball(0.16, color, { at: [side * 0.32, -0.16, 0.14] }))];
    case 1: // braids
      return [...fringe, ...[-1, 1].flatMap((side) => [0, 1, 2, 3].map((part) =>
        ball(0.1 - part * 0.012, part === 3 ? PALETTE.sun : color, { at: [side * (0.34 + part * 0.025), -0.16 - part * 0.13, 0.02 - part * 0.015] }, 12)))];
    case 2: // ponytail
      return [...fringe, ball(0.15, color, { at: [0, -0.1, 0.4], scale: [1, 1, 1.2] }), ball(0.13, color, { at: [0, -0.3, 0.52], scale: [0.9, 1.5, 0.9] }), ring(0.08, 0.035, PALETTE.coral, { at: [0, -0.05, 0.36] })];
    case 3: // bob
      return [...fringe, ...[-1, 1].map((side) => ball(0.17, color, { at: [side * 0.27, -0.2, 0.05], scale: [0.75, 1.15, 1.3] })), ball(0.27, color, { at: [0, -0.18, 0.18], scale: [1.1, 0.8, 0.7] })];
    case 4: // curls
      return [...fringe, ...Array.from({ length: 11 }, (_, curl) => {
        const angle = (curl / 10) * Math.PI;
        return ball(0.13, color, { at: [Math.cos(angle) * 0.35, -0.16 - (curl % 2) * 0.1, Math.sin(angle) * 0.3] }, 12);
      })];
    default: // long and open
      return [...fringe, ball(0.3, color, { at: [0, -0.28, 0.2], scale: [1.05, 1.2, 0.6] }), ball(0.2, color, { at: [0, -0.56, 0.24], scale: [1.2, 0.9, 0.55] })];
  }
}

function buildHead(hair: number): THREE.BufferGeometry {
  const { skin, cap } = DYES;
  const parts = [
    ball(0.36, skin, { scale: [1, 0.95, 0.96] }, 26),
    // Cap: a shell that leaves the face free, with a padded edge.
    dome(0.392, 1.75, cap, { turn: [0.62, 0, 0], at: [0, 0.015, 0.02] }),
    ring(0.385, 0.032, PALETTE.cream, { turn: [Math.PI / 2 + 0.62, 0, 0], at: [0, -0.052, -0.028] }),
    ...[-1, 1].map((side) => ball(0.12, cap, { at: [side * 0.35, -0.07, 0.03], scale: [0.55, 1.1, 1] })),
    ...[-1, 1].map((side) => ball(0.055, PALETTE.sun, { at: [side * 0.41, -0.07, 0.03], scale: [0.5, 1, 1] }, 10)),
    // Goggles pushed up onto the forehead
    ring(0.4, 0.03, PALETTE.ink, { at: [0, 0.2, 0.0], turn: [Math.PI / 2 - 0.25, 0, 0], scale: [0.93, 0.93, 1] }),
    ...[-1, 1].flatMap((side) => [
      ring(0.105, 0.034, PALETTE.sun, { at: [side * 0.13, 0.285, -0.315], turn: [0.55, side * -0.25, 0] }),
      ball(0.1, '#9fe8f5', { at: [side * 0.13, 0.28, -0.305], turn: [0.55, side * -0.25, 0], scale: [1, 1, 0.45] }, 14),
      ball(0.026, '#ffffff', { at: [side * 0.13 - 0.03, 0.325, -0.345] }, 8),
    ]),
    // Face
    ...[-1, 1].flatMap((side) => [
      ball(0.058, '#2a1c1a', { at: [side * 0.125, 0.0, -0.325], scale: [0.85, 1.25, 0.5] }, 14),
      ball(0.019, '#ffffff', { at: [side * 0.125 - 0.016, 0.03, -0.352] }, 8),
      ball(0.06, '#ff8f80', { at: [side * 0.215, -0.085, -0.275], scale: [1, 0.6, 0.4] }, 10),
    ]),
    ball(0.028, skin, { at: [0, -0.05, -0.352] }, 10),
    ring(0.055, 0.012, '#8a2f2c', { at: [0, -0.095, -0.325], turn: [0.25, 0, Math.PI] }, Math.PI),
    ...buildHair(hair),
  ];
  return join(parts);
}

function buildTorso(): THREE.BufferGeometry {
  const { jacket, darkJacket } = DYES;
  return join([
    ball(0.29, jacket, { at: [0, 0.2, 0], scale: [1, 0.95, 0.86] }, 22),
    ball(0.25, PALETTE.ink, { at: [0, 0.02, 0], scale: [1, 0.62, 0.88] }, 20),
    ring(0.262, 0.036, darkJacket, { at: [0, 0.07, 0], turn: [Math.PI / 2, 0, 0], scale: [1, 0.88, 1] }),
    ring(0.2, 0.075, PALETTE.cream, { at: [0, 0.42, 0], turn: [Math.PI / 2, 0, 0] }),
    // Zip and a badge with wings
    pill(0.014, 0.24, PALETTE.sun, { at: [0, 0.22, -0.252], turn: [-0.08, 0, 0] }),
    ball(0.035, PALETTE.sun, { at: [0.12, 0.29, -0.215], scale: [1, 1, 0.4] }, 10),
    ...[-1, 1].map((side) => ball(0.03, PALETTE.cream, { at: [0.12 + side * 0.045, 0.298, -0.208], scale: [1.4, 0.6, 0.4] }, 8)),
    // Backpack that carries the wings
    block(0.3, 0.32, 0.15, 0.06, PALETTE.wood, { at: [0, 0.22, 0.28] }),
    pill(0.02, 0.2, PALETTE.ink, { at: [0, 0.28, 0.36], turn: [0, 0, Math.PI / 2] }),
  ]);
}

function buildArm(): THREE.BufferGeometry {
  return join([
    pill(0.088, 0.17, DYES.jacket, { at: [0, -0.12, 0] }),
    ring(0.075, 0.034, PALETTE.cream, { at: [0, -0.24, 0], turn: [Math.PI / 2, 0, 0] }),
    ball(0.088, PALETTE.wood, { at: [0, -0.32, 0] }, 14),
  ]);
}

function buildLeg(): THREE.BufferGeometry {
  return join([
    pill(0.1, 0.1, PALETTE.ink, { at: [0, -0.1, 0] }),
    tube(0.115, 0.105, 0.13, PALETTE.wood, { at: [0, -0.24, 0] }, 14),
    ball(0.125, PALETTE.wood, { at: [0, -0.3, -0.05], scale: [0.95, 0.62, 1.4] }, 14),
    ring(0.112, 0.03, PALETTE.cream, { at: [0, -0.175, 0], turn: [Math.PI / 2, 0, 0] }),
  ]);
}

/** One wing: three canvas panels on a wooden spar. `side` is 1 for the one that points to +x. */
function buildWing(side: number): THREE.BufferGeometry {
  return join([
    pill(0.022, 0.72, PALETTE.wood, { at: [side * 0.4, 0.04, 0], turn: [0, 0, Math.PI / 2] }),
    ...[0, 1, 2].map((panel) => block(0.25, 0.4 - panel * 0.07, 0.035, 0.017, panel === 1 ? DYES.panel : DYES.canvas, {
      at: [side * (0.17 + panel * 0.24), -0.15 + panel * 0.035, 0], turn: [0, 0, side * 0.05],
    }, 2)),
  ]);
}

function buildParachute(): THREE.BufferGeometry {
  return join([
    dome(1.1, 1.25, DYES.jacket, { scale: [1, 0.8, 1], at: [0, 2.2, 0] }, 24),
    ring(1.04, 0.06, PALETTE.cream, { at: [0, 2.48, 0], turn: [Math.PI / 2, 0, 0] }),
    ...[0, 1, 2, 3].map((line) => {
      const angle = (line / 4) * Math.PI * 2 + 0.4;
      return pill(0.012, 1.75, PALETTE.cream, { at: [Math.cos(angle) * 0.52, 1.65, Math.sin(angle) * 0.52], turn: [Math.sin(angle) * 0.56, 0, -Math.cos(angle) * 0.56] });
    }),
  ]);
}

/** Notes for every vertex which dye it wants, and shares corners, because a hundred figures have many of them. */
function finishPart(geometry: THREE.BufferGeometry): THREE.BufferGeometry {
  const colors = geometry.getAttribute('color');
  const color = new THREE.Color();
  const tints = Float32Array.from({ length: colors.count }, (_, vertex) => {
    const hex = color.setRGB(colors.getX(vertex), colors.getY(vertex), colors.getZ(vertex), THREE.LinearSRGBColorSpace).getHex();
    return hex <= DYE_COUNT ? hex : 0;
  });
  geometry.setAttribute('tint', new THREE.BufferAttribute(tints, 1));
  return mergeVertices(geometry, 1e-4);
}

/** All parts of a figure. Those on both sides of the body are used twice. */
export interface FigureParts {
  torso: THREE.BufferGeometry;
  /** One head per hairstyle */
  heads: THREE.BufferGeometry[];
  arm: THREE.BufferGeometry;
  leg: THREE.BufferGeometry;
  leftWing: THREE.BufferGeometry;
  rightWing: THREE.BufferGeometry;
  parachute: THREE.BufferGeometry;
}

/** `share` below 1 leaves out corners and tiny parts, for figures that are far away. */
export function buildFigure(share: number): FigureParts {
  return buildCoarse(share, () => ({
    torso: finishPart(buildTorso()),
    heads: Array.from({ length: HAIR_COUNT }, (_, hair) => finishPart(buildHead(hair))),
    arm: finishPart(buildArm()),
    leg: finishPart(buildLeg()),
    leftWing: finishPart(buildWing(-1)),
    rightWing: finishPart(buildWing(1)),
    parachute: finishPart(buildParachute()),
  }));
}
