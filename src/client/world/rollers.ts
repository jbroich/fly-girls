import * as THREE from 'three';
import { BUMPERS, LEAVE_WARNING, ROLLERS_LEVEL, ROLLER_COUNT, ROLLER_RADIUS, ROLLER_WIDTH, TURNS, TURN_WARNING, countRollers, getLeaveTime, getRollerX, getSurfaceSpeed, isRollerThere } from '../../shared/levels/rollers.ts';
import type { Solid } from '../../shared/solid.ts';
import { createGlow, createLacquer, painted } from '../materials.ts';
import { PALETTE } from '../palette.ts';
import { ball, block, join, pill, ring, tube } from '../shapes.ts';
import { MORNING } from '../sky.ts';
import type { Weather } from '../sky.ts';
import { ArenaPlace } from './arena.ts';
import { createIsland } from './islands.ts';
import { markRoller } from './floor-details.ts';
import { Markings, getMarkingMaterial } from './markings.ts';
import type { Moment } from './place.ts';
import { ROLLER_PANELS, createRoller } from './toys.ts';

/** A clear forenoon with a mint sky, so that the bright rollers stand out. */
const FORENOON: Weather = {
  ...MORNING, high: '#0a7fae', middle: '#4cc8dc', low: '#c4f2ee', glow: '#ffeeb0', sunDirection: [-0.5, 0.82, 0.3], sunColor: '#fff4d8', cloudLight: '#f3fbfd', cloudShade: '#58a6dc', cloudGlow: '#ffdcae',
};

const ROLLER_COLORS: readonly (readonly [string, string])[] = [
  ['#ff6b4a', '#ff9077'], ['#2d5bff', '#5d82ff'], ['#ffb81f', '#ffd061'], ['#2fbf8c', '#62d8ae'], ['#8a4fe0', '#a97cf0'], ['#f0559a', '#ff85b8'],
];

/** Where the signs with the arrows float, in front of and behind the rollers. */
const SIGN = { z: 10.5, y: 1.1 };
const RUNNING = new THREE.Color('#3ecf9b').multiplyScalar(1.3);
const TURNING = new THREE.Color('#ff5a2e').multiplyScalar(1.9);

export class RollersPlace extends ArenaPlace {
  readonly weather = FORENOON;
  private readonly signs: THREE.InstancedMesh;
  private readonly arrows: THREE.InstancedMesh;
  private readonly supports: THREE.Object3D[] = [];
  /** The rollers and their beams glow together before they break away. */
  private readonly rollers: { object: THREE.Object3D; roller: number }[] = [];
  private readonly glowing = Array.from({ length: ROLLER_COUNT }, () => createLacquer({ emissive: '#ff3b1f', emissiveIntensity: 0 }, true));
  private readonly axle: THREE.Object3D;

  constructor() {
    super(ROLLERS_LEVEL, {
      seatsAt: 27, islandsAt: 50, height: 2.2, podium: { x: 0, y: 0, z: 46 }, feet: [{ x: -21, y: -18, z: 0 }, { x: 21, y: -18, z: 0 }],
    });
    this.createSolids();
    const markings = new Markings();
    markRoller(markings, ROLLER_RADIUS, ROLLER_WIDTH / 2, ROLLER_PANELS);
    const rollerMarkings = markings.build();
    for (const { solid, object } of this.movers) {
      const roller = solid.look === 'roller' ? solid.variant : BUMPERS[solid.variant]!.roller;
      (object.children[0] as THREE.Mesh).material = this.glowing[roller]!;
      this.rollers.push({ object, roller });
      if (solid.look === 'roller') this.addMesh(rollerMarkings, getMarkingMaterial(), object).castShadow = false;
    }
    for (const side of [-1, 1]) this.createSupport(side);
    // What is left when the outer rollers are gone
    this.axle = this.addMesh(join([tube(0.7, 0.7, 1, PALETTE.steel, { turn: [0, 0, Math.PI / 2] }, 20)]));
    this.axle.position.y = -ROLLER_RADIUS;
    this.signs = this.addInstances(join([
      block(4.6, 3.1, 0.5, 0.24, PALETTE.ink), block(4.9, 0.45, 0.7, 0.18, PALETTE.sun, { at: [0, 1.6, 0] }), ball(0.95, '#ffffff', { at: [-1.5, -1.9, 0], scale: [1.3, 0.7, 1], finish: 'fluff' }), ball(1.1, '#ffffff', { at: [0.9, -1.9, 0], scale: [1.4, 0.7, 1], finish: 'fluff' }),
    ]), painted, ROLLER_COUNT * 2);
    const arrow = new THREE.Shape([[0, 1.15], [1.35, 0], [0.55, 0], [0.55, -1.1], [-0.55, -1.1], [-0.55, 0], [-1.35, 0]].map(([x, y]) => new THREE.Vector2(x, y)));
    this.arrows = this.addInstances(new THREE.ShapeGeometry(arrow), createGlow('#ffffff', 1, { side: THREE.DoubleSide }), ROLLER_COUNT * 2);
    this.createStage(this.podium, { wall: '#7a55dc', rays: '#9676ea', frame: PALETTE.sun, hull: 'mint' });
    this.createSurroundings();
  }

  /** A motor on an island that holds the axle. It stands closer when fewer rollers turn. */
  private createSupport(side: number): void {
    const parts = [
      createIsland({ width: 5.4, depth: 7.5, height: 7, hull: side < 0 ? 'cobalt' : 'coral', at: [side * 4.4, -12.7, 0], hasLawn: false }),
      block(2.4, 9.6, 5.4, 0.5, PALETTE.petrol, { at: [side * 2.4, -8.6, 0] }),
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
    this.axle.scale.x = reach * 2;
    const { courseTime, state, time } = moment;
    for (const { object, roller } of this.rollers) {
      const age = courseTime - getLeaveTime(roller, state.groupSize);
      if (age > -LEAVE_WARNING && age < 0) object.position.x += Math.sin(time * 55 + roller) * 0.05 * (1 + age / LEAVE_WARNING);
    }
    this.glowing.forEach((material, roller) => {
      const age = courseTime - getLeaveTime(roller, state.groupSize);
      material.emissiveIntensity = age > -LEAVE_WARNING && age < 3 ? 0.35 + 0.35 * Math.sin((age + LEAVE_WARNING) ** 2 * 3.2) : 0;
    });
    this.updateSigns(moment);
  }

  /** Every arrow shows where its roller carries the pilots, and blinks before it turns around. */
  private updateSigns({ courseTime, state, time }: Moment): void {
    const matrix = new THREE.Matrix4();
    const rotation = new THREE.Quaternion();
    for (let index = 0; index < ROLLER_COUNT * 2; index++) {
      const [roller, side] = [index >> 1, index % 2 ? 1 : -1];
      const isUsed = isRollerThere(roller, courseTime, state.groupSize);
      const scale = new THREE.Vector3().setScalar(isUsed ? 1 : 0);
      const [x, y, z] = [getRollerX(roller), SIGN.y + Math.sin(time * 1.3 + index) * 0.12, side * SIGN.z];
      const isTurning = TURNS[roller]!.some((at) => courseTime > at - TURN_WARNING && courseTime < at + 0.4);
      // Seen from the middle, whatever comes closer points down.
      const isComing = Math.sign(getSurfaceSpeed(roller, Math.max(0.1, courseTime))) !== side;
      this.signs.setMatrixAt(index, matrix.compose(new THREE.Vector3(x, y, z), rotation.identity(), scale));
      const blink = isTurning ? 0.8 + 0.35 * Math.sin(time * 22) : 1;
      rotation.setFromEuler(new THREE.Euler(0, 0, isComing ? Math.PI : 0));
      this.arrows.setMatrixAt(index, matrix.compose(new THREE.Vector3(x, y - 0.05, z - side * 0.3), rotation, scale.multiplyScalar(blink)));
      this.arrows.setColorAt(index, isTurning ? TURNING : RUNNING);
    }
    this.signs.instanceMatrix.needsUpdate = this.arrows.instanceMatrix.needsUpdate = this.arrows.instanceColor!.needsUpdate = true;
  }
}
