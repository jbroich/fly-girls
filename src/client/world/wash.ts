import * as THREE from 'three';
import {
  BRUSH_COUNT, BRUSH_HEIGHT, CHECKPOINTS, COURSE_END, DUCK_REACH, FINISH_DISTANCE, FOAM_SPEED, GROUND, HALF_WIDTH, HILL_END, HILL_START, JETS, JET_END, JET_HALF_WIDTH, JET_START, POOL_END, POOL_START, ROOF_BRUSHES, ROOF_LIFT, ROOF_RADIUS, SOAP_END, SOAP_START, SUMMIT, WASH_LEVEL,
  getBrushDistance, getDuckLane, getDuckRest, getDuckShake, getFoamRadius, getJetStrength, getLaneSpeed, getWashHeight, isJetDripping,
} from '../../shared/levels/wash.ts';
import { hashNumber } from '../../shared/math.ts';
import type { Solid } from '../../shared/solid.ts';
import { createGlow, createLacquer, painted } from '../materials.ts';
import { PALETTE } from '../palette.ts';
import { ball, block, buildOnce, buildSimple, join, pill, ring, tube } from '../shapes.ts';
import { NOON } from '../sky.ts';
import type { CloudPlan, Raft, Weather } from '../sky.ts';
import { createChecks } from '../textures.ts';
import { getIsletDepth } from './islands.ts';
import type { Islet } from './islands.ts';
import { createBottle, createBrush, createDuck, createFoamBall, createNozzle, createSponge } from './novelties.ts';
import { Place, createSequence, createShell, getMaterial } from './place.ts';
import type { Moment } from './place.ts';
import { getMarkingMaterial } from './markings.ts';
import { createWashMarkings, createWashProps } from './race-details.ts';
import { createBalloon } from './toys.ts';

/** Fresh and clean, in turquoise and rose. */
const WASH_DAY: Weather = {
  ...NOON, high: '#0f86d8', middle: '#5fd0f2', low: '#e4f7ff', glow: '#ffd3ea', sunDirection: [-0.55, 0.8, 0.34], cloudLight: '#ffffff', cloudShade: '#7cc0ee', cloudGlow: '#ffd0e4',
};

const RAFTS: readonly Raft[] = ([[4, 1], [16, -1], [29, 1], [43, -1], [55, 1], [70, -1], [84, 1], [98, -1], [112, 1], [COURSE_END - 6, 1], [COURSE_END - 6, -1]] as const)
  .map(([distance, side]) => ({ x: side * 17, y: getWashHeight(distance) + 1.5, z: -distance, turn: side > 0 ? Math.PI : 0 }));
const ISLETS: readonly Islet[] = ((): Islet[] => {
  const random = createSequence(31);
  return Array.from({ length: 12 }, (_, index) => {
    const side = index % 2 ? -1 : 1;
    const size = 4.4 + random() * 2.2;
    const distance = -8 + index * 12.5;
    return { x: side * (26 + size + random() * 14), y: getWashHeight(distance) - 3 + random() * 9, z: -distance, size, turn: Math.atan2(-side * 0.75, 0.65) };
  });
})();
const BRUSH_COLORS: readonly (readonly [string, string])[] = [['#ff5f8a', '#fff3dc'], ['#2d8bff', '#fff3dc'], ['#ffb81f', '#ff7a3d'], ['#25c49a', '#fff3dc']];
const BOTTLE_COLORS: readonly (readonly [string, string])[] = [['#ff7da8', PALETTE.sun], ['#38b6e8', PALETTE.coral], ['#8a6cf5', PALETTE.sun], ['#3ecf9b', '#ff7da8']];

const DROPS_PER_JET = 46;
const BUBBLE_COUNT = 90;
const POOL_PUFFS = 80;

export class WashPlace extends Place {
  readonly weather = WASH_DAY;
  readonly clouds: CloudPlan = { isRound: false, feet: ISLETS.map(({ x, y, z, size }) => ({ x, y: y - getIsletDepth(size), z })), rafts: RAFTS, drop: 5 };
  readonly podium = { x: 0, y: SUMMIT, z: -(FINISH_DISTANCE + 7.2) };
  private barrier: THREE.Object3D | null = null;
  private barrierDrop = 0;
  private readonly brushes: { object: THREE.Object3D; speed: number }[] = [];
  private readonly foamBalls: { object: THREE.Object3D; radius: number }[] = [];
  private readonly ducks: { object: THREE.Object3D; duck: number; wasBelow: boolean }[] = [];
  private readonly drops: THREE.InstancedMesh;
  private readonly bubbles: THREE.InstancedMesh;
  private readonly poolFoam: THREE.InstancedMesh;
  /** The camera comes through where they hang, so they fold up behind whoever has passed. */
  private readonly banners: { object: THREE.Object3D; distance: number }[] = [];
  private readonly balloons: { object: THREE.Object3D; height: number }[] = [];

  constructor() {
    super(WASH_LEVEL);
    this.createSolids();
    this.createMachine();
    this.createSigns();
    this.drops = this.addInstances(new THREE.CapsuleGeometry(0.075, 0.85, 2, 6).rotateZ(Math.PI / 2), createGlow('#bfeeff', 1.15, { transparent: true, opacity: 0.82, depthWrite: false }), JETS.length * DROPS_PER_JET);
    this.drops.castShadow = this.drops.receiveShadow = false;
    // Thin like soap: only the rim and a small light can be seen.
    this.bubbles = this.addInstances(new THREE.SphereGeometry(0.5, 16, 12), createBubbleMaterial(), BUBBLE_COUNT);
    this.bubbles.castShadow = this.bubbles.receiveShadow = false;
    this.poolFoam = this.addInstances(ball(1, '#ffffff', { finish: 'fluff' }, 12), painted, POOL_PUFFS);
    this.poolFoam.castShadow = false;
    this.addMesh(join(buildSimple(createWashProps))).castShadow = false;
    this.addMesh(createWashMarkings(), getMarkingMaterial()).castShadow = false;
    this.createIslets(ISLETS);
    this.createAudience(RAFTS);
  }

  protected override createSpecial(solid: Solid): THREE.BufferGeometry | null {
    const { look, shape, variant } = solid;
    if (shape.kind === 'box') return look === 'sponge' ? createSponge(shape.half, variant) : super.createSpecial(solid);
    const { radius, halfHeight } = shape;
    switch (look) {
      case 'brush': return createBrush(radius, halfHeight * 2, BRUSH_COLORS[(variant + Math.floor(variant / 3)) % BRUSH_COLORS.length]!);
      case 'roofbrush': return createBrush(radius, halfHeight * 2, BRUSH_COLORS[[1, 0, 3][variant % 3]!]!);
      case 'duck': return createDuck(radius, halfHeight, variant);
      case 'foam': return createFoamBall(radius);
      default: return super.createSpecial(solid);
    }
  }

  protected override createMover(solid: Solid): THREE.Object3D {
    const object = super.createMover(solid);
    const inside = object.children[0]!;
    if (solid.look === 'barrier') this.barrier = object;
    if (solid.look === 'brush') this.brushes.push({ object: inside, speed: solid.variant % 2 ? 7 : -7 });
    if (solid.look === 'roofbrush') this.brushes.push({ object: inside, speed: 9 });
    if (solid.look === 'duck') inside.rotation.y = getLaneSpeed(getDuckLane(solid.variant)) > 0 ? 0 : Math.PI;
    if (solid.look === 'duck') this.ducks.push({ object, duck: solid.variant, wasBelow: false });
    if (solid.look === 'foam') this.foamBalls.push({ object: inside, radius: getFoamRadius(solid.variant) });
    return object;
  }

  /** Halls, frames, pipes and bottles, so that everything looks like one long machine. */
  private createMachine(): void {
    const parts: THREE.BufferGeometry[] = [];
    const reach = HALF_WIDTH + 0.55;
    const addHull = (from: number, to: number, top: number): void => {
      parts.push(block(HALF_WIDTH * 2 - 0.5, 2.6, to - from - 0.2, 0.5, PALETTE.petrol, { at: [0, top - 2.3, -(from + to) / 2] }), block(HALF_WIDTH * 2 - 0.1, 0.34, to - from, 0.14, PALETTE.sun, { at: [0, top - 1.15, -(from + to) / 2] }));
      for (let distance = from + 2; distance < to - 1; distance += 4) for (const side of [-1, 1]) parts.push(ring(0.55, 0.12, PALETTE.cream, { at: [side * (HALF_WIDTH - 0.24), top - 2.3, -distance], turn: [0, Math.PI / 2, 0] }), ball(0.5, '#8fe6f6', { at: [side * (HALF_WIDTH - 0.3), top - 2.3, -distance], scale: [0.3, 1, 1], finish: 'glass' }, 14));
      for (const side of [-1, 1]) for (const distance of [from + 1.2, to - 1.2]) parts.push(pill(0.42, 26, '#dfe9f2', { at: [side * (HALF_WIDTH - 1.6), top - 16, -distance] }));
    };
    addHull(-14, SOAP_START, 0);
    addHull(SOAP_END, POOL_START, GROUND);
    addHull(POOL_END, HILL_START, GROUND);
    addHull(HILL_END, COURSE_END, SUMMIT);
    // Pipes along both slopes instead of a wall
    for (const side of [-1, 1]) {
      for (const [from, to] of [[SOAP_START, SOAP_END], [HILL_START, HILL_END]] as const) {
        const [top, bottom] = [getWashHeight(from), getWashHeight(to)];
        parts.push(pill(0.34, Math.hypot(to - from, top - bottom), '#ff9fc4', { at: [side * (HALF_WIDTH + 0.15), (top + bottom) / 2 - 0.3, -(from + to) / 2], turn: [-Math.PI / 2 - Math.atan2(bottom - top, to - from) * -1, 0, 0] }));
        for (let distance = from + 3; distance < to; distance += 6) parts.push(pill(0.26, 24, '#dfe9f2', { at: [side * (HALF_WIDTH - 0.9), getWashHeight(distance) - 14, -distance] }));
      }
    }
    // Posts beside the upright brushes. Nothing leads across, because the camera comes through there.
    for (let row = 0; row < BRUSH_COUNT / 3; row++) {
      const distance = getBrushDistance(row * 3);
      const height = GROUND + BRUSH_HEIGHT + 1.1;
      parts.push(...[-1, 1].flatMap((side) => [pill(0.26, BRUSH_HEIGHT + 1.6, PALETTE.cobalt, { at: [side * reach, height - BRUSH_HEIGHT / 2 - 0.9, -distance] }), ball(0.36, PALETTE.sun, { at: [side * reach, height + 0.2, -distance] }, 14)]));
    }
    for (const distance of ROOF_BRUSHES) {
      const height = ROOF_LIFT + ROOF_RADIUS * 2 + 1.1;
      parts.push(...[-1, 1].flatMap((side) => [
        block(0.7, height, 1.5, 0.2, PALETTE.cobalt, { at: [side * reach, GROUND + height / 2 - 0.4, -distance] }), block(0.12, height - 1, 0.5, 0.04, PALETTE.sun, { at: [side * (reach - 0.36), GROUND + height / 2 - 0.3, -distance] }), ball(0.42, PALETTE.coral, { at: [side * reach, GROUND + height - 0.2, -distance] }, 14),
      ]));
    }
    // The pool, with a house on each side that the ducks swim into
    const middle = (POOL_START + POOL_END) / 2;
    const depth = POOL_END - POOL_START;
    for (const side of [-1, 1]) {
      const x = side * (DUCK_REACH + 0.2);
      parts.push(
        block(4.4, 5.2, depth + 0.6, 0.7, '#ff9fc4', { at: [x, GROUND + 0.8, -middle] }), block(4.9, 0.6, depth + 1.1, 0.28, PALETTE.cream, { at: [x, GROUND + 3.4, -middle] }), ball(0.7, PALETTE.sun, { at: [x, GROUND + 4.3, -middle] }, 18),
        ...[0, 1, 2].map((lane) => ball(1.5, '#7a2f58', { at: [x - side * 2.1, GROUND + 0.5, -(POOL_START + 0.45 + (lane + 0.5) * 4.1)], scale: [0.18, 1.15, 1.25] }, 20)),
        block((DUCK_REACH - HALF_WIDTH) * 2 + 1, 1, 0.8, 0.3, PALETTE.cream, { at: [side * (HALF_WIDTH + 2), GROUND - 0.9, -(POOL_START - 0.4)] }), block((DUCK_REACH - HALF_WIDTH) * 2 + 1, 1, 0.8, 0.3, PALETTE.cream, { at: [side * (HALF_WIDTH + 2), GROUND - 0.9, -(POOL_END + 0.4)] }),
      );
    }
    for (const { distance, side } of JETS) parts.push(createNozzle(3, JET_HALF_WIDTH).rotateY(side > 0 ? 0 : Math.PI).translate(-side * (HALF_WIDTH + 0.4), GROUND - 0.3, -distance));
    this.addMesh(join(parts));
    // Water that stays on the floor below the jets
    const puddle = this.addMesh(new THREE.PlaneGeometry(HALF_WIDTH * 2 - 0.4, JET_END - JET_START - 0.3).rotateX(-Math.PI / 2), createLacquer({ color: '#7fd6ff', transparent: true, opacity: 0.42, roughness: 0.05, clearcoat: 1, clearcoatRoughness: 0.02, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -1 }));
    puddle.castShadow = false;
    puddle.position.set(0, GROUND + 0.012, -(JET_START + JET_END) / 2);
    const bottles = ([[-17, 25, 15], [19, 47, 17], [-20, 63, 19], [21, 88, 15], [-19, 106, 17], [19, 126, 15]] as const).map(([x, distance, height], index) => createBottle(height, BOTTLE_COLORS[index % BOTTLE_COLORS.length]!).rotateY(x > 0 ? -0.9 : 0.9).translate(x, getWashHeight(distance) - 9, -distance));
    this.addMesh(join(bottles)).castShadow = false;
    for (const [index, [x, y, z, size]] of ([[-26, 13, -14, 1], [28, 9, -48, 1.2], [-30, 14, -92, 1.3], [0, 17, -(COURSE_END + 14), 1.7]] as const).entries()) {
      const balloon = this.addMesh(buildOnce(`balloon ${index % 4}`, () => createBalloon(index)));
      balloon.position.set(x, y, z);
      balloon.scale.setScalar(size);
      this.balloons.push({ object: balloon, height: y });
    }
  }

  private createSigns(): void {
    const addArch = (text: string, distance: number, background: string): void => {
      const reach = HALF_WIDTH + 0.6;
      const [bottom, height] = [getWashHeight(distance), 6.4];
      this.addMesh(join([
        ...[-1, 1].flatMap((side) => [
          tube(0.42, 0.42, height, '#8fd4ff', { at: [side * reach, bottom + height / 2 - 0.4, -distance] }, 18), ...[0.2, 0.5, 0.8].map((share) => ring(0.46, 0.1, PALETTE.cream, { at: [side * reach, bottom + height * share, -distance], turn: [Math.PI / 2, 0, 0] })),
          // Foam boils over at the top.
          ...[[0, 0, 0.62], [0.5, -0.2, 0.44], [-0.45, -0.15, 0.48], [0.1, 0.42, 0.42]].map(([x, y, size]) => ball(size!, '#ffffff', { at: [side * reach + x!, bottom + height - 0.2 + y!, -distance], finish: 'fluff' }, 12)),
        ]),
        pill(0.14, reach * 2, PALETTE.cream, { at: [0, bottom + height - 0.6, -distance], turn: [0, 0, Math.PI / 2] }),
      ]));
      this.banners.push({ object: this.addBanner(text, 10, { x: 0, y: bottom + height - 0.6, z: -distance }, background), distance });
    };
    addArch('START', 0, PALETTE.coral);
    addArch('Einseifer', SOAP_START - 0.6, PALETTE.cobalt);
    addArch('Bürstenwald', CHECKPOINTS[1]!.distance + 1.6, PALETTE.cobalt);
    addArch('Spülgang', POOL_END + 4.4, PALETTE.cobalt);
    addArch('ZIEL', FINISH_DISTANCE, PALETTE.coral);
    for (const distance of [0, FINISH_DISTANCE]) {
      const map = createChecks(PALETTE.cream, PALETTE.ink);
      map.repeat.set(9, 1);
      const line = this.addMesh(new THREE.PlaneGeometry(HALF_WIDTH * 2 - 1.3, 1.6).rotateX(-Math.PI / 2), createLacquer({ map }));
      line.castShadow = false;
      line.position.set(0, getWashHeight(distance) + 0.015, -distance);
    }
    // The wall behind everybody before the start
    this.addMesh(createShell({ shape: { kind: 'box', half: { x: HALF_WIDTH + 1, y: 3.6, z: 0.5 } } }, 4), getMaterial('beam')).position.set(0, 3.2, 15.6);
  }

  override update(moment: Moment): void {
    super.update(moment);
    const { courseTime, seconds, time, focus } = moment;
    if (this.barrier) {
      this.barrierDrop = courseTime < 0 ? 0 : Math.min(1, this.barrierDrop + seconds * 4);
      this.barrier.position.set(0, 0.8 - this.barrierDrop * 2.4, 0);
      this.barrier.visible = this.barrierDrop < 1 && courseTime > -100;
    }
    for (const { object, speed } of this.brushes) object.rotation.y += speed * seconds;
    for (const { object, radius } of this.foamBalls) object.rotation.x += (FOAM_SPEED / radius) * seconds;
    for (const entry of this.ducks) {
      const shake = getDuckShake(entry.duck, courseTime);
      entry.object.rotation.z = Math.sin(time * 34) * 0.16 * shake;
      entry.object.position.y += Math.abs(Math.sin(time * 17)) * 0.05 * shake;
      const isBelow = getDuckRest(entry.duck, courseTime) === 0;
      const { x, z } = entry.object.position;
      if (isBelow !== entry.wasBelow && Math.abs(focus.z - z) < 30) for (const away of [-1, 0, 1]) moment.effects.addDust({ x: x + away, y: GROUND - 0.3, z }, 5, 2.2);
      entry.wasBelow = isBelow;
    }
    for (const { object, distance } of this.banners) {
      const isPassed = -focus.z > distance + 0.8 && distance < FINISH_DISTANCE;
      object.scale.y += ((isPassed ? 0 : 1) - object.scale.y) * Math.min(1, seconds * 10);
      object.visible = object.scale.y > 0.03;
    }
    this.updateJets(courseTime, time);
    this.updateFoam(moment);
    for (const { object, height } of this.balloons) object.position.y = height + Math.sin(time * 0.6 + height) * 0.6;
  }

  /** Streaks of water across the whole course while a jet flows, and only drops before. */
  private updateJets(courseTime: number, time: number): void {
    const matrix = new THREE.Matrix4();
    const rotation = new THREE.Quaternion();
    JETS.forEach((jet, index) => {
      const strength = courseTime < 0 ? 0 : getJetStrength(jet, courseTime);
      const isDripping = courseTime >= 0 && isJetDripping(jet, courseTime);
      for (let drop = 0; drop < DROPS_PER_JET; drop++) {
        const luck = hashNumber(drop * 7 + index);
        const speed = 1.05 + luck * 0.5;
        const way = (time * speed + luck * 13) % 1;
        const [height, beside] = [0.25 + hashNumber(drop * 3 + 1) * 2.1, (hashNumber(drop * 5 + 2) - 0.5) * JET_HALF_WIDTH * 1.9];
        // Water that only drips falls right in front of the nozzle.
        const far = isDripping ? 0.4 + luck * 1.6 : way * HALF_WIDTH * 2;
        const y = GROUND + (isDripping ? Math.max(0.1, height - way * 2) : height * (1 - way * 0.4));
        const size = isDripping ? (drop % 4 === 0 ? 0.5 : 0) : strength * (0.8 + luck * 1.1);
        matrix.compose(new THREE.Vector3(jet.side * (far - HALF_WIDTH), y, -jet.distance + beside), rotation, new THREE.Vector3(size * (isDripping ? 0.25 : 1.6), size, size));
        this.drops.setMatrixAt(index * DROPS_PER_JET + drop, matrix);
      }
    });
    this.drops.instanceMatrix.needsUpdate = true;
  }

  /** Foam on the pool, and bubbles that rise all around whoever is in the picture. */
  private updateFoam({ time, focus }: Moment): void {
    const matrix = new THREE.Matrix4();
    for (let puff = 0; puff < POOL_PUFFS; puff++) {
      const size = 0.75 + hashNumber(puff * 3) * 0.75;
      const x = (hashNumber(puff * 5 + 1) - 0.5) * (DUCK_REACH * 2 - 1);
      const distance = POOL_START + 0.6 + hashNumber(puff * 7 + 2) * (POOL_END - POOL_START - 1.2);
      matrix.makeScale(size * 1.3, size * 0.55, size).setPosition(x + Math.sin(time * 0.6 + puff) * 0.3, GROUND - 1.75 + Math.sin(time * 1.2 + puff * 1.7) * 0.12, -distance);
      this.poolFoam.setMatrixAt(puff, matrix);
    }
    this.poolFoam.instanceMatrix.needsUpdate = true;
    for (let bubble = 0; bubble < BUBBLE_COUNT; bubble++) {
      const span = 60;
      const rise = (time * (0.7 + hashNumber(bubble) * 0.8) + hashNumber(bubble * 3) * 22) % 22;
      const x = (hashNumber(bubble * 5) - 0.5) * 46;
      // They stay where they are while the picture moves on, and come back further ahead.
      const home = hashNumber(bubble * 7) * span;
      const distance = home + Math.round((-focus.z + 14 - home) / span) * span;
      const size = (0.35 + hashNumber(bubble * 11) * 1.1) * Math.min(1, rise, (22 - rise) * 0.7);
      matrix.makeScale(size, size, size).setPosition(x + Math.sin(time * 0.8 + bubble) * 0.7, getWashHeight(distance) - 6 + rise, -distance);
      this.bubbles.setMatrixAt(bubble, matrix);
    }
    this.bubbles.instanceMatrix.needsUpdate = true;
  }
}

function createBubbleMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true, depthWrite: false,
    vertexShader: `varying vec3 vNormalSeen; varying vec3 vSeen;
      void main() { vec4 seen = modelViewMatrix * instanceMatrix * vec4(position, 1.0); vSeen = normalize(-seen.xyz); vNormalSeen = normalize(normalMatrix * mat3(instanceMatrix) * normal); gl_Position = projectionMatrix * seen; }`,
    fragmentShader: `varying vec3 vNormalSeen; varying vec3 vSeen;
      void main() {
        float rim = pow(1.0 - max(0.0, dot(normalize(vNormalSeen), vSeen)), 2.2);
        vec3 shimmer = 0.75 + 0.25 * cos(6.283 * (rim * 1.4 + vNormalSeen.y * 0.35 + vec3(0.0, 0.33, 0.67)));
        float light = smoothstep(0.965, 0.985, dot(normalize(vNormalSeen), normalize(vec3(-0.45, 0.62, 0.65))));
        gl_FragColor = vec4(shimmer + light, rim * 0.75 + light * 0.9 + 0.05);
      }`,
  });
}
