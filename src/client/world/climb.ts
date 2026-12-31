import * as THREE from 'three';
import {
  CABINET_END, CABINET_START, CABINET_STEPS, CHECKPOINTS, CLIMB_LEVEL, COURSE_END, FANS, FAN_LEDGES, FAN_RADIUS, FAN_START, FINISH_DISTANCE, GLOVES, GLOVE_HALF, GLOVE_WARNING, HALF_WIDTH,
  LIFT_COLUMNS, LIFT_DISTANCE, MARBLE_RADIUS, MARBLE_SLOT, LIFT_END, LIFT_HALF, LIFT_RISE, LIFT_START, RECORDS, STAIRS_END, SUMMIT, getClimbHeight, getCloudHeight, getFanStrength, getFanX, getGloveSeconds, getLiftX, getStairFront,
} from '../../shared/levels/climb.ts';
import { clamp, hashNumber } from '../../shared/math.ts';
import type { Solid } from '../../shared/solid.ts';
import { createGlow, createLacquer, painted } from '../materials.ts';
import { PALETTE } from '../palette.ts';
import { ball, block, buildOnce, buildSimple, join, pill, ring, tube } from '../shapes.ts';
import { MORNING } from '../sky.ts';
import type { CloudPlan, Raft, Weather } from '../sky.ts';
import { createChecks } from '../textures.ts';
import { createArm, createCabinet, createCoil, createDrawer, createGlove, createLift, createMarble, createRecord } from './gadgets.ts';
import { getIsletDepth } from './islands.ts';
import type { Islet } from './islands.ts';
import { Place, createHalo, createSequence, createShell, fadeAlongY, getMaterial } from './place.ts';
import type { Moment } from './place.ts';
import { getMarkingMaterial } from './markings.ts';
import { createClimbMarkings, createClimbProps } from './race-details.ts';
import { createBalloon, createLyingPropeller } from './toys.ts';

/** The last sunny hour before the weather changes. */
const BEFORE_STORM: Weather = {
  ...MORNING, high: '#2a5ec8', middle: '#78a8ec', low: '#ffd8b4', glow: '#ff9468', sunDirection: [0.6, 0.62, 0.42], sunColor: '#ffe2b4', sunStrength: 4.1, ambience: 1.35,
  cloudLight: '#fff0e2', cloudShade: '#7f7fd0', cloudGlow: '#ff9c78',
};

/** The audience follows the way up on both sides. */
const RAFTS: readonly Raft[] = ([[8, 1], [18, -1], [31, 1], [42, -1], [54, 1], [66, -1], [78, 1], [92, -1], [STAIRS_END + 7, 1], [STAIRS_END + 7, -1]] as const)
  .map(([distance, side]) => ({ x: side * 16, y: getClimbHeight(distance) + 1.6, z: -distance, turn: side > 0 ? 0 : Math.PI }));

const ISLETS: readonly Islet[] = ((): Islet[] => {
  const random = createSequence(9);
  return Array.from({ length: 12 }, (_, index) => {
    const side = index % 2 ? 1 : -1;
    const size = 4.4 + random() * 2.2;
    const distance = -6 + index * 10.5;
    return { x: side * (25 + size + random() * 15), y: getClimbHeight(distance) - 4 + random() * 10, z: -distance, size, turn: Math.atan2(-side * 0.75, 0.65) };
  });
})();

const PUFF_COUNT = 190;
const PUFF_COLORS = ['#3a3f7a', '#474c8e', '#2f3468', '#565ba0'].map((color) => new THREE.Color(color));
const FLASH_COUNT = 7;
const STREAKS_PER_FAN = 9;

export class ClimbPlace extends Place {
  readonly weather = BEFORE_STORM;
  readonly clouds: CloudPlan = { isRound: false, feet: ISLETS.map(({ x, y, z, size }) => ({ x, y: y - getIsletDepth(size), z })), rafts: RAFTS };
  readonly podium = { x: 0, y: SUMMIT, z: -(FINISH_DISTANCE + 7.2) };
  private barrier: THREE.Object3D | null = null;
  private barrierDrop = 0;
  private readonly gloves: { object: THREE.Object3D; coil: THREE.Mesh; index: number }[] = [];
  private readonly fans: { object: THREE.Object3D; propeller: THREE.Object3D; column: THREE.Object3D }[] = [];
  private readonly streaks: THREE.InstancedMesh;
  private readonly puffs: THREE.InstancedMesh;
  private readonly depths: THREE.Mesh;
  private readonly flashes: THREE.Mesh[] = [];
  /** On the way up, the camera comes through where they hang, so they fold up behind whoever has passed. */
  private readonly banners: { object: THREE.Object3D; distance: number }[] = [];
  private readonly balloons: { object: THREE.Object3D; height: number }[] = [];

  constructor() {
    super(CLIMB_LEVEL);
    this.createSolids();
    this.createTower();
    this.createFans();
    this.createSigns();
    this.streaks = this.addInstances(new THREE.CapsuleGeometry(0.035, 1.1, 2, 5), createGlow('#ffffff', 1.1, { transparent: true, opacity: 0.65, depthWrite: false }), FANS.length * STREAKS_PER_FAN);
    this.streaks.castShadow = this.streaks.receiveShadow = false;
    this.puffs = this.addInstances(ball(1, '#ffffff', { finish: 'fluff' }, 16), painted, PUFF_COUNT);
    this.puffs.castShadow = false;
    for (let puff = 0; puff < PUFF_COUNT; puff++) this.puffs.setColorAt(puff, PUFF_COLORS[puff % PUFF_COLORS.length]!);
    this.depths = new THREE.Mesh(new THREE.PlaneGeometry(420, 420).rotateX(-Math.PI / 2), createGlow('#4b4f96', 1, { fog: true }));
    this.group.add(this.depths);
    for (let flash = 0; flash < FLASH_COUNT; flash++) {
      const light = new THREE.Mesh(fadeAlongY(new THREE.SphereGeometry(6, 18, 10), () => 1), createHalo('#a9b4ff', 0));
      this.flashes.push(light);
      this.group.add(light);
    }
    this.addMesh(join(buildSimple(createClimbProps))).castShadow = false;
    this.addMesh(createClimbMarkings(), getMarkingMaterial()).castShadow = false;
    this.createIslets(ISLETS);
    this.createAudience(RAFTS);
  }

  protected override createSpecial(solid: Solid): THREE.BufferGeometry | null {
    const { look, shape, variant } = solid;
    if (shape.kind === 'cylinder') return look === 'record' ? createRecord(shape.radius, shape.halfHeight, variant) : look === 'marble' ? createMarble(shape.radius, variant) : super.createSpecial(solid);
    switch (look) {
      case 'drawer': return createDrawer(shape.half, variant);
      case 'arm': return createArm(shape.half);
      case 'lift': return createLift(shape.half, LIFT_RISE + 5, variant);
      case 'glove': return createGlove(shape.half, variant);
      default: return super.createSpecial(solid);
    }
  }

  protected override createMover(solid: Solid): THREE.Object3D {
    const object = super.createMover(solid);
    if (solid.look === 'barrier') this.barrier = object;
    if (solid.look === 'glove') {
      const { side } = GLOVES[solid.variant]!;
      // The glove is built for one that comes from the right.
      object.children[0]!.rotation.y = side > 0 ? 0 : Math.PI;
      this.gloves.push({ object, coil: this.addMesh(createCoil()), index: solid.variant });
    }
    return object;
  }

  /** Legs, frames and trims, so that everything looks like one tall machine. */
  private createTower(): void {
    const parts: THREE.BufferGeometry[] = [];
    const state = this.level.createState(1, 2);
    for (const solid of this.level.solids) {
      if (solid.look !== 'cabinet' || solid.shape.kind !== 'box') continue;
      const { x, y, z } = solid.getPose(0, state)!.position;
      parts.push(createCabinet(solid.shape.half).translate(x, y, z));
    }
    const addLegs = (from: number, to: number, top: number): void => {
      for (const side of [-1, 1]) {
        for (const distance of [from + 0.6, to - 0.6]) parts.push(pill(0.3, 34, '#e6d3ae', { at: [side * (HALF_WIDTH - 0.6), top - 18, -distance] }));
        for (let brace = 0; brace < 4; brace++) parts.push(pill(0.14, Math.hypot(to - from, 6), '#d9b98a', { at: [side * (HALF_WIDTH - 0.6), top - 4 - brace * 7, -(from + to) / 2], turn: [(brace % 2 ? 1 : -1) * Math.atan2(to - from, 6), 0, 0] }));
      }
      parts.push(block(HALF_WIDTH * 2 - 1, 0.7, to - from - 0.6, 0.3, PALETTE.petrol, { at: [0, top - 1.45, -(from + to) / 2] }));
    };
    addLegs(-14, CABINET_START - 1, 0);
    addLegs(CABINET_START, CABINET_END, 0.4);
    for (const { x, distance, top } of RECORDS) {
      parts.push(tube(0.55, 0.8, 26, PALETTE.steel, { at: [x, top - 14, -distance] }, 18), tube(1.6, 0.7, 0.9, PALETTE.petrol, { at: [x, top - 1.1, -distance] }, 26), ring(1.55, 0.14, PALETTE.sun, { at: [x, top - 0.8, -distance], turn: [Math.PI / 2, 0, 0] }));
    }
    const lifts = getClimbHeight(LIFT_START - 1);
    addLegs(CHECKPOINTS[2]!.distance - 2.6, LIFT_START, lifts);
    addLegs(LIFT_END, FAN_START, lifts + LIFT_RISE);
    for (const { from, to, top } of FAN_LEDGES) addLegs(from, to, top);
    addLegs(getStairFront(0), STAIRS_END, SUMMIT - 5);
    addLegs(STAIRS_END, COURSE_END, SUMMIT);
    // The slot at the foot of the cabinet that swallows the marbles
    parts.push(
      block(HALF_WIDTH * 2 - 0.5, 0.03, MARBLE_RADIUS * 2 + 0.7, 0.01, '#20283f', { at: [0, 0.012, -MARBLE_SLOT] }),
      ...[-1, 1].flatMap((side) => Array.from({ length: 14 }, (_, stripe) => block((HALF_WIDTH * 2 - 0.5) / 14, 0.07, 0.24, 0.03, stripe % 2 ? PALETTE.sun : PALETTE.ink, { at: [((stripe + 0.5) / 14 - 0.5) * (HALF_WIDTH * 2 - 0.5), 0.03, -MARBLE_SLOT + side * (MARBLE_RADIUS + 0.45)] }))),
    );
    // The machine room that the rods of the lifts come out of
    parts.push(block(HALF_WIDTH * 2 + 1, 2.4, LIFT_HALF.z * 2 + 0.6, 0.5, PALETTE.petrol, { at: [0, lifts - 5, -LIFT_DISTANCE] }), block(HALF_WIDTH * 2 + 1.4, 0.4, LIFT_HALF.z * 2 + 1, 0.15, PALETTE.sun, { at: [0, lifts - 3.8, -LIFT_DISTANCE] }));
    for (let column = 0; column < LIFT_COLUMNS; column++) parts.push(tube(0.9, 1, 0.8, PALETTE.coral, { at: [getLiftX(column), lifts - 3.6, -LIFT_DISTANCE] }, 22));
    // Where the gloves come from
    for (const { side, distance, height } of GLOVES) {
      parts.push(
        block(1.5, 2.2, 2.3, 0.35, PALETTE.petrol, { at: [side * (HALF_WIDTH + 3), height + 0.85, -distance] }), block(1.8, 0.4, 2.6, 0.15, PALETTE.sun, { at: [side * (HALF_WIDTH + 3), height + 2.1, -distance] }),
        ring(0.85, 0.16, PALETTE.cream, { at: [side * (HALF_WIDTH + 2.2), height + 0.85, -distance], turn: [0, Math.PI / 2, 0] }), pill(0.3, 14, PALETTE.steel, { at: [side * (HALF_WIDTH + 3), height - 7.5, -distance] }),
      );
    }
    this.addMesh(join(parts)).castShadow = false;
    for (const [index, [x, y, z, size]] of ([[-24, 14, -20, 1], [27, 24, -52, 1.2], [-29, 32, -88, 1.3], [0, SUMMIT + 9, -(COURSE_END + 10), 1.7], [25, 40, -112, 1.1]] as const).entries()) {
      const balloon = this.addMesh(buildOnce(`balloon ${index % 4}`, () => createBalloon(index)));
      balloon.position.set(x, y, z);
      balloon.scale.setScalar(size);
      this.balloons.push({ object: balloon, height: y });
    }
  }

  private createFans(): void {
    const rails: THREE.BufferGeometry[] = [];
    for (const { x, distance, bottom, top, sway } of FANS) {
      const fan = new THREE.Group();
      fan.position.set(x, bottom, -distance);
      this.group.add(fan);
      this.addMesh(join([
        ring(FAN_RADIUS + 0.25, 0.3, sway ? PALETTE.cobalt : PALETTE.coral, { at: [0, 0.35, 0], turn: [Math.PI / 2, 0, 0] }), tube(FAN_RADIUS + 0.35, FAN_RADIUS * 0.7, 1.7, PALETTE.petrol, { at: [0, -0.7, 0] }, 28),
        ...(sway ? [block(2.6, 0.7, 2.2, 0.2, PALETTE.sun, { at: [0, -1.9, 0] })] : [tube(0.6, 0.6, 22, PALETTE.steel, { at: [0, -12, 0] }, 16)]),
        ...Array.from({ length: 10 }, (_, bolt) => ball(0.09, PALETTE.sun, { at: [Math.cos((bolt / 10) * Math.PI * 2) * (FAN_RADIUS + 0.28), 0.62, Math.sin((bolt / 10) * Math.PI * 2) * (FAN_RADIUS + 0.28)] }, 6)),
        ...[0, 1, 2].map((bar) => pill(0.06, FAN_RADIUS * 2, PALETTE.cream, { at: [0, 0.55, 0], turn: [Math.PI / 2, 0, (bar / 3) * Math.PI] })),
      ]), painted, fan).castShadow = false;
      if (sway && x < 0) {
        // The rail that both of them drive on
        rails.push(block(HALF_WIDTH * 2 + 1, 0.4, 0.5, 0.12, PALETTE.steel, { at: [0, bottom - 2.4, -distance + 0.7] }), block(HALF_WIDTH * 2 + 1, 0.4, 0.5, 0.12, PALETTE.steel, { at: [0, bottom - 2.4, -distance - 0.7] }));
        for (const side of [-1, 1]) rails.push(block(0.8, 1.2, 2.4, 0.2, PALETTE.coral, { at: [side * (HALF_WIDTH + 0.6), bottom - 2.2, -distance] }), pill(0.35, 22, PALETTE.steel, { at: [side * (HALF_WIDTH - 1), bottom - 13.5, -distance] }));
      }
      const propeller = this.addMesh(createLyingPropeller(FAN_RADIUS * 0.95), painted, fan);
      propeller.scale.y = 0.35;
      const height = top - bottom;
      const column = new THREE.Mesh(fadeAlongY(new THREE.CylinderGeometry(FAN_RADIUS * 1.05, FAN_RADIUS * 0.85, height, 26, 1, true).translate(0, height / 2, 0), (share) => (1 - share) ** 0.8 * Math.min(1, share * 6)), createHalo('#bfeaff', 0.34));
      column.position.y = 0.5;
      fan.add(column);
      this.fans.push({ object: fan, propeller, column });
    }
    this.addMesh(join(rails)).castShadow = false;
  }

  private createSigns(): void {
    const addArch = (text: string, distance: number, bottom: number, background: string, height = 6.8): void => {
      const reach = HALF_WIDTH + 0.5;
      this.addMesh(join([
        ...[-1, 1].flatMap((side) => [
          ...Array.from({ length: 9 }, (_, part) => ball(0.5, part % 2 ? PALETTE.cream : PALETTE.coral, { at: [side * reach, bottom + 0.4 + part * (height / 9), -distance] })), ball(0.38, PALETTE.sun, { at: [side * reach, bottom + height + 0.55, -distance] }),
        ]),
        pill(0.14, reach * 2, PALETTE.cream, { at: [0, bottom + height - 0.1, -distance], turn: [0, 0, Math.PI / 2] }),
      ]));
      this.banners.push({ object: this.addBanner(text, 10, { x: 0, y: bottom + height - 0.1, z: -distance }, background), distance });
    };
    addArch('START', 0, 0, PALETTE.coral, 6.6);
    addArch('Plattenteller', CABINET_END - 0.6, CABINET_STEPS * 2.2, PALETTE.petrol);
    addArch('Hebebühnen', LIFT_START - 0.7, getClimbHeight(LIFT_START - 1), PALETTE.petrol, 9);
    addArch('Gebläse', FAN_START - 0.7, getClimbHeight(FAN_START - 1), PALETTE.petrol, 7.4);
    addArch('Boxtreppe', STAIRS_END - 17.4, SUMMIT - 5, PALETTE.petrol, 7.4);
    addArch('ZIEL', FINISH_DISTANCE, SUMMIT, PALETTE.coral, 6.2);
    for (const [distance, height] of [[0, 0], [FINISH_DISTANCE, SUMMIT]] as const) {
      const map = createChecks(PALETTE.cream, PALETTE.ink);
      map.repeat.set(9, 1);
      const line = this.addMesh(new THREE.PlaneGeometry(HALF_WIDTH * 2 - 1.3, 1.6).rotateX(-Math.PI / 2), createLacquer({ map }));
      line.castShadow = false;
      line.position.set(0, height + 0.015, -distance);
    }
    // The wall behind everybody before the start
    this.addMesh(createShell({ shape: { kind: 'box', half: { x: HALF_WIDTH + 1, y: 3.6, z: 0.5 } } }, 4), getMaterial('cabinet')).position.set(0, 3.2, 15.6);
  }

  override update(moment: Moment): void {
    super.update(moment);
    const { courseTime, seconds, time, focus } = moment;
    if (this.barrier) {
      this.barrierDrop = courseTime < 0 ? 0 : Math.min(1, this.barrierDrop + seconds * 4);
      this.barrier.position.set(0, 0.8 - this.barrierDrop * 2.4, 0);
      this.barrier.visible = this.barrierDrop < 1 && courseTime > -100;
    }
    for (const { object, coil, index } of this.gloves) {
      const glove = GLOVES[index]!;
      const age = getGloveSeconds(glove, courseTime);
      const shake = age < GLOVE_WARNING ? Math.sin(time * 70) * 0.09 * (age / GLOVE_WARNING) : 0;
      object.position.z += shake;
      const base = glove.side * (HALF_WIDTH + 2.4);
      const reach = Math.abs(object.position.x + glove.side * GLOVE_HALF.x * 0.8 - base);
      coil.position.set(base, object.position.y, object.position.z);
      coil.scale.set(-glove.side * Math.max(0.05, reach), 1, 1);
    }
    FANS.forEach((fan, index) => {
      const strength = getFanStrength(fan, courseTime);
      const { object, propeller, column } = this.fans[index]!;
      object.position.x = getFanX(fan, courseTime);
      propeller.rotation.y += seconds * (1.5 + 24 * strength);
      column.visible = strength > 0.02;
      column.scale.set(1, Math.max(0.01, strength), 1);
    });
    for (const { object, distance } of this.banners) {
      const isPassed = -focus.z > distance + 0.8 && distance < FINISH_DISTANCE;
      object.scale.y += ((isPassed ? 0 : 1) - object.scale.y) * Math.min(1, seconds * 10);
      object.visible = object.scale.y > 0.03;
    }
    this.updateStreaks(moment);
    this.updateCloud(moment);
    for (const { object, height } of this.balloons) object.position.y = height + Math.sin(time * 0.6 + height) * 0.6;
  }

  private updateStreaks({ courseTime, time }: Moment): void {
    const matrix = new THREE.Matrix4();
    FANS.forEach((fan, index) => {
      const strength = getFanStrength(fan, courseTime);
      const height = fan.top - fan.bottom + 0.8;
      for (let streak = 0; streak < STREAKS_PER_FAN; streak++) {
        const way = (time * (0.9 + (streak % 3) * 0.2) + streak * 0.37) % 1;
        const angle = streak * 2.4 + time * 0.8;
        const away = FAN_RADIUS * (0.25 + 0.6 * hashNumber(streak * 7 + index));
        const size = strength * Math.sin(way * Math.PI);
        matrix.makeScale(size, size, size).setPosition(getFanX(fan, courseTime) + Math.cos(angle) * away, fan.bottom + 0.6 + way * height, -fan.distance + Math.sin(angle) * away);
        this.streaks.setMatrixAt(index * STREAKS_PER_FAN + streak, matrix);
      }
    });
    this.streaks.instanceMatrix.needsUpdate = true;
  }

  /** The thundercloud. Everything below its surface is lost. */
  private updateCloud({ courseTime, time, focus }: Moment): void {
    const surface = getCloudHeight(courseTime);
    const matrix = new THREE.Matrix4();
    const rotation = new THREE.Quaternion();
    // It covers what is in the picture and goes on with whoever climbs.
    const middle = Math.round(clamp(-focus.z, 0, COURSE_END) / 12) * 12;
    for (let puff = 0; puff < PUFF_COUNT; puff++) {
      const size = 4.2 + hashNumber(puff * 3 + 1) * 4.4;
      const x = (hashNumber(puff * 3 + 2) - 0.5) * 92;
      const z = -middle + 34 - hashNumber(puff * 3 + 3) * 112;
      const swell = Math.sin(time * 0.7 + puff * 1.7) * 0.45;
      const position = new THREE.Vector3(x + Math.sin(time * 0.2 + puff) * 0.8, surface - size * 0.62 + swell, z);
      this.puffs.setMatrixAt(puff, matrix.compose(position, rotation, new THREE.Vector3(size * 1.25, size * 0.72, size * 1.1)));
    }
    this.puffs.instanceMatrix.needsUpdate = true;
    this.depths.position.set(0, surface - 1.5, -middle);
    this.flashes.forEach((flash, index) => {
      const period = 1.9 + index * 0.43;
      const phase = (time + index * 3.1) % period;
      const round = Math.floor((time + index * 3.1) / period);
      const strength = phase < 0.4 ? Math.exp(-phase * 9) * (0.6 + 0.4 * Math.sin(phase * 90)) : 0;
      flash.visible = strength > 0.03;
      flash.scale.set(1.5, 0.55, 1.2).multiplyScalar(0.6 + strength);
      flash.position.set((hashNumber(round * 7 + index) - 0.5) * 60, surface - 0.8, -middle + 20 - hashNumber(round * 11 + index) * 80);
    });
  }
}
