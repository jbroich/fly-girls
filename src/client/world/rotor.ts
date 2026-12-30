import * as THREE from 'three';
import { BLADE_HALF, BLADE_HALF_LENGTH, DROP_WARNING, HIGH_ARRIVES, LOW_BLADE, RING_RADII, ROTOR_LEVEL, TOWER_RADIUS, getHighAngle, getHighHeight, getOuterRing, getRingAge } from '../../shared/levels/rotor.ts';
import type { Solid } from '../../shared/solid.ts';
import { createLacquer } from '../materials.ts';
import { PALETTE } from '../palette.ts';
import { ball, createIsland, join, pill, ring } from '../shapes.ts';
import { NOON } from '../sky.ts';
import { createStripes } from '../textures.ts';
import { ArenaPlace } from './arena.ts';
import { painted } from './place.ts';
import type { Moment } from './place.ts';
import { createLongBlade, createTower } from './toys.ts';

const RING_COLORS = ['#ffbe42', '#ff8260', '#3fcd99', '#5b9dff'];
const FLOOR_THICKNESS = 0.8;
const WARNING = new THREE.Color('#ff3b1f');

export class RotorPlace extends ArenaPlace {
  readonly weather = NOON;
  private readonly rings: { object: THREE.Group; material: THREE.MeshPhysicalMaterial }[] = [];
  private readonly highBlade: THREE.Object3D;

  constructor() {
    super(ROTOR_LEVEL, { seatsAt: 24.5, islandsAt: 42, height: 1.4, podium: { x: 0, y: 0, z: 46 }, feet: [{ x: 0, y: -9, z: 0 }] });
    this.createSolids();
    this.highBlade = this.movers.find(({ solid }) => solid.look === 'rotor' && solid.variant === 1)!.object;
    RING_RADII.forEach((radius, index) => this.createRing(index, index === 0 ? 0 : RING_RADII[index - 1]!, radius));
    // The middle stands on a rock, everything around it only floats.
    this.addMesh(join([createIsland(5.6, 5.6, 12, 4, { at: [0, -1.3, 0] })]));
    this.createStage(this.podium, { wall: '#ff8d5c', rays: '#ffa77d', frame: PALETTE.petrol });
    this.createSurroundings();
  }

  /** A padded ring with little clouds below that carry it. */
  private createRing(index: number, inner: number, outer: number): void {
    const [from, to] = [inner === 0 ? 0 : inner + 0.05, outer - 0.05];
    const edge = 0.24;
    const profile = [[from, -FLOOR_THICKNESS], [to - edge, -FLOOR_THICKNESS], [to, -FLOOR_THICKNESS + edge], [to, -edge], [to - edge * 0.3, -edge * 0.3], [to - edge, 0], [from + (inner ? edge : 0), 0], [from, inner ? -edge : 0], [from, -FLOOR_THICKNESS]]
      .map(([x, y]) => new THREE.Vector2(x, y));
    const color = RING_COLORS[index]!;
    const map = createStripes(color, new THREE.Color(color).lerp(new THREE.Color('#ffffff'), 0.22).getStyle());
    map.repeat.set(Math.round(outer * 1.5), 1);
    const material = createLacquer({ map, emissive: WARNING, emissiveIntensity: 0, roughness: 0.5 });
    const object = new THREE.Group();
    this.addMesh(new THREE.LatheGeometry(profile, 72), material, object);
    const below: THREE.BufferGeometry[] = [ring(outer - 0.12, 0.13, PALETTE.cream, { at: [0, -0.34, 0], turn: [Math.PI / 2, 0, 0] })];
    if (index > 0) {
      const count = Math.round(outer * 1.5);
      for (let puff = 0; puff < count; puff++) {
        const angle = (puff / count) * Math.PI * 2;
        const reach = (inner + outer) / 2 + 0.4;
        below.push(ball(1.05 + (puff % 3) * 0.22, '#ffffff', { at: [Math.sin(angle) * reach, -1.35, Math.cos(angle) * reach], scale: [1.1, 0.7, 1.1], finish: 'fluff' }, 12));
      }
    }
    this.addMesh(join(below), painted, object);
    this.group.add(object);
    this.rings.push({ object, material });
  }

  protected override createSpecial(solid: Solid): THREE.BufferGeometry | null {
    if (solid.look === 'tower' && solid.shape.kind === 'cylinder') return createTower(TOWER_RADIUS, solid.shape.halfHeight);
    if (solid.look !== 'rotor') return super.createSpecial(solid);
    const colors = solid.variant === 0 ? [PALETTE.coral, PALETTE.cream] as const : ['#8a4fe0', PALETTE.sun] as const;
    // A knob at each end, so that the tip is easy to see.
    return join([createLongBlade(BLADE_HALF_LENGTH, BLADE_HALF.y, BLADE_HALF.z, colors), ...[-1, 1].map((side) => ball(0.42, PALETTE.sun, { at: [side * BLADE_HALF_LENGTH, 0, 0] })), pill(0.3, 0.5, PALETTE.steel)]);
  }

  override update(moment: Moment): void {
    super.update(moment);
    const { courseTime, state, time, effects } = moment;
    // The upper blade can be seen long before it comes down.
    this.highBlade.visible = true;
    this.highBlade.position.set(0, getHighHeight(courseTime < -100 ? -1 : courseTime), 0);
    this.highBlade.rotation.set(0, getHighAngle(courseTime), 0);
    if (courseTime < -100) this.movers.find(({ solid }) => solid.look === 'rotor' && solid.variant === 0)!.object.position.y = LOW_BLADE;
    this.rings.forEach(({ object, material }, index) => {
      const age = getRingAge(index, courseTime, state);
      object.visible = index <= getOuterRing(state.groupSize) && age < 1.6;
      const isWarning = age > -DROP_WARNING && age < 0;
      const strength = isWarning ? 1 + age / DROP_WARNING : 0;
      object.position.set(isWarning ? Math.sin(time * 60) * 0.05 * strength : 0, age > 0 ? -13 * age ** 2 : 0, 0);
      material.emissiveIntensity = isWarning ? (0.5 + 0.5 * Math.sin(strength ** 2 * 26)) * 0.75 : age >= 0 ? 0.4 : 0;
      if (age > 0 && age < 0.06) {
        for (let puff = 0; puff < 14; puff++) effects.addDust({ x: Math.sin(puff * 0.45) * RING_RADII[index - 1]!, y: 0, z: Math.cos(puff * 0.45) * RING_RADII[index - 1]! }, 2, 1.8);
      }
    });
    if (courseTime > HIGH_ARRIVES - 1 && courseTime < HIGH_ARRIVES && Math.random() < 0.3) effects.addSparks({ x: 0, y: getHighHeight(courseTime), z: 0 }, 2);
  }
}
