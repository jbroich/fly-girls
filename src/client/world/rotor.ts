import * as THREE from 'three';
import {
  BLADE_HALF, BLADE_HALF_LENGTH, CROSS_ARRIVES, DROP_WARNING, FLAME_RADIUS, FLAME_WARNING, HIGH_ARRIVES, LOW_BLADE, PISTON_COUNT, PISTON_RADIUS, PISTON_REACH, REVERSALS,
  REVERSAL_WARNING, RING_RADII, ROTOR_LEVEL, TOWER_RADIUS, getCrossHeight, getCurrentSalvo, getHighAngle, getHighHeight, getLowAngle, getOuterRing, getPistonAngle, getRingAge,
} from '../../shared/levels/rotor.ts';
import { clamp } from '../../shared/math.ts';
import type { Solid } from '../../shared/solid.ts';
import { createGlow, createLacquer, painted } from '../materials.ts';
import { PALETTE } from '../palette.ts';
import { ball, block, buildSimple, dome, join, paint, pill, place, ring, tube } from '../shapes.ts';
import { NOON } from '../sky.ts';
import { createStripes } from '../textures.ts';
import { ArenaPlace } from './arena.ts';
import { CHALK, circleMarkings, scatterAround } from './floor-details.ts';
import { Markings, getMarkingMaterial } from './markings.ts';
import { createHalo, createSequence, fadeAlongY } from './place.ts';
import type { Moment } from './place.ts';
import { createBolts } from './props.ts';
import { createEngine, createLongBlade, createLyingPropeller, createPiston, createTower } from './toys.ts';

const RING_COLORS = ['#ffbe42', '#ff8260', '#3fcd99', '#5b9dff'];
const FLOOR_THICKNESS = 0.8;
const WARNING = new THREE.Color('#ff3b1f');
const MOST_FLAMES = 8;
const FLAME_SECONDS = 0.55;
const FLAME_HEIGHT = 5.5;
const STREAK_COUNT = 34;
/** The wings start beside the nose, so that falling rings do not go through them. */
const WING = { from: 20, length: 40, top: -1.6, depth: 13 };

/** The nose of a giant plane that stands upright in the air. Its wings reach far out to both sides. */
export class RotorPlace extends ArenaPlace {
  readonly weather = NOON;
  private readonly rings: { object: THREE.Group; material: THREE.MeshPhysicalMaterial }[] = [];
  private readonly lowBlade: THREE.Object3D;
  private readonly highBlade: THREE.Object3D;
  private readonly crossBlade: THREE.Object3D;
  private readonly bladeMaterial = createLacquer({ emissive: WARNING, emissiveIntensity: 0 }, true);
  private readonly glows: THREE.InstancedMesh;
  private readonly cores: THREE.InstancedMesh;
  private readonly columns: THREE.InstancedMesh;
  private readonly streaks: THREE.InstancedMesh;
  private burstFor = -1;

  constructor() {
    super(ROTOR_LEVEL, { seatsAt: 27.5, islandsAt: 54, height: 1.2, podium: { x: 0, y: 0, z: 48 }, feet: [{ x: 0, y: -26, z: 0 }] });
    this.createSolids();
    const findBlade = (variant: number): THREE.Object3D => this.movers.find(({ solid }) => solid.look === 'rotor' && solid.variant === variant)!.object;
    [this.lowBlade, this.highBlade, this.crossBlade] = [findBlade(0), findBlade(1), findBlade(2)];
    for (const blade of [this.lowBlade, this.crossBlade]) (blade.children[0] as THREE.Mesh).material = this.bladeMaterial;
    RING_RADII.forEach((radius, index) => this.createRing(index, index === 0 ? 0 : RING_RADII[index - 1]!, radius));
    this.createPlane();

    // Light must not throw shadows.
    const createLights = (geometry: THREE.BufferGeometry, material: THREE.Material): THREE.InstancedMesh => {
      const mesh = this.addInstances(geometry, material, MOST_FLAMES);
      mesh.castShadow = mesh.receiveShadow = false;
      return mesh;
    };
    const lying = (geometry: THREE.BufferGeometry, y: number): THREE.BufferGeometry => geometry.rotateX(-Math.PI / 2).translate(0, y, 0);
    this.glows = createLights(lying(new THREE.RingGeometry(FLAME_RADIUS * 0.8, FLAME_RADIUS, 40), 0.05), createGlow('#ff4a1c', 1.6));
    this.cores = createLights(lying(new THREE.CircleGeometry(FLAME_RADIUS * 0.86, 36), 0.035), createGlow('#ff7a1f', 1.1, { transparent: true, opacity: 0.72, depthWrite: false }));
    const column = fadeAlongY(new THREE.CylinderGeometry(FLAME_RADIUS * 0.35, FLAME_RADIUS * 0.95, FLAME_HEIGHT, 24, 1, true).translate(0, FLAME_HEIGHT / 2, 0), (share) => (1 - share) ** 1.4);
    this.columns = createLights(column, createHalo('#ffa23a', 1.5));
    this.streaks = this.addInstances(new THREE.CapsuleGeometry(0.09, 4.5, 3, 6), createGlow('#ffffff', 1, { transparent: true, opacity: 0.5, depthWrite: false }), STREAK_COUNT);
    this.streaks.castShadow = false;

    this.createStage(this.podium, { wall: '#ff8d5c', rays: '#ffa77d', frame: PALETTE.petrol, hull: 'cobalt' });
    this.createSurroundings();
  }

  /** Everything below the platform and beside it. */
  private createPlane(): void {
    const parts: THREE.BufferGeometry[] = [
      tube(8.2, 9.6, 3.4, PALETTE.coral, { at: [0, -2.9, 0] }, 44), ring(9.3, 0.6, PALETTE.cream, { at: [0, -4.8, 0], turn: [Math.PI / 2, 0, 0] }),
      tube(9, 7, 20, PALETTE.coral, { at: [0, -15, 0] }, 44), ...[-9, -12, -21].map((y, stripe) => ring(8.7 - stripe * 0.55, 0.5, stripe === 2 ? PALETTE.sun : PALETTE.cream, { at: [0, y, 0], turn: [Math.PI / 2, 0, 0], scale: [1, 1, 2.2] })),
      // Struts to the wings
      ...[-1, 1].flatMap((side) => [-7, -11].map((y) => tube(0.9, 0.9, 16, PALETTE.steel, { at: [side * 14, y, 0], turn: [0, 0, Math.PI / 2] }))),
    ];
    for (const side of [-1, 1]) {
      const middleY = WING.top - WING.depth / 2;
      const count = 8;
      for (let part = 0; part < count; part++) {
        const share = (part + 0.5) / count;
        const depth = WING.depth * (1 - share * 0.25);
        parts.push(block(WING.length / count + 0.05, depth, 2.8 - share, 0.7, part % 2 ? PALETTE.cream : PALETTE.coral, { at: [side * (WING.from + share * WING.length), WING.top - depth / 2, 0] }));
      }
      // A star in a circle on both faces
      for (const face of [-1, 1]) {
        const at = side * (WING.from + 21);
        parts.push(paint(place(new THREE.CylinderGeometry(4.3, 4.3, 0.2, 40), { at: [at, middleY, face * 1.45], turn: [Math.PI / 2, 0, 0] }), PALETTE.cobalt), ring(4.3, 0.35, PALETTE.cream, { at: [at, middleY, face * 1.45] }));
        const star = new THREE.Shape(Array.from({ length: 10 }, (_, corner) => new THREE.Vector2(Math.sin((corner / 10) * Math.PI * 2), Math.cos((corner / 10) * Math.PI * 2)).multiplyScalar(corner % 2 ? 1.55 : 3.4)));
        parts.push(paint(place(new THREE.ExtrudeGeometry(star, { depth: 0.25, bevelEnabled: false }), { at: [at, middleY, face * 1.55 + (face < 0 ? -0.25 : 0)] }), PALETTE.sun));
      }
      for (const [index, away] of [WING.from + 7.5, WING.from + 33].entries()) {
        parts.push(place(createEngine(index ? PALETTE.sun : PALETTE.mint), { at: [side * away, WING.top + 3.6, 0] }));
        const propeller = this.addMesh(createLyingPropeller(6));
        propeller.position.set(side * away, WING.top + 4, 0);
        this.addSpinner(propeller, 'y', side * 9);
      }
    }
    // Rivets along the nose and the wings
    parts.push(...buildSimple(() => [
      ...[-6.4, -10.4, -13.6].flatMap((y) => Array.from({ length: 22 }, (_, rivet) => ball(0.16, PALETTE.sun, { at: [Math.cos((rivet / 22) * Math.PI * 2) * (9 + (y + 5) * 0.1), y, Math.sin((rivet / 22) * Math.PI * 2) * (9 + (y + 5) * 0.1)] }, 6))),
      ...[-1, 1].flatMap((side) => [1, 2, 3, 4, 5, 6, 7].flatMap((seam) => [-1, 1].flatMap((face) => createBolts([side * (WING.from + seam * 5), WING.top - 1, face * 1.42], [side * (WING.from + seam * 5), WING.top - WING.depth + 3, face * 1.3], 8, 0, PALETTE.steel, 0.17)))),
    ]));
    this.addMesh(join(parts)).castShadow = false;
  }

  /** A padded ring. The inner one has holes with a collar for the pistons. */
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
    this.addMesh(new THREE.LatheGeometry(profile, 84), material, object);
    const details: THREE.BufferGeometry[] = [ring(outer - 0.12, 0.13, PALETTE.cream, { at: [0, -0.34, 0], turn: [Math.PI / 2, 0, 0] })];
    if (index === 0) {
      for (let piston = 0; piston < PISTON_COUNT; piston++) {
        const angle = getPistonAngle(piston);
        details.push(ring(PISTON_RADIUS + 0.12, 0.1, PALETTE.ink, { at: [Math.cos(angle) * PISTON_REACH, 0.01, -Math.sin(angle) * PISTON_REACH], turn: [Math.PI / 2, 0, 0], scale: [1, 1, 0.5] }));
      }
      details.push(ring(TOWER_RADIUS + 0.35, 0.2, PALETTE.petrol, { at: [0, 0.02, 0], turn: [Math.PI / 2, 0, 0], scale: [1, 1, 0.6] }));
    } else {
      // Bolts hold every plate, and burners below keep it up.
      const count = Math.round(outer * 1.1);
      for (let bolt = 0; bolt < count; bolt++) {
        const angle = (bolt / count) * Math.PI * 2;
        details.push(ball(0.17, PALETTE.steel, { at: [Math.cos(angle) * (inner + 0.5), 0, Math.sin(angle) * (inner + 0.5)], scale: [1, 0.4, 1] }, 10));
        if (bolt % 2) details.push(dome(0.8, Math.PI / 2, PALETTE.petrol, { at: [Math.cos(angle) * (inner + outer) / 2, -FLOOR_THICKNESS - 0.7, Math.sin(angle) * (inner + outer) / 2] }, 12));
      }
    }
    this.addMesh(join(details), painted, object);
    this.addMesh(this.createMarkings(index, inner, outer), getMarkingMaterial(), object).castShadow = false;
    this.group.add(object);
    this.rings.push({ object, material });
  }

  /** Every ring has its own pattern: arrows the way the blade turns, runway keys, wings and stars. */
  private createMarkings(index: number, inner: number, outer: number): THREE.BufferGeometry {
    const markings = new Markings();
    const middle = (inner + outer) / 2;
    const around = Math.PI * 2 * middle;
    if (index === 0) {
      circleMarkings(markings, 'steps', { count: 14, radius: TOWER_RADIUS + 1.1, size: [0.62, 0.86], color: '#8a4a1c', strength: 0.3 });
      for (let piston = 0; piston < PISTON_COUNT; piston++) {
        const angle = getPistonAngle(piston) + Math.PI / PISTON_COUNT;
        markings.add('arrow', { at: [Math.cos(angle) * PISTON_REACH, 0, -Math.sin(angle) * PISTON_REACH], size: [1.3, 1.3], color: CHALK, strength: 0.7, turn: angle });
      }
      return markings.build();
    }
    circleMarkings(markings, (['chevrons', 'wings', 'star'] as const)[index - 1]!, { count: Math.round(around / 7), radius: middle, size: [1.9, 1.9], color: CHALK, strength: 0.55, isOutwards: index > 1 });
    circleMarkings(markings, 'dash', { count: Math.round(around / 1.5), radius: outer - 0.62, size: [0.1, 0.62], color: CHALK, strength: 0.75 });
    circleMarkings(markings, 'dash', { count: Math.round(around / 1.8), radius: inner + 0.95, size: [0.1, 0.62], color: CHALK, strength: 0.75 });
    scatterAround(markings, Math.round(around / 4.5), createSequence(index + 11), '#3c2a4a', inner + 1.4, outer - 1.3);
    return markings.build();
  }

  protected override createSpecial(solid: Solid): THREE.BufferGeometry | null {
    const { look, shape, variant } = solid;
    if (look === 'piston' && shape.kind === 'cylinder') return createPiston(shape.radius, shape.halfHeight);
    if (look === 'tower' && shape.kind === 'cylinder') {
      return join([createTower(TOWER_RADIUS, shape.halfHeight), dome(2.5, Math.PI / 2, PALETTE.coral, { at: [0, shape.halfHeight, 0], scale: [1, 1.25, 1] }, 30), ring(2.45, 0.2, PALETTE.cream, { at: [0, shape.halfHeight, 0], turn: [Math.PI / 2, 0, 0] })]);
    }
    if (look !== 'rotor') return super.createSpecial(solid);
    const colors = variant !== 1 ? [PALETTE.coral, PALETTE.cream] as const : ['#8a4fe0', PALETTE.sun] as const;
    // A knob at each end, so that the tip is easy to see.
    return join([createLongBlade(BLADE_HALF_LENGTH, BLADE_HALF.y, BLADE_HALF.z, colors), ...[-1, 1].map((side) => ball(0.55, PALETTE.sun, { at: [side * BLADE_HALF_LENGTH, 0, 0] })), pill(0.3, 0.5, PALETTE.steel)]);
  }

  override update(moment: Moment): void {
    super.update(moment);
    const { courseTime, state, time, effects } = moment;
    const isPlaying = courseTime > -100;
    // The upper blade can be seen long before it comes down.
    this.highBlade.visible = true;
    this.highBlade.position.set(0, getHighHeight(isPlaying ? courseTime : -1), 0);
    this.highBlade.rotation.set(0, getHighAngle(courseTime), 0);
    this.crossBlade.visible = courseTime > CROSS_ARRIVES - 5;
    this.crossBlade.position.set(0, getCrossHeight(courseTime), 0);
    this.crossBlade.rotation.set(0, getLowAngle(courseTime) + Math.PI / 2, 0);
    if (!isPlaying) this.lowBlade.position.y = LOW_BLADE;
    const isReversing = REVERSALS.some((at) => courseTime > at - REVERSAL_WARNING && courseTime < at + 0.3);
    this.bladeMaterial.emissiveIntensity = isReversing ? 0.45 + 0.45 * Math.sin(time * 24) : 0;
    if (isReversing && Math.random() < 0.35) effects.addSparks({ x: 0, y: LOW_BLADE + 0.4, z: 0 }, 3);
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
    if (courseTime > CROSS_ARRIVES - 1 && courseTime < CROSS_ARRIVES && Math.random() < 0.3) effects.addSparks({ x: 0, y: getCrossHeight(courseTime), z: 0 }, 2);
    this.updateFlames(moment);
    this.updateStreaks(time);
  }

  /** First a ring on the floor that fills up, then the flame. */
  private updateFlames({ courseTime, state, time, effects }: Moment): void {
    const flames = courseTime > -100 ? getCurrentSalvo(courseTime, state) : [];
    const age = flames.length ? courseTime - flames[0]!.at : -Infinity;
    const isShown = age > -FLAME_WARNING && age < FLAME_SECONDS;
    const matrix = new THREE.Matrix4();
    const count = isShown ? Math.min(MOST_FLAMES, flames.length) : 0;
    this.glows.count = this.cores.count = count;
    this.columns.count = age > 0 ? count : 0;
    const filled = clamp(1 + age / FLAME_WARNING, 0.02, 1);
    const height = age > 0 ? Math.min(1, age * 14) * (1 - clamp((age - 0.25) / 0.3, 0, 1)) : 0;
    flames.slice(0, count).forEach(({ x, z }, index) => {
      this.glows.setMatrixAt(index, matrix.makeTranslation(x, 0, z));
      const pulse = filled * (1 + Math.sin(time * 30) * 0.03);
      this.cores.setMatrixAt(index, matrix.makeScale(pulse, 1, pulse).setPosition(x, 0, z));
      this.columns.setMatrixAt(index, matrix.makeScale(1, Math.max(0.01, height), 1).setPosition(x, 0, z));
      if (age > 0 && age < 0.2 && flames[0]!.at !== this.burstFor) {
        effects.addSparks({ x, y: 0.6, z }, 16);
        effects.addDust({ x, y: 0.2, z }, 10, 2);
      }
    });
    if (age > 0) this.burstFor = flames[0]!.at;
    for (const mesh of [this.glows, this.cores, this.columns]) mesh.instanceMatrix.needsUpdate = true;
  }

  /** Wind rushes down past the nose, because the plane pulls upwards. */
  private updateStreaks(time: number): void {
    const matrix = new THREE.Matrix4();
    for (let streak = 0; streak < STREAK_COUNT; streak++) {
      const angle = streak * 2.4;
      const away = 21 + ((streak * 7) % 19);
      matrix.makeTranslation(Math.cos(angle) * away, 24 - ((time * (20 + (streak % 5) * 4) + streak * 11) % 56), Math.sin(angle) * away);
      this.streaks.setMatrixAt(streak, matrix);
    }
    this.streaks.instanceMatrix.needsUpdate = true;
  }
}
