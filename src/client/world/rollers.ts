import type * as THREE from 'three';
import { ROLLERS_LEVEL, ROLLER_COUNT, ROLLER_RADIUS, ROLLER_WIDTH, countRollers } from '../../shared/levels/rollers.ts';
import type { Solid } from '../../shared/solid.ts';
import { PALETTE } from '../palette.ts';
import { ball, block, createIsland, join, pill, ring, tube } from '../shapes.ts';
import { MORNING } from '../sky.ts';
import type { Weather } from '../sky.ts';
import { ArenaPlace } from './arena.ts';
import type { Moment } from './place.ts';
import { createRoller } from './toys.ts';

/** A clear forenoon with a mint sky, so that the bright rollers stand out. */
const FORENOON: Weather = {
  ...MORNING, high: '#0a7fae', middle: '#4cc8dc', low: '#c4f2ee', glow: '#ffeeb0', sunDirection: [-0.5, 0.82, 0.3], sunColor: '#fff4d8', cloudLight: '#f3fbfd', cloudShade: '#58a6dc', cloudGlow: '#ffdcae',
};

const ROLLER_COLORS: readonly (readonly [string, string])[] = [
  ['#ff6b4a', '#ff9077'], ['#2d5bff', '#5d82ff'], ['#ffb81f', '#ffd061'], ['#2fbf8c', '#62d8ae'], ['#8a4fe0', '#a97cf0'], ['#f0559a', '#ff85b8'],
];

export class RollersPlace extends ArenaPlace {
  readonly weather = FORENOON;
  private readonly supports: THREE.Object3D[] = [];

  constructor() {
    super(ROLLERS_LEVEL, {
      seatsAt: 29, islandsAt: 46, height: 2.2, podium: { x: 0, y: 0, z: 46 }, feet: [{ x: -21, y: -15, z: 0 }, { x: 21, y: -15, z: 0 }],
    });
    this.createSolids();
    for (const side of [-1, 1]) this.createSupport(side);
    this.createStage(this.podium, { wall: '#7a55dc', rays: '#9676ea', frame: PALETTE.sun });
    this.createSurroundings();
  }

  /** A motor on an island that holds the axle. It stands closer when fewer rollers turn. */
  private createSupport(side: number): void {
    const parts = [
      createIsland(5.4, 7.5, 11, side + 3, { at: [side * 4.4, -9.6, 0] }),
      block(2.4, 6.4, 5.4, 0.5, PALETTE.petrol, { at: [side * 2.4, -7, 0] }),
      block(2.8, 0.7, 5.9, 0.25, PALETTE.sun, { at: [side * 2.4, -4, 0] }),
      tube(1.5, 1.5, 2.6, PALETTE.steel, { at: [side * 0.9, -ROLLER_RADIUS, 0], turn: [0, 0, Math.PI / 2] }, 26),
      ring(1.5, 0.22, PALETTE.coral, { at: [side * 1.2, -ROLLER_RADIUS, 0], turn: [0, Math.PI / 2, 0] }),
      ...[-1, 0, 1].map((place) => pill(0.3, 1.6, PALETTE.cream, { at: [side * 2.4, -2.9, place * 1.6] })),
      ...[-1, 0, 1].map((place) => ball(0.42, PALETTE.coral, { at: [side * 2.4, -1.75, place * 1.6] })),
    ];
    this.supports.push(this.addMesh(join(parts)));
  }

  protected override createSpecial(solid: Solid): THREE.BufferGeometry | null {
    if (solid.look === 'roller' && solid.shape.kind === 'cylinder') return createRoller(solid.shape.radius, solid.shape.halfHeight, ROLLER_COLORS[solid.variant % ROLLER_COUNT]!);
    if (solid.look !== 'bumper' || solid.shape.kind !== 'box') return super.createSpecial(solid);
    const { x, y, z } = solid.shape.half;
    const count = 5;
    return join([
      ...Array.from({ length: count }, (_, part) => block((x * 2) / count + 0.01, y * 2, z * 2, 0.14, part % 2 ? PALETTE.cream : PALETTE.ink, { at: [((part + 0.5) / count - 0.5) * x * 2, 0, 0] })),
      ...[-1, 1].map((side) => ball(z * 1.05, PALETTE.sun, { at: [side * x, y * 0.35, 0] })),
    ]);
  }

  override update(moment: Moment): void {
    super.update(moment);
    const reach = (countRollers(moment.state.groupSize) * ROLLER_WIDTH) / 2 + 0.15;
    this.supports.forEach((support, index) => support.position.set(index ? reach : -reach, 0, 0));
  }
}
