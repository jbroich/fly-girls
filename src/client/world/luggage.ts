import * as THREE from 'three';
import {
  COLUMN_COUNT, COLUMN_WIDTH, CRATE_HALF_DEPTH, DRIFT_SHARE, FIELD_HALF, GEARS, HIGH_HEIGHT, LOW_HEIGHT, LUGGAGE_LEVEL, SCANNER_Z, WALL_SLOTS, getGear, getRollingPiece, getWall, getWallSpeed, getWallWay,
} from '../../shared/levels/luggage.ts';
import { createGlow, createLacquer, painted } from '../materials.ts';
import { PALETTE } from '../palette.ts';
import { ball, block, buildSimple, join, paint, pill, place, ring, tube } from '../shapes.ts';
import { EVENING } from '../sky.ts';
import type { Weather } from '../sky.ts';
import { createArrows } from '../textures.ts';
import { ArenaPlace } from './arena.ts';
import { createIsland } from './islands.ts';
import type { Moment } from './place.ts';
import { createBolts, createCrate, createLampPost, put } from './props.ts';
import { createSuitcase } from './toys.ts';

/** Late afternoon, warm and golden. */
const AFTERNOON: Weather = {
  ...EVENING, high: '#3c6fd0', middle: '#8fb6ee', low: '#ffe2b0', glow: '#ff9a4a', sunDirection: [-0.66, 0.55, 0.5], sunColor: '#ffd39a', sunStrength: 4,
  ambience: 1.3, cloudLight: '#ffeed8', cloudShade: '#8b8fdc', cloudGlow: '#ff9f6a', stars: 0,
};

const KIND_COUNT = 3;
/** Length of a piece of the belt with one arrow on it. */
const ARROW_LENGTH = 2;
/** So long the lamps flash after shifting up. */
const FLASH_SECONDS = 1.6;

export class LuggagePlace extends ArenaPlace {
  readonly weather = AFTERNOON;
  private readonly lows: THREE.InstancedMesh[];
  private readonly highs: THREE.InstancedMesh[];
  /** The tall ones on wheels, in a color of their own. */
  private readonly rolling: THREE.InstancedMesh;
  private readonly strips: THREE.Mesh[] = [];
  private readonly belt = createArrows('#3c5a66', '#ffc22e');
  private readonly rollers: THREE.Mesh[] = [];
  /** One for every gear. */
  private readonly lamps: THREE.Mesh[] = [];
  private readonly lampOn = createGlow('#ffd23e', 2.2);
  private readonly lampOff = createGlow('#4a3420', 1);

  constructor() {
    super(LUGGAGE_LEVEL, { seatsAt: 23, islandsAt: 46, height: 1.6, podium: { x: 0, y: 0, z: 42 }, feet: [{ x: 0, y: -10, z: -5 }, { x: 0, y: -10, z: 5 }] });
    this.createSolids();
    const most = COLUMN_COUNT * WALL_SLOTS;
    const half = { x: COLUMN_WIDTH / 2 - 0.05, z: CRATE_HALF_DEPTH };
    this.lows = Array.from({ length: KIND_COUNT }, (_, kind) => this.addInstances(createSuitcase({ x: half.x, y: LOW_HEIGHT / 2, z: half.z }, kind), painted, most));
    this.highs = Array.from({ length: KIND_COUNT }, (_, kind) => this.addInstances(createTrunk(half.x, HIGH_HEIGHT / 2, half.z, kind), painted, most));
    this.rolling = this.addInstances(createRollingTrunk(half.x, HIGH_HEIGHT / 2, half.z), painted, WALL_SLOTS);
    this.addMesh(createIsland({ width: 6.9, depth: 11.9, height: 8, hull: 'cobalt', at: [0, -0.6, 0], hasLawn: false })).castShadow = false;
    this.createBelt();
    this.createScanner();
    this.createStage(this.podium, { wall: '#e0644a', rays: '#f07f62', frame: PALETTE.cream, hull: 'mint' });
    this.createSurroundings([{ x: 0, y: -9.8, z: 0, size: 6, turn: 0 }]);
  }

  /** The floor itself runs. Its arrows show how fast. */
  private createBelt(): void {
    const [width, depth] = [FIELD_HALF.x * 2, FIELD_HALF.z * 2];
    const surface = new THREE.PlaneGeometry(depth, width).rotateX(-Math.PI / 2).rotateY(-Math.PI / 2).translate(0, 0.012, 0);
    const uv = surface.getAttribute('uv');
    for (let corner = 0; corner < uv.count; corner++) uv.setXY(corner, (uv.getX(corner) * depth) / ARROW_LENGTH, (uv.getY(corner) * width) / ARROW_LENGTH);
    this.addMesh(surface, createLacquer({ map: this.belt, roughness: 0.6, clearcoat: 0.4, clearcoatRoughness: 0.3 })).castShadow = false;
    for (const side of [-1, 1]) {
      const roller = this.addMesh(join([
        tube(0.42, 0.42, width, PALETTE.rubber, { turn: [0, 0, Math.PI / 2] }, 18),
        ...Array.from({ length: 8 }, (_, groove) => block(width, 0.1, 0.1, 0.04, PALETTE.steel, { at: [0, Math.cos((groove / 8) * Math.PI * 2) * 0.42, Math.sin((groove / 8) * Math.PI * 2) * 0.42] })),
      ]));
      roller.position.set(0, -0.44, side * (FIELD_HALF.z + 0.05));
      this.rollers.push(roller);
    }
  }

  /** The machine that spits out the walls, with rubber strips that swing when one comes. */
  private createScanner(): void {
    const z = SCANNER_Z - 1.2;
    const width = FIELD_HALF.x * 2;
    this.addMesh(join([
      block(width + 3, 1.6, 4, 0.5, PALETTE.petrol, { at: [0, 4.6, z] }), block(width + 3.6, 0.5, 4.5, 0.2, PALETTE.sun, { at: [0, 5.5, z] }),
      ...[-1, 1].flatMap((side) => [
        block(1.3, 7.4, 4, 0.45, PALETTE.petrol, { at: [side * (FIELD_HALF.x + 0.95), 1.2, z] }),
        ...[0, 1, 2].map((lamp) => ball(0.26, [PALETTE.coral, PALETTE.sun, PALETTE.mint][lamp]!, { at: [side * (FIELD_HALF.x + 0.95), 3.6 - lamp * 0.8, z + 2.05], scale: [1, 1, 0.5] }, 14)),
        ring(1, 0.18, PALETTE.steel, { at: [side * 4.6, 6.6, z], turn: [0, side * 0.5, 0] }), tube(0.14, 0.2, 1.4, PALETTE.steel, { at: [side * 4.6, 6.1, z] }),
      ]),
    ]));
    // Bolts and hazard stripes on the machine, and on its roof whatever nobody has picked up
    this.addMesh(join(buildSimple(() => [
      ...[4, 5.15].flatMap((y) => createBolts([-FIELD_HALF.x - 1.2, y, z + 2.02], [FIELD_HALF.x + 1.2, y, z + 2.02], 18, 0, PALETTE.sun, 0.11)),
      ...[-1, 1].flatMap((side) => [
        ...createBolts([side * (FIELD_HALF.x + 0.5), 4, z + 2.02], [side * (FIELD_HALF.x + 0.5), -1.6, z + 2.02], 8, 0, PALETTE.sun, 0.1), ...createBolts([side * (FIELD_HALF.x + 1.4), 4, z + 2.02], [side * (FIELD_HALF.x + 1.4), -1.6, z + 2.02], 8, 0, PALETTE.sun, 0.1),
        ...[0, 1, 2, 3].map((stripe) => block(1.1, 0.24, 0.08, 0.03, stripe % 2 ? PALETTE.ink : PALETTE.sun, { at: [side * (FIELD_HALF.x + 0.95), 0.9 - stripe * 0.3, z + 2.02], turn: [0, 0, 0.35] }, 1)),
        ...put([createSuitcase({ x: 0.8, y: 0.45, z: 0.55 }, 4 + side)], [side * (FIELD_HALF.x - 0.2), 6.2, z - 0.4], 0.4), ...put([createSuitcase({ x: 0.6, y: 0.35, z: 0.45 }, 2 + side)], [side * (FIELD_HALF.x - 0.35), 7, z - 0.4], -0.3),
        ...put([createSuitcase({ x: 0.55, y: 0.8, z: 0.5 }, 3 + side)], [side * (FIELD_HALF.x + 1.1), 6.55, z + 0.6], 0.2), ...put(createCrate(1.1), [side * (FIELD_HALF.x + 1.05), 5.75, z - 1], 0.5), ...put(createLampPost(2.4, 1), [side * (FIELD_HALF.x + 0.4), 5.7, z + 1.5], side * 1.2),
      ]),
    ])));
    this.addBanner('SPERRGEPÄCK', 9.4, { x: 0, y: 4.6, z: z + 1.95 }, PALETTE.coral);
    this.addMesh(block(6.6, 1.5, 0.7, 0.3, PALETTE.ink, { at: [0, 6.5, z + 1.4] }));
    for (let gear = 0; gear < GEARS.length; gear++) {
      const lamp = this.addMesh(new THREE.SphereGeometry(0.46, 20, 14), this.lampOff);
      lamp.position.set((gear - (GEARS.length - 1) / 2) * 1.5, 6.5, z + 1.7);
      this.lamps.push(lamp);
    }
    const inside = new THREE.Mesh(new THREE.PlaneGeometry(width + 0.4, 4), createGlow('#1c2b36', 1));
    inside.position.set(0, 2, SCANNER_Z + 0.3);
    this.group.add(inside);
    for (let strip = 0; strip < COLUMN_COUNT * 2; strip++) {
      const mesh = this.addMesh(block(COLUMN_WIDTH / 2 - 0.08, 3.7, 0.07, 0.03, strip % 2 ? '#ffb23c' : '#ff8a3c', { at: [0, -1.85, 0], finish: 'rubber' }));
      mesh.position.set((strip - (COLUMN_COUNT * 2 - 1) / 2) * (COLUMN_WIDTH / 2), 3.9, SCANNER_Z + 0.55);
      this.strips.push(mesh);
    }
  }

  override update(moment: Moment): void {
    super.update(moment);
    const { courseTime, state, time, effects } = moment;
    const matrix = new THREE.Matrix4();
    for (const mesh of [...this.lows, ...this.highs, this.rolling]) mesh.count = 0;
    for (const solid of LUGGAGE_LEVEL.solids) {
      if (solid.look !== 'crate') continue;
      const pose = solid.getPose(courseTime, state);
      if (!pose) continue;
      const wall = getWall(Math.floor(solid.variant / 2 / COLUMN_COUNT), courseTime)!;
      const kind = (wall.number * 2 + Math.floor(solid.variant / 2)) % KIND_COUNT;
      const isRolling = solid.variant % 2 === 1 && getRollingPiece(wall.number, state)?.column === Math.floor(solid.variant / 2) % COLUMN_COUNT;
      const mesh = isRolling ? this.rolling : (solid.variant % 2 ? this.highs : this.lows)[kind]!;
      // Heavy pieces rumble along.
      const rumble = Math.abs(Math.sin(time * 9 + solid.variant)) * 0.03;
      mesh.setMatrixAt(mesh.count++, matrix.makeTranslation(pose.position.x, pose.position.y + rumble, pose.position.z));
      if (Math.random() < 0.03 && wall.z < FIELD_HALF.z) effects.addDust({ x: pose.position.x, y: 0, z: pose.position.z + CRATE_HALF_DEPTH }, 1, 0.8);
    }
    for (const mesh of [...this.lows, ...this.highs, this.rolling]) mesh.instanceMatrix.needsUpdate = true;

    const gear = getGear(courseTime);
    const isFlashing = gear > 0 && courseTime - GEARS[gear]!.at < FLASH_SECONDS && (time * 6) % 1 < 0.5;
    this.lamps.forEach((lamp, index) => (lamp.material = courseTime > 0 && index <= gear && !isFlashing ? this.lampOn : this.lampOff));
    const way = getWallWay(courseTime) * DRIFT_SHARE;
    this.belt.offset.x = -(way / ARROW_LENGTH) % 1;
    for (const roller of this.rollers) roller.rotation.x = (way / 0.42) % (Math.PI * 2);

    // Pushed aside by whatever comes through right now
    const passing = Array.from({ length: WALL_SLOTS }, (_, slot) => getWall(slot, courseTime)?.z ?? -100).find((wallZ) => wallZ > SCANNER_Z - 1.4 && wallZ < SCANNER_Z + 2.6);
    this.strips.forEach((strip, index) => {
      const swing = passing === undefined ? Math.sin(time * 1.6 + index) * 0.06 : -1.15 * Math.sin(((passing - SCANNER_Z + 1.4) / 4) * Math.PI) * Math.min(1.2, getWallSpeed(courseTime) / 4);
      strip.rotation.x += (swing - strip.rotation.x) * 0.25;
    });
  }
}

/** Yellow with arrows to both sides and big wheels, so that everybody sees that it drives. */
function createRollingTrunk(halfWidth: number, halfHeight: number, halfDepth: number): THREE.BufferGeometry {
  const createArrow = (side: number, y: number, depth: number): THREE.BufferGeometry => {
    const arrow = new THREE.Shape([[0.12, 0.1], [0.42, 0.1], [0.42, 0.3], [0.8, 0], [0.42, -0.3], [0.42, -0.1], [0.12, -0.1]].map(([x, height]) => new THREE.Vector2(x! * side, height)));
    return paint(place(new THREE.ShapeGeometry(arrow), { at: [0, y, depth] }), PALETTE.ink);
  };
  return join([
    block(halfWidth * 2, halfHeight * 2 - 0.3, halfDepth * 2, 0.18, '#ffc93a', { at: [0, 0.15, 0] }), block(halfWidth * 2 + 0.05, 0.3, halfDepth * 2 + 0.05, 0.06, PALETTE.ink, { at: [0, -halfHeight + 0.42, 0] }),
    block(halfWidth * 1.7, 0.95, 0.05, 0.02, PALETTE.cream, { at: [0, halfHeight * 0.3, halfDepth + 0.01] }), ...[-1, 1].map((side) => createArrow(side, halfHeight * 0.3, halfDepth + 0.05)),
    ...[-1, 1].flatMap((side) => [
      block(0.16, halfHeight * 2 - 0.4, halfDepth * 2 + 0.06, 0.05, PALETTE.coral, { at: [side * halfWidth * 0.84, 0.15, 0] }),
      ...[-1, 1].map((face) => tube(0.24, 0.24, 0.2, PALETTE.rubber, { at: [side * halfWidth * 0.6, -halfHeight + 0.24, face * halfDepth * 0.7], turn: [Math.PI / 2, 0, 0] }, 14)),
    ]),
    pill(0.07, 0.5, PALETTE.steel, { at: [0, halfHeight + 0.05, 0], turn: [0, 0, Math.PI / 2] }), ball(0.16, PALETTE.coral, { at: [0, halfHeight * 0.82, halfDepth + 0.05] }, 12),
  ]);
}

/** A wardrobe trunk that nobody jumps over. */
function createTrunk(halfWidth: number, halfHeight: number, halfDepth: number, kind: number): THREE.BufferGeometry {
  const color = ['#3b62e8', '#e8365d', '#7a4fd8'][kind]!;
  return join([
    block(halfWidth * 2, halfHeight * 2, halfDepth * 2, 0.18, color),
    ...[-0.62, 0.62].map((share) => block(halfWidth * 2 + 0.05, 0.24, halfDepth * 2 + 0.05, 0.05, PALETTE.wood, { at: [0, halfHeight * share, 0] })),
    ...[-1, 1].map((side) => block(0.2, halfHeight * 2 + 0.05, halfDepth * 2 + 0.06, 0.05, PALETTE.sun, { at: [side * halfWidth * 0.55, 0, 0] })),
    ring(0.24, 0.06, PALETTE.ink, { at: [0, 0.1, halfDepth + 0.05] }), ball(0.36, PALETTE.cream, { at: [0, -halfHeight * 0.3, halfDepth], scale: [1.3, 1, 0.14] }),
    paint(place(new THREE.CircleGeometry(0.3, 20), { at: [halfWidth * 0.1, halfHeight * 0.8, halfDepth + 0.03] }), PALETTE.mint),
    pill(0.07, 0.4, PALETTE.steel, { at: [0, halfHeight + 0.05, 0], turn: [0, 0, Math.PI / 2] }),
    // Corners of brass, locks, rivets on the straps and stickers from all over the world
    ...buildSimple(() => [
      ...[-1, 1].flatMap((x) => [-1, 1].flatMap((y) => [-1, 1].map((z) => ball(0.19, '#f0b63a', { at: [x * (halfWidth - 0.07), y * (halfHeight - 0.07), z * (halfDepth - 0.07)], finish: 'metal' }, 9)))),
      ...[-1, 1].flatMap((side) => [
        block(0.24, 0.3, 0.09, 0.03, '#f0b63a', { at: [side * halfWidth * 0.55, halfHeight * 0.32, halfDepth + 0.05], finish: 'metal' }, 1), ball(0.045, PALETTE.ink, { at: [side * halfWidth * 0.55, halfHeight * 0.3, halfDepth + 0.1] }, 6),
        ...[-0.62, 0.62].flatMap((share) => createBolts([side * halfWidth * 0.2, halfHeight * share, halfDepth + 0.04], [side * halfWidth * 0.92, halfHeight * share, halfDepth + 0.04], 4, 0, '#f0b63a', 0.045)),
      ]),
      block(0.52, 0.34, 0.03, 0.01, PALETTE.sun, { at: [-halfWidth * 0.12, halfHeight * 0.42, halfDepth + 0.01], turn: [0, 0, 0.3] }, 1), block(0.4, 0.06, 0.035, 0.01, PALETTE.coral, { at: [-halfWidth * 0.12, halfHeight * 0.42, halfDepth + 0.02], turn: [0, 0, 0.3] }, 1),
      ball(0.24, PALETTE.coral, { at: [halfWidth * 0.12, -halfHeight * 0.78, halfDepth + 0.01], scale: [1, 1, 0.1] }, 12), ball(0.13, PALETTE.cream, { at: [halfWidth * 0.12, -halfHeight * 0.78, halfDepth + 0.02], scale: [1, 1, 0.2] }, 5),
    ]),
  ]);
}
