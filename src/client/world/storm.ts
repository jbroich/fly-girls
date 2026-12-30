import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import {
  MATS, MAT_SIZE, RIDER_RADIUS, STORM_LEVEL, WARNING_SECONDS, getMatAge, getPuffWay, getRiderPosition, getStormGust, getStrikes, isMatUsed,
} from '../../shared/levels/storm.ts';
import { findFloor } from '../../shared/level.ts';
import type { LevelState } from '../../shared/level.ts';
import { clamp, hashNumber, smoothStep } from '../../shared/math.ts';
import type { Vec3 } from '../../shared/math.ts';
import { MAX_PILOTS } from '../../shared/protocol.ts';
import { PALETTE } from '../palette.ts';
import { ball, createIsland, join, paint, pill, place, ring } from '../shapes.ts';
import { STORM } from '../sky.ts';
import type { CloudPlan, Raft } from '../sky.ts';
import { Place, createGlow, createHalo, createSequence, createShell, fadeAlongY, getMaterial, painted } from './place.ts';
import type { Moment } from './place.ts';

const SHIP_HEIGHT = 20;
const ROPE_TOP = SHIP_HEIGHT - 6.2;
const MAT_COLORS = ['#7be8b8', '#ff8a66', '#58c4ea'].map((color) => new THREE.Color(color));
const WARNING_COLOR = new THREE.Color(5, 4.2, 1.6);
const MOST_RIDERS = MAX_PILOTS;
const MOST_PUFFS = 40;
const BOLT_SECONDS = 0.34;
const DROP_COUNT = 420;

const RAFTS: readonly Raft[] = Array.from({ length: 6 }, (_, index) => {
  const angle = (index / 6) * Math.PI * 2 + 0.5;
  return { x: Math.sin(angle) * 26, y: 1.6, z: Math.cos(angle) * 26, turn: angle + Math.PI / 2 };
});

const ROCKS: readonly Vec3[] = Array.from({ length: 7 }, (_, index) => {
  const angle = index * 0.95 + 0.3;
  const away = 38 + (index % 3) * 13;
  return { x: Math.sin(angle) * away, y: -4 + (index % 4) * 3, z: Math.cos(angle) * away };
});

export class StormPlace extends Place {
  readonly weather = STORM;
  readonly clouds: CloudPlan = { isRound: true, feet: ROCKS.map(({ x, y, z }) => ({ x, y: y - 6, z })), rafts: RAFTS };
  readonly podium = { x: 0, y: 0, z: -2.2 };
  private readonly mats: THREE.InstancedMesh;
  private readonly floats: THREE.InstancedMesh;
  private readonly riderClouds: THREE.InstancedMesh;
  private readonly puffs: THREE.InstancedMesh;
  private readonly bolts: THREE.Mesh[] = [];
  private readonly ropes: { mesh: THREE.Mesh; mat: number; corner: THREE.Vector3; top: THREE.Vector3 }[] = [];
  private readonly rainMove = { time: { value: 0 }, wind: { value: new THREE.Vector2() }, middle: { value: new THREE.Vector3() } };
  private readonly ship = new THREE.Group();
  private shownStrike = -1;

  constructor() {
    super(STORM_LEVEL);
    const shell = createShell(STORM_LEVEL.solids[0]!, 4.4);
    this.mats = this.addInstances(shell, getMaterial('raft'), MATS.length);
    this.floats = this.addInstances(createFloat(), painted, MATS.length);
    this.riderClouds = this.addInstances(createRiderCloud(), painted, MOST_RIDERS);
    this.puffs = this.addInstances(createPuff(), painted, MOST_PUFFS);
    this.createShip();
    this.createRopes();
    this.createRocks();
    this.createAudience(RAFTS);
    for (let bolt = 0; bolt < 2; bolt++) {
      const mesh = new THREE.Mesh(createBolt(bolt), createGlow('#dfe8ff', 6, { side: THREE.DoubleSide, fog: false }));
      mesh.visible = false;
      this.bolts.push(mesh);
      this.group.add(mesh);
    }
    this.createRain();
  }

  /** The airship that carries the raft: a striped hull with fins, gondola and lamps. */
  private createShip(): void {
    const hull: THREE.BufferGeometry[] = [];
    for (let slice = 0; slice < 16; slice++) {
      hull.push(paint(place(new THREE.SphereGeometry(5, 4, 30, (slice / 16) * Math.PI * 2, Math.PI / 8 + 0.01), { turn: [Math.PI / 2, 0, 0], scale: [1, 0.92, 2.9] }), slice % 2 ? '#4650b8' : PALETTE.coral));
    }
    for (const turn of [0, 1, 2, 3]) {
      const angle = (turn * Math.PI) / 2;
      hull.push(paint(place(new RoundedBoxGeometry(0.35, 4.4, 4, 3, 0.15), { at: [Math.sin(angle) * 3.6, Math.cos(angle) * 3.4, 12], turn: [0, 0, -angle] }), turn % 2 ? PALETTE.sun : PALETTE.cream));
    }
    hull.push(
      ball(0.6, PALETTE.sun, { at: [0, 0, -14.4] }),
      paint(place(new RoundedBoxGeometry(2.6, 1.7, 7, 4, 0.5), { at: [0, -5.5, 0] }), PALETTE.wood),
      paint(place(new RoundedBoxGeometry(2.7, 0.3, 7.2, 2, 0.1), { at: [0, -5, 0] }), PALETTE.sun),
      ring(1.7, 0.16, PALETTE.steel, { at: [0, -6.4, 0], turn: [Math.PI / 2, 0, 0] }),
    );
    this.addMesh(join(hull), painted, this.ship).castShadow = false;
    const lights = [-1, 1].flatMap((side) => [
      ...[-2.4, -0.8, 0.8, 2.4].map((along) => new THREE.SphereGeometry(0.34, 12, 8).scale(0.3, 1, 1).translate(side * 1.32, -5.55, along)),
      new THREE.SphereGeometry(0.22, 10, 8).translate(side * 5, 0, 0),
    ]);
    this.ship.add(new THREE.Mesh(join(lights), createGlow('#ffd27a', 1.8)));
    // Its searchlight keeps the raft bright.
    const light = new THREE.Mesh(fadeAlongY(new THREE.CylinderGeometry(1, 8.6, 13.5, 40, 1, true).translate(0, -13.2, 0), (share) => 0.1 + 0.9 * share ** 2), createHalo('#ffdf9c', 0.07));
    light.renderOrder = 2;
    this.ship.add(light);
    for (const side of [-1, 1]) {
      const propeller = this.addMesh(join([ball(0.35, PALETTE.sun), ...[0, 1].map((blade) => pill(0.14, 1.9, PALETTE.cream, { turn: [0, 0, (blade * Math.PI) / 2] }))]), painted, this.ship);
      propeller.position.set(side * 5.6, -2, 6);
      this.addSpinner(propeller, 'z', 9);
    }
    this.group.add(this.ship);
  }

  private createRopes(): void {
    MATS.forEach(({ column, row }, mat) => {
      const isOuter = [[4, 2], [2, 4], [3, 1], [1, 3], [2, 1], [1, 2]].some(([first, second]) => Math.abs(column) === first && Math.abs(row) === second);
      if (!isOuter) return;
      const mesh = this.addMesh(paint(new THREE.CylinderGeometry(0.032, 0.032, 1, 8).translate(0, 0.5, 0), '#a9aed0', 'cloth'));
      const corner = new THREE.Vector3(Math.sign(column) * 1.02, 0.32, Math.sign(row) * 1.02);
      this.ropes.push({ mesh, mat, corner, top: new THREE.Vector3(Math.sign(column) * 1.2, ROPE_TOP, Math.sign(row) * 1.2) });
    });
  }

  /** Other islands in the storm, each with a lantern. */
  private createRocks(): void {
    const random = createSequence(31);
    const parts: THREE.BufferGeometry[] = [];
    const lanterns: THREE.BufferGeometry[] = [];
    ROCKS.forEach(({ x, y, z }, index) => {
      const size = 3.4 + random() * 2.4;
      parts.push(createIsland(size, size, size * 2.2, index * 1.7 + 2, { at: [x, y, z] }));
      for (let tree = 0; tree < 4; tree++) {
        const angle = random() * Math.PI * 2;
        const [treeX, treeZ] = [x + Math.cos(angle) * size * 0.6, z + Math.sin(angle) * size * 0.6];
        parts.push(pill(0.14, 0.9, PALETTE.wood, { at: [treeX, y + 0.6, treeZ] }), ball(0.85, '#3a8f6a', { at: [treeX, y + 1.8, treeZ], scale: [1, 1.25, 1], finish: 'leather' }));
      }
      parts.push(pill(0.12, 3.4, PALETTE.ink, { at: [x, y + 1.6, z] }));
      lanterns.push(new THREE.SphereGeometry(0.42, 14, 10).translate(x, y + 3.6, z));
    });
    this.addMesh(join(parts));
    this.group.add(new THREE.Mesh(join(lanterns), createGlow('#ffc46b', 1.7)));
  }

  /** Falls through a box around the camera and starts again at the top. */
  private createRain(): void {
    const random = createSequence(3);
    const positions = new Float32Array(DROP_COUNT * 6);
    for (let drop = 0; drop < DROP_COUNT; drop++) {
      const place = [random(), random(), random()];
      positions.set([...place, ...place], drop * 6);
    }
    const ends = Float32Array.from({ length: DROP_COUNT * 2 }, (_, vertex) => vertex % 2);
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.BufferAttribute(positions, 3));
    geometry.setAttribute('end', new THREE.BufferAttribute(ends, 1));
    const rain = new THREE.LineSegments(geometry, new THREE.ShaderMaterial({
      transparent: true, depthWrite: false, fog: false, uniforms: this.rainMove,
      vertexShader: `
        attribute float end;
        uniform float time;
        uniform vec2 wind;
        uniform vec3 middle;
        varying float strength;
        void main() {
          vec3 speed = vec3(wind.x, -26.0 - 6.0 * position.x, wind.y);
          vec3 size = vec3(34.0, 24.0, 34.0);
          vec3 place = mod(position * size + speed * time - middle, size) - size * 0.5 + middle;
          strength = 1.0 - end * 0.9;
          gl_Position = projectionMatrix * viewMatrix * vec4(place - speed * 0.028 * end, 1.0);
        }`,
      fragmentShader: 'varying float strength; void main(){ gl_FragColor = vec4(0.72, 0.8, 1.0, 0.36 * strength); }',
    }));
    rain.frustumCulled = false;
    rain.renderOrder = 4;
    this.group.add(rain);
  }

  override getFlash({ courseTime, state, time }: Moment): number {
    // Far away it flashes all the time.
    const phase = time % 7.3;
    const round = Math.floor(time / 7.3);
    const farAway = phase < 0.5 ? 0.3 * hashNumber(round) * Math.exp(-phase * 9) * (0.6 + 0.4 * Math.sin(phase * 70)) : 0;
    const last = getStrikes(state).findLast((strike) => strike.at <= courseTime);
    const age = last ? courseTime - last.at : 10;
    return clamp(farAway + (age < 1 ? 0.8 * Math.exp(-age * 7) * (0.75 + 0.25 * Math.sin(age * 60)) : 0), 0, 1);
  }

  override update(moment: Moment): void {
    super.update(moment);
    const { courseTime, state, time, focus, poses, effects } = moment;
    this.updateMats(moment);
    this.updateBolts(moment);
    this.ship.position.set(Math.sin(time * 0.4) * 0.25, SHIP_HEIGHT + Math.sin(time * 0.7) * 0.2, 0);
    this.ship.rotation.z = Math.sin(time * 0.5) * 0.02;

    const matrix = new THREE.Matrix4();
    const rotation = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    const one = new THREE.Vector3(1, 1, 1);
    this.riderClouds.count = 0;
    for (const pose of poses.values()) {
      if (pose.action !== 'ride' || this.riderClouds.count >= MOST_RIDERS) continue;
      const { x, y, z } = pose.position;
      this.riderClouds.setMatrixAt(this.riderClouds.count++, matrix.compose(new THREE.Vector3(x, y, z), rotation.setFromAxisAngle(up, pose.facing), one));
    }
    this.riderClouds.instanceMatrix.needsUpdate = true;

    this.puffs.count = 0;
    for (const puff of state.puffs) {
      const way = getPuffWay(puff.at, courseTime);
      if (way === null || this.puffs.count >= MOST_PUFFS) continue;
      const from = getRiderPosition(puff.angle);
      const direction = { x: -Math.sin(puff.angle), z: -Math.cos(puff.angle) };
      const position = new THREE.Vector3(from.x + direction.x * way, 0.55 + Math.max(0, 1 - way / 5) * 1.6, from.z + direction.z * way);
      const size = smoothStep(0, 3, way) * (1 - smoothStep(RIDER_RADIUS * 1.7, RIDER_RADIUS * 2, way));
      rotation.setFromAxisAngle(up, puff.angle).multiply(new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(1, 0, 0), -way * 1.4));
      this.puffs.setMatrixAt(this.puffs.count++, matrix.compose(position, rotation, new THREE.Vector3(size, size, size)));
      if (Math.random() < 0.4) effects.addWind({ x: position.x + (Math.random() - 0.5) * 2.4, y: 0.4 + Math.random() * 1.3, z: position.z + (Math.random() - 0.5) * 2.4 }, direction.x, direction.z);
    }
    this.puffs.instanceMatrix.needsUpdate = true;

    const gust = getStormGust(courseTime + 0.4, state);
    this.rainMove.time.value = time % 1000;
    this.rainMove.wind.value.set(3 + gust.x * gust.strength * 9, 1.5 + gust.z * gust.strength * 9);
    this.rainMove.middle.value.set(focus.x, focus.y + 5, focus.z);
    if (Math.random() < gust.strength * moment.seconds * 40) {
      const angle = Math.random() * Math.PI * 2;
      const reach = Math.random() * 9;
      effects.addWind({ x: Math.sin(angle) * reach - gust.x * 6, y: 0.4 + Math.random() * 2.2, z: Math.cos(angle) * reach - gust.z * 6 }, gust.x, gust.z);
    }
  }

  override hasRoomAt(position: Vec3, state: LevelState): boolean {
    return findFloor(STORM_LEVEL, { ...position, y: 0.5 }, -1, state) !== null;
  }

  private updateMats({ courseTime, state, eye }: Moment): void {
    const matrix = new THREE.Matrix4();
    const color = new THREE.Color();
    const nothing = new THREE.Matrix4().makeScale(0, 0, 0);
    STORM_LEVEL.solids.forEach((solid, mat) => {
      const { column, row } = MATS[mat]!;
      const pose = solid.getPose(courseTime, state);
      if (pose) matrix.compose(new THREE.Vector3(pose.position.x, pose.position.y, pose.position.z), new THREE.Quaternion(...pose.rotation), new THREE.Vector3(1, 1, 1));
      this.mats.setMatrixAt(mat, pose ? matrix : nothing);
      this.floats.setMatrixAt(mat, pose ? matrix : nothing);
      color.copy(MAT_COLORS[Math.min(2, Math.floor((Math.max(Math.abs(column), Math.abs(row)) + (Math.abs(column) + Math.abs(row)) / 2) / 1.8))]!);
      if ((column + row) % 2 === 0) color.multiplyScalar(0.86);
      const age = getMatAge(mat, courseTime, state);
      // It flickers faster and faster until the lightning comes.
      if (age > -WARNING_SECONDS && age < 0) {
        const share = 1 + age / WARNING_SECONDS;
        color.lerp(WARNING_COLOR, 0.25 + 0.75 * (0.5 + 0.5 * Math.sin(share ** 2 * 34)));
      } else if (age >= 0) color.setRGB(0.12, 0.1, 0.16);
      this.mats.setColorAt(mat, color);
    });
    this.mats.instanceMatrix.needsUpdate = this.floats.instanceMatrix.needsUpdate = true;
    this.mats.instanceColor!.needsUpdate = true;

    for (const { mesh, mat, corner, top } of this.ropes) {
      const pose = STORM_LEVEL.solids[mat]!.getPose(courseTime, state);
      const { column, row } = MATS[mat]!;
      // Every size of the raft hangs on its outer mats.
      const isHolding = pose !== null && getMatAge(mat, courseTime, state) < 0 && isMatUsed(MATS[mat]!, state.groupSize) && !isMatUsed({ ...MATS[mat]!, column: column + Math.sign(column), row: row + Math.sign(row) }, state.groupSize);
      // Right in front of the camera, a rope would only be a thick bar across the picture.
      mesh.visible = isHolding && Math.hypot(eye.x - pose.position.x, eye.z - pose.position.z) > 4.5;
      if (!mesh.visible || !pose) continue;
      const end = corner.clone().applyQuaternion(new THREE.Quaternion(...pose.rotation)).add(new THREE.Vector3(pose.position.x, pose.position.y, pose.position.z));
      const way = top.clone().sub(end);
      mesh.position.copy(end);
      mesh.scale.set(1, way.length(), 1);
      mesh.quaternion.setFromUnitVectors(new THREE.Vector3(0, 1, 0), way.normalize());
    }
  }

  private updateBolts({ courseTime, state, effects }: Moment): void {
    const strikes = getStrikes(state);
    const index = strikes.findLastIndex((strike) => strike.at <= courseTime);
    const strike = strikes[index];
    const age = strike ? courseTime - strike.at : Infinity;
    this.bolts.forEach((bolt, kind) => (bolt.visible = age < BOLT_SECONDS && Math.floor(age / 0.07) % 2 === kind));
    if (!strike || age > 1) return;
    const { x, z } = MATS[strike.mat]!;
    for (const bolt of this.bolts) bolt.position.set(x, 0, z);
    if (index !== this.shownStrike && age < 0.3) {
      this.shownStrike = index;
      effects.addSparks({ x, y: 0, z }, 34);
      effects.addDust({ x, y: 0, z }, 12, 2.4);
    }
  }
}

/** Tubes under a mat and a rope around it. */
function createFloat(): THREE.BufferGeometry {
  const half = MAT_SIZE / 2 - 0.12;
  return join([
    ...[-1, 1].map((side) => pill(0.27, MAT_SIZE - 0.9, side > 0 ? '#5a4fd0' : PALETTE.sun, { at: [side * 0.55, -0.48, 0], turn: [Math.PI / 2, 0, 0] })),
    ...[-1, 1].flatMap((side) => [
      pill(0.045, half * 1.7, PALETTE.cream, { at: [side * half, 0.02, 0], turn: [Math.PI / 2, 0, 0], finish: 'cloth' }),
      pill(0.045, half * 1.7, PALETTE.cream, { at: [0, 0.02, side * half], turn: [0, 0, Math.PI / 2], finish: 'cloth' }),
    ]),
  ]);
}

/** What somebody who fell off sits on. Its top is at the height of her seat. */
function createRiderCloud(): THREE.BufferGeometry {
  return join([[0, -0.1, 0, 0.85], [-0.75, -0.2, 0.1, 0.6], [0.75, -0.2, 0.1, 0.6], [0, -0.22, 0.65, 0.66], [0.1, -0.35, -0.6, 0.5], [-0.45, -0.5, -0.3, 0.55], [0.5, -0.5, 0.45, 0.55]]
    .map(([x, y, z, size]) => ball(size!, '#e4eaff', { at: [x!, y! - 0.45, z!], scale: [1, 0.72, 1], finish: 'fluff' }, 16)));
}

/** A cloud that rolls across the raft. It lies across its way, which is negative z. */
function createPuff(): THREE.BufferGeometry {
  return join(Array.from({ length: 13 }, (_, part) => {
    const angle = part * 2.4;
    return ball(0.34 + (part % 3) * 0.06, part % 4 ? '#f4f7ff' : '#b9c8ff', { at: [(part / 12 - 0.5) * 2.5, Math.sin(angle) * 0.24, Math.cos(angle) * 0.24], finish: 'fluff' }, 12);
  }));
}

/** A jagged line from the sky to the ground, as two crossed ribbons. */
function createBolt(kind: number): THREE.BufferGeometry {
  const random = createSequence(kind + 41);
  const points = Array.from({ length: 15 }, (_, index) => ({
    x: index === 0 ? 0 : (random() - 0.5) * 2.6, y: index * 3, z: index === 0 ? 0 : (random() - 0.5) * 2.6, width: 0.09 + index * 0.012,
  }));
  const positions: number[] = [];
  points.slice(1).forEach((to, index) => {
    const from = points[index]!;
    for (const [across, along] of [[1, 0], [0, 1]] as const) {
      const corners = [from, to].flatMap(({ x, y, z, width }) => [-1, 1].map((side) => [x + across * side * width, y, z + along * side * width])) as [number[], number[], number[], number[]];
      positions.push(...corners[0], ...corners[1], ...corners[2], ...corners[1], ...corners[3], ...corners[2]);
    }
  });
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(positions), 3));
  return geometry;
}
