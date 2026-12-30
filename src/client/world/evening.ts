import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import {
  ARMS, ARM_END, BAG_PIVOT, BAG_ROPE, BAG_WAY, BEAM_ARM, DRUM_ARM, EVENING_LEVEL, MAILBOX_RADIUS, PIER_END, PIER_HALF_WIDTH, SQUARE_HALF,
  getBeamAngle, getMailboxPosition, getOpenMailbox, placeOnArm,
} from '../../shared/levels/evening.ts';
import { clamp } from '../../shared/math.ts';
import type { Vec3 } from '../../shared/math.ts';
import { PARCEL_DROP_SECONDS } from '../../shared/rules/evening.ts';
import type { Solid } from '../../shared/solid.ts';
import { PALETTE } from '../palette.ts';
import { ball, createIsland, join, paint, pill, place, ring, tube } from '../shapes.ts';
import { EVENING } from '../sky.ts';
import type { CloudPlan, Raft } from '../sky.ts';
import { Place, createGlow, createHalo, createSequence, createShell, fadeAlongY, getMaterial, painted } from './place.ts';
import type { Moment } from './place.ts';
import { createBalloon, createBiplane } from './toys.ts';

/** Every arm has its own color, on the mailbox and on the flags. */
export const ARM_COLORS = [PALETTE.coral, PALETTE.cobalt, PALETTE.mint, '#8a4fe0'] as const;
const LAMP_HEIGHT = 9.4;
const PODIUM = { x: 0, y: 1.2, z: 38 };
const MOST_PARCELS = 24;
/** How high above the feet a parcel is carried. */
const CARRY_HEIGHT = 1.72;

const HOUSE_ISLANDS: readonly Vec3[] = [[1, 1], [1, -1], [-1, -1], [-1, 1]].map(([x, z]) => ({ x: x! * 13.2, y: -0.6, z: z! * 13.2 }));

const RAFTS: readonly Raft[] = ARMS.flatMap((direction, arm) => [-1, 1].map((side) => {
  const away = { x: -direction.z * side, z: direction.x * side };
  return { ...placeOnArm(arm, 22.4, side * 9.4, 0.7), turn: Math.atan2(away.z, -away.x) };
}));

export class EveningPlace extends Place {
  readonly weather = EVENING;
  readonly clouds: CloudPlan = {
    isRound: true,
    feet: [{ x: 0, y: -10, z: 0 }, ...ARMS.map((_, arm) => placeOnArm(arm, 17.6, 0, -8)), ...HOUSE_ISLANDS.map(({ x, z }) => ({ x, y: -9, z })), { ...PODIUM, y: -7 }],
    rafts: RAFTS,
  };
  readonly podium = PODIUM;
  protected override readonly ropeLength = BAG_ROPE;
  private readonly beam: THREE.Mesh;
  private readonly column: THREE.Mesh;
  private readonly pointer: THREE.Mesh;
  private readonly arrow: THREE.Mesh;
  private readonly lamps: THREE.Mesh[] = [];
  private readonly planes: THREE.Mesh[] = [];
  private readonly balloons: THREE.Mesh[] = [];
  private readonly drums: THREE.Object3D[] = [];
  private readonly parcels: { small: THREE.InstancedMesh; big: THREE.InstancedMesh; parachutes: THREE.InstancedMesh };
  private readonly openLamp = createGlow('#9dffb0', 2.2);
  private readonly closedLamp = createGlow('#ff5a4a', 0.8);

  constructor() {
    super(EVENING_LEVEL);
    this.createSolids();
    this.createIslands();
    this.createTown();
    this.createPodium();
    this.createSky();
    this.createAudience(RAFTS);

    const lightBeam = fadeAlongY(new THREE.CylinderGeometry(0.3, 2, 26, 24, 1, true).translate(0, -13, 0), (share) => share ** 1.6);
    this.beam = this.addHalo(lightBeam.rotateX(-Math.PI / 2), '#ffe1a0', 0.75);
    this.beam.rotation.order = 'YXZ';
    this.beam.position.set(0, LAMP_HEIGHT, 0);
    this.column = this.addHalo(fadeAlongY(new THREE.CylinderGeometry(2, 2, 13, 32, 1, true).translate(0, 6.5, 0), (share) => (1 - share) ** 2), '#a8ffb8', 0.32);
    this.pointer = this.addGlowing(place(new THREE.ConeGeometry(0.42, 0.75, 4), { turn: [Math.PI, 0, 0] }), '#c8ffd0', 1.7);
    const outline = new THREE.Shape([[0, 0.62], [0.55, -0.05], [0.2, -0.05], [0.2, -0.5], [-0.2, -0.5], [-0.2, -0.05], [-0.55, -0.05]].map(([x, y]) => new THREE.Vector2(x, y)));
    this.arrow = this.addGlowing(new THREE.ExtrudeGeometry(outline, { depth: 0.08, bevelEnabled: false }).rotateX(-Math.PI / 2), '#d6ffdc', 1.6);
    this.parcels = { small: this.addInstances(createParcel(0.6, PALETTE.wood, PALETTE.coral)), big: this.addInstances(createParcel(0.95, PALETTE.sun, PALETTE.cobalt)), parachutes: this.addInstances(createParachute()) };
  }

  private addHalo(geometry: THREE.BufferGeometry, color: string, strength: number): THREE.Mesh {
    const mesh = new THREE.Mesh(geometry, createHalo(color, strength));
    mesh.renderOrder = 2;
    this.group.add(mesh);
    return mesh;
  }

  private addGlowing(geometry: THREE.BufferGeometry, color: string, strength: number): THREE.Mesh {
    const mesh = new THREE.Mesh(geometry, createGlow(color, strength));
    this.group.add(mesh);
    return mesh;
  }

  private addInstances(geometry: THREE.BufferGeometry): THREE.InstancedMesh {
    const mesh = new THREE.InstancedMesh(geometry, painted, MOST_PARCELS);
    mesh.castShadow = true;
    mesh.frustumCulled = false;
    mesh.count = 0;
    this.group.add(mesh);
    return mesh;
  }

  protected override createSpecial(solid: Solid): THREE.BufferGeometry | null {
    if (solid.look === 'lighthouse') return createLighthouse();
    if (solid.look === 'mailbox') return createMailbox(solid.variant);
    if (solid.look === 'drum' && solid.shape.kind === 'cylinder') return createDrum(solid.shape.radius, solid.shape.halfHeight);
    return super.createSpecial(solid);
  }

  protected override createMover(solid: Solid): THREE.Object3D {
    const object = super.createMover(solid);
    if (solid.look === 'drum') this.drums.push(object);
    return object;
  }

  private createIslands(): void {
    const parts = [createIsland(9.6, 9.6, 17, 3, { at: [0, -1.15, 0] })];
    ARMS.forEach((direction, arm) => {
      const pier = placeOnArm(arm, (ARM_END + PIER_END) / 2, 0, -1.15);
      const [width, depth] = direction.x ? [3.7, 4.9] : [4.9, 3.7];
      parts.push(createIsland(width, depth, 11, arm * 2 + 5, { at: [pier.x, pier.y, pier.z] }));
      // Little lamps along the edge
      for (const side of [-1, 1]) {
        const { x, z } = placeOnArm(arm, PIER_END - 0.35, side * (PIER_HALF_WIDTH - 0.35));
        parts.push(pill(0.07, 2.2, PALETTE.ink, { at: [x, 1.1, z] }), ball(0.16, PALETTE.ink, { at: [x, 2.36, z] }));
      }
      if (arm === DRUM_ARM || arm === BEAM_ARM) return;
      for (let way = SQUARE_HALF + 1.4; way < ARM_END; way += 2.7) {
        for (const side of [-1, 1]) {
          const { x, z } = placeOnArm(arm, way, side * 2.2);
          parts.push(pill(0.18, 9, '#e6d3ae', { at: [x, -5.6, z] }));
        }
      }
    });
    // Posts that carry the drums and the beams
    for (const [arm, places] of [[DRUM_ARM, [[8.4, -1.7], [8.4, 1.7], [10.8, 0], [10.8, 3], [10.8, -3], [13.2, -1.7], [13.2, 1.7]]], [BEAM_ARM, [[8.6, -1.9], [8.6, 1.9], [13, -1.9], [13, 1.9]]]] as const) {
      for (const [way, aside] of places) {
        const { x, z } = placeOnArm(arm, way, aside);
        parts.push(pill(0.26, 10, '#e6d3ae', { at: [x, -6.2, z] }));
      }
    }
    // Frame for the mailbag
    const { x } = placeOnArm(BEAM_ARM, BAG_WAY);
    for (const side of [-1, 1]) parts.push(pill(0.24, BAG_PIVOT + 6, PALETTE.coral, { at: [x, BAG_PIVOT / 2 - 3, side * 6.4], turn: [side * -0.06, 0, 0] }));
    parts.push(pill(0.24, 12.2, PALETTE.cream, { at: [x, BAG_PIVOT + 0.15, 0], turn: [Math.PI / 2, 0, 0] }), ball(0.4, PALETTE.sun, { at: [x, BAG_PIVOT + 0.1, 0] }));
    this.addMesh(join(parts));
  }

  /** Houses with lit windows on four islands, and strings of lights between them and the lighthouse. */
  private createTown(): void {
    const random = createSequence(11);
    const walls: THREE.BufferGeometry[] = [];
    const windows: THREE.BufferGeometry[] = [];
    const bulbs: THREE.BufferGeometry[] = [];
    HOUSE_ISLANDS.forEach((island, index) => {
      walls.push(createIsland(4.4, 4.4, 11, index + 20, { at: [island.x, island.y, island.z] }));
      const turn = Math.atan2(island.x, island.z);
      for (const [aside, back, size] of [[-1.75, 0.2, 1], [0.35, -0.7, 1.25], [2.25, 0.4, 0.9]] as const) {
        const house = createHouse(Math.floor(random() * 5), size, 2.2 + random() * 1.4, random() > 0.5);
        const move = new THREE.Matrix4().makeRotationY(turn).setPosition(island.x + Math.cos(turn) * aside + Math.sin(turn) * back, island.y, island.z - Math.sin(turn) * aside + Math.cos(turn) * back);
        walls.push(house.walls.applyMatrix4(move));
        windows.push(house.windows.applyMatrix4(move));
      }
      for (let tree = 0; tree < 2; tree++) {
        const [x, z] = [island.x + (random() - 0.5) * 3 + Math.sign(island.x) * 1.8, island.z + (random() - 0.5) * 3 + Math.sign(island.z) * 1.8];
        walls.push(pill(0.12, 0.8, PALETTE.wood, { at: [x, island.y + 0.6, z] }), ball(0.75, tree ? '#4f9e5b' : '#e58a4a', { at: [x, island.y + 1.6, z], scale: [1, 1.2, 1], finish: 'leather' }));
      }
      // High enough to stay out of the way of the camera
      const pole = { x: island.x * 0.8, y: 8.4, z: island.z * 0.8 };
      walls.push(pill(0.09, pole.y - island.y, PALETTE.ink, { at: [pole.x, (pole.y + island.y) / 2, pole.z] }), ball(0.18, PALETTE.sun, { at: [pole.x, pole.y + 0.1, pole.z] }));
      this.addString(bulbs, { x: 0, y: LAMP_HEIGHT + 0.4, z: 0 }, pole, 0.9);
    });
    ARMS.forEach((_, arm) => {
      const lamps = [-1, 1].map((side) => placeOnArm(arm, PIER_END - 0.35, side * (PIER_HALF_WIDTH - 0.35), 2.4)) as [Vec3, Vec3];
      this.addString(bulbs, ...lamps, 0.5);
      for (const { x, y, z } of lamps) bulbs.push(new THREE.SphereGeometry(0.2, 10, 8).translate(x, y + 0.05, z));
    });
    this.addMesh(join(walls));
    this.group.add(new THREE.Mesh(join(windows), createGlow('#ffc46b', 1.35)), new THREE.Mesh(join(bulbs), createGlow('#ffd98a', 1.7)));
  }

  /** Bulbs on a rope that hangs through between two points. */
  private addString(bulbs: THREE.BufferGeometry[], from: Vec3, to: Vec3, sag: number): void {
    const length = Math.hypot(to.x - from.x, to.y - from.y, to.z - from.z);
    const count = Math.round(length / 0.95);
    for (let bulb = 1; bulb < count; bulb++) {
      const share = bulb / count;
      bulbs.push(new THREE.SphereGeometry(0.095, 8, 6).translate(
        from.x + (to.x - from.x) * share, from.y + (to.y - from.y) * share - Math.sin(share * Math.PI) * sag, from.z + (to.z - from.z) * share,
      ));
    }
  }

  /** In front of the post office, away from the town, everybody meets after the round. */
  private createPodium(): void {
    const { x, y, z } = PODIUM;
    const parts = [
      createIsland(12, 7.5, 13, 9, { at: [x, y - 1.25, z + 1] }),
      paint(place(new RoundedBoxGeometry(17, 6.4, 1.4, 4, 0.3), { at: [x, y + 3.1, z + 5.2] }), '#f2795a'),
      paint(place(new RoundedBoxGeometry(18, 0.6, 2, 3, 0.2), { at: [x, y + 6.4, z + 5.1] }), PALETTE.cream),
      place(ring(2.1, 0.4, PALETTE.cream, {}, Math.PI), { at: [x, y + 6.6, z + 5] }),
      ball(1.5, PALETTE.sun, { at: [x, y + 7.6, z + 5], scale: [1, 1, 0.3] }),
    ];
    const windows: THREE.BufferGeometry[] = [];
    for (let column = 0; column < 7; column++) {
      const windowX = x + (column - 3) * 2.35;
      parts.push(place(ring(0.72, 0.13, PALETTE.cream, {}, Math.PI), { at: [windowX, y + 3.5, z + 4.5] }), pill(0.12, 5.4, PALETTE.cream, { at: [windowX + 1.18, y + 3, z + 4.45] }));
      windows.push(place(new THREE.CircleGeometry(0.66, 20, 0, Math.PI), { at: [windowX, y + 3.5, z + 4.46], turn: [0, Math.PI, 0] }).toNonIndexed(), place(new THREE.PlaneGeometry(1.32, 2.1), { at: [windowX, y + 2.46, z + 4.46], turn: [0, Math.PI, 0] }).toNonIndexed());
    }
    this.addMesh(join(parts));
    this.addMesh(createShell({ shape: { kind: 'box', half: { x: 9.5, y: 0.4, z: 5 } } }, 4), getMaterial('square')).position.set(x, y - 0.4, z);
    this.group.add(new THREE.Mesh(join(windows), createGlow('#ffc46b', 1.15)));
  }

  private createSky(): void {
    for (let index = 0; index < 4; index++) {
      const balloon = this.addMesh(createBalloon(index));
      const angle = index * 1.6 + 0.8;
      balloon.position.set(Math.sin(angle) * (34 + index * 5), 9 + index * 3, Math.cos(angle) * (34 + index * 5));
      this.balloons.push(balloon);
    }
    for (let index = 0; index < 2; index++) {
      const plane = this.addMesh(createBiplane(index));
      const propeller = this.addMesh(pill(0.09, 1.7, PALETTE.wood), undefined, plane);
      propeller.position.set(0, 0, -1.95);
      this.addSpinner(propeller, 'z', 25);
      this.planes.push(plane);
    }
    for (let arm = 0; arm < 4; arm++) {
      const { x, z } = placeOnArm(arm, MAILBOX_RADIUS, 0);
      const lamp = new THREE.Mesh(new THREE.SphereGeometry(0.2, 14, 10), this.closedLamp);
      lamp.position.set(x, 2.35, z);
      this.group.add(lamp);
      this.lamps.push(lamp);
    }
  }

  override releaseSpring(position: Vec3): void {
    const nearest = this.drums.reduce((best, drum) => (getDistance(drum, position) < getDistance(best, position) ? drum : best));
    nearest.scale.y = 0.45;
  }

  override update(moment: Moment): void {
    super.update(moment);
    const { courseTime, state, seconds, time, beat, poses, ownId } = moment;
    const isOver = courseTime < -100;
    for (const drum of this.drums) drum.scale.y += (1 + Math.max(0, 0.12 - (beat % 1) * 0.3) - drum.scale.y) * Math.min(1, seconds * 10);

    const open = getOpenMailbox(courseTime, state);
    this.beam.rotation.set(0.42, getBeamAngle(courseTime, state), 0);
    const mailbox = getMailboxPosition(open);
    this.column.position.set(mailbox.x, 0, mailbox.z);
    this.column.visible = this.pointer.visible = !isOver;
    this.column.rotation.y = time * 0.5;
    this.pointer.position.set(mailbox.x, 3.5 + Math.abs(Math.sin(beat * Math.PI)) * 0.6, mailbox.z);
    this.pointer.rotation.y = time * 2;
    this.lamps.forEach((lamp, arm) => (lamp.material = arm === open && !isOver ? this.openLamp : this.closedLamp));

    this.updateParcels(moment);
    const own = poses.get(ownId);
    this.arrow.visible = own !== undefined && state.parcels.some((parcel) => parcel.holder === ownId);
    if (own && this.arrow.visible) {
      const direction = Math.atan2(mailbox.x - own.position.x, mailbox.z - own.position.z);
      const reach = 1.5 + Math.abs(Math.sin(beat * Math.PI)) * 0.25;
      this.arrow.position.set(own.position.x + Math.sin(direction) * reach, own.position.y + 0.12, own.position.z + Math.cos(direction) * reach);
      this.arrow.rotation.y = direction + Math.PI;
    }

    this.balloons.forEach((balloon, index) => {
      balloon.position.y = 9 + index * 3 + Math.sin(time * 0.6 + index * 1.7) * 0.6;
      balloon.rotation.y = Math.sin(time * 0.2 + index) * 0.4;
    });
    this.planes.forEach((plane, index) => {
      const angle = time * 0.2 + index * Math.PI;
      plane.position.set(Math.cos(angle) * 42, 18 + index * 5 + Math.sin(angle * 3) * 2, Math.sin(angle) * 42);
      plane.rotation.set(0, Math.atan2(Math.sin(angle), -Math.cos(angle)), 0.4, 'YXZ');
    });
  }

  private updateParcels({ courseTime, state, time, poses }: Moment): void {
    const { small, big, parachutes } = this.parcels;
    small.count = big.count = parachutes.count = 0;
    if (courseTime < -100) return;
    const matrix = new THREE.Matrix4();
    const rotation = new THREE.Quaternion();
    const up = new THREE.Vector3(0, 1, 0);
    for (const parcel of state.parcels.slice(0, MOST_PARCELS)) {
      const half = parcel.isBig ? 0.475 : 0.3;
      const holder = parcel.holder ? poses.get(parcel.holder) : undefined;
      const mesh = parcel.isBig ? big : small;
      if (parcel.holder && !holder) continue;
      if (holder) {
        const forward = 0.16;
        rotation.setFromAxisAngle(up, holder.facing);
        matrix.compose(new THREE.Vector3(holder.position.x - Math.sin(holder.facing) * forward, holder.position.y + CARRY_HEIGHT + half, holder.position.z - Math.cos(holder.facing) * forward), rotation, new THREE.Vector3(1, 1, 1));
        mesh.setMatrixAt(mesh.count++, matrix);
        continue;
      }
      const left = parcel.freeAt - courseTime;
      const isSailing = left > 0.3;
      const height = isSailing ? clamp(left / PARCEL_DROP_SECONDS, 0, 3) * 7 : Math.sin(clamp(left / 0.25, 0, 1) * Math.PI) * 0.6 + 0.1 + Math.sin(time * 3 + parcel.id) * 0.06;
      rotation.setFromAxisAngle(up, time * (isSailing ? 0.6 : 0.9) + parcel.id);
      const position = new THREE.Vector3(parcel.x, parcel.y + half + height, parcel.z);
      matrix.compose(position, rotation, new THREE.Vector3(1, 1, 1));
      mesh.setMatrixAt(mesh.count++, matrix);
      if (isSailing) {
        position.y += half;
        matrix.compose(position, rotation, new THREE.Vector3(1, 1, 1));
        parachutes.setMatrixAt(parachutes.count++, matrix);
      }
    }
    for (const mesh of [small, big, parachutes]) mesh.instanceMatrix.needsUpdate = true;
  }
}

function getDistance({ position }: THREE.Object3D, point: Vec3): number {
  return Math.hypot(position.x - point.x, position.z - point.z);
}

function createParcel(size: number, color: string, ribbon: string): THREE.BufferGeometry {
  const box = (x: number, y: number, z: number): THREE.BufferGeometry => new RoundedBoxGeometry(x, y, z, 2, 0.05);
  return join([
    paint(box(size, size, size), color, 'cloth'),
    paint(box(size * 1.03, size * 1.03, size * 0.2), ribbon), paint(box(size * 0.2, size * 1.03, size * 1.03), ribbon),
    ...[-1, 1].map((side) => ring(size * 0.15, size * 0.05, ribbon, { at: [side * size * 0.16, size * 0.58, 0], turn: [0, 0, side * 0.5] })),
    paint(place(box(size * 0.34, size * 0.24, 0.03), { at: [size * 0.27, -size * 0.2, -size * 0.5] }), PALETTE.cream),
  ]);
}

function createParachute(): THREE.BufferGeometry {
  return join([
    paint(place(new THREE.SphereGeometry(0.95, 18, 8, 0, Math.PI * 2, 0, 1.25), { scale: [1, 0.75, 1], at: [0, 1.1, 0] }), PALETTE.cream, 'cloth'),
    ring(0.9, 0.05, PALETTE.coral, { at: [0, 1.33, 0], turn: [Math.PI / 2, 0, 0] }),
    ...[0, 1, 2, 3].map((line) => {
      const angle = (line / 4) * Math.PI * 2 + 0.8;
      return pill(0.012, 1.45, PALETTE.cream, { at: [Math.cos(angle) * 0.45, 0.68, Math.sin(angle) * 0.45], turn: [Math.sin(angle) * 0.58, 0, -Math.cos(angle) * 0.58] });
    }),
  ]);
}

/** Around the middle of its tower, which is 10 meters high. */
function createLighthouse(): THREE.BufferGeometry {
  const parts: THREE.BufferGeometry[] = [tube(1.85, 2, 0.5, PALETTE.petrol, { at: [0, -4.75, 0] }, 28)];
  for (let stripe = 0; stripe < 6; stripe++) {
    const bottom = 1.5 - stripe * 0.1;
    parts.push(tube(bottom - 0.1, bottom, 1.4, stripe % 2 ? PALETTE.cream : PALETTE.coral, { at: [0, -4 + stripe * 1.36, 0] }, 28));
  }
  parts.push(
    tube(1.45, 1.1, 0.35, PALETTE.petrol, { at: [0, 3.75, 0] }, 24), ring(1.42, 0.06, PALETTE.sun, { at: [0, 4.3, 0], turn: [Math.PI / 2, 0, 0] }),
    ...Array.from({ length: 8 }, (_, post) => pill(0.03, 0.42, PALETTE.sun, { at: [Math.cos((post / 4) * Math.PI) * 1.42, 4.1, Math.sin((post / 4) * Math.PI) * 1.42] })),
    tube(0.72, 0.72, 1.1, '#fff3b8', { at: [0, 4.45, 0], finish: 'fluff' }, 16),
    tube(0.12, 1.15, 0.9, PALETTE.coral, { at: [0, 5.4, 0] }, 20), ball(0.2, PALETTE.sun, { at: [0, 5.95, 0] }),
  );
  // Door and round windows towards all sides
  for (const turn of [0, 1, 2, 3]) {
    const angle = (turn * Math.PI) / 2 + Math.PI / 4;
    parts.push(ball(0.3, PALETTE.sun, { at: [Math.sin(angle) * 1.3, -0.6, Math.cos(angle) * 1.3], scale: [1, 1, 0.35], turn: [0, angle, 0] }));
  }
  return join(parts);
}

/** A round-shouldered box on a post with a slot towards the square. */
function createMailbox(arm: number): THREE.BufferGeometry {
  const color = ARM_COLORS[arm]!;
  const { x, z } = ARMS[arm]!;
  return place(join([
    tube(0.75, 0.85, 0.25, PALETTE.cream, { at: [0, -0.83, 0] }, 24),
    paint(place(new RoundedBoxGeometry(1.3, 1.35, 1.1, 4, 0.25), { at: [0, -0.02, 0] }), color),
    paint(place(new THREE.CylinderGeometry(0.65, 0.65, 1.1, 24, 1, false, 0, Math.PI), { at: [0, 0.6, 0], turn: [Math.PI / 2, -Math.PI / 2, 0] }), color),
    paint(place(new RoundedBoxGeometry(0.9, 0.2, 0.1, 2, 0.05), { at: [0, 0.42, -0.56] }), PALETTE.ink),
    paint(place(new RoundedBoxGeometry(1.02, 0.1, 0.2, 2, 0.04), { at: [0, 0.57, -0.58] }), PALETTE.cream),
    // Envelope as a sign
    paint(place(new RoundedBoxGeometry(0.62, 0.42, 0.06, 2, 0.03), { at: [0, -0.12, -0.56] }), PALETTE.cream),
    ball(0.07, PALETTE.coral, { at: [0, -0.1, -0.6], scale: [1, 1, 0.5] }, 10),
    pill(0.04, 0.6, PALETTE.steel, { at: [0.72, 0.5, 0] }), paint(place(new RoundedBoxGeometry(0.06, 0.26, 0.42, 1, 0.03), { at: [0.74, 0.75, 0.2] }), PALETTE.sun),
    pill(0.05, 0.5, PALETTE.steel, { at: [0, 1.25, 0] }),
  ]), { turn: [0, Math.atan2(x, z), 0] });
}

function createDrum(radius: number, halfHeight: number): THREE.BufferGeometry {
  return join([
    tube(radius * 0.94, radius * 0.8, halfHeight * 1.8, PALETTE.cobalt, { at: [0, -0.06, 0] }, 30),
    ring(radius * 0.92, 0.12, PALETTE.sun, { at: [0, halfHeight - 0.08, 0], turn: [Math.PI / 2, 0, 0] }),
    tube(radius * 0.88, radius * 0.88, 0.06, '#ff8a6b', { at: [0, halfHeight - 0.03, 0], finish: 'rubber' }, 30),
    tube(radius * 0.4, radius * 0.4, 0.02, PALETTE.cream, { at: [0, halfHeight + 0.005, 0], finish: 'rubber' }, 24),
  ]);
}

/** Its front looks to negative z. */
function createHouse(kind: number, size: number, height: number, hasChimney: boolean): { walls: THREE.BufferGeometry; windows: THREE.BufferGeometry } {
  const color = ['#f7c6a0', '#ff9b80', '#8fd0d8', '#ffe0a3', '#c9b0f0'][kind]!;
  const roof = [PALETTE.coral, PALETTE.petrol, PALETTE.coral, '#8a4fe0', PALETTE.cobalt][kind]!;
  const [width, depth] = [1.7 * size, 1.6 * size];
  const walls = [
    paint(place(new RoundedBoxGeometry(width, height, depth, 3, 0.14), { at: [0, height / 2 - 0.2, 0] }), color, 'leather'),
    // A roof with three edges, lying on its side
    paint(place(new THREE.CylinderGeometry(width * 0.72, width * 0.72, depth * 1.16, 3), { at: [0, height - 0.2 + width * 0.27, 0], turn: [-Math.PI / 2, 0, 0], scale: [1, 0.85, 1] }), roof),
    paint(place(new RoundedBoxGeometry(0.42, 0.85, 0.08, 2, 0.03), { at: [-width * 0.2, 0.2, -depth / 2] }), PALETTE.wood),
  ];
  if (hasChimney) walls.push(tube(0.13, 0.13, 0.8, PALETTE.cream, { at: [width * 0.28, height + width * 0.45, depth * 0.2] }, 10));
  const windows: THREE.BufferGeometry[] = [];
  for (let floor = 0; floor < Math.floor(height / 1.1); floor++) {
    for (const side of [-1, 1]) {
      if (floor === 0 && side < 0) continue;
      const at: [number, number, number] = [side * width * 0.22, 0.5 + floor * 1.05, -depth / 2 - 0.02];
      walls.push(paint(place(new RoundedBoxGeometry(0.48, 0.56, 0.06, 1, 0.02), { at }), PALETTE.cream));
      windows.push(new THREE.BoxGeometry(0.34, 0.42, 0.08).translate(...at));
    }
  }
  return { walls: join(walls), windows: join(windows.map((window) => window.toNonIndexed())) };
}
