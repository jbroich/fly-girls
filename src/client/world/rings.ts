import * as THREE from 'three';
import {
  ISLES, ISLE_COUNT, PAD_REACH, REST_DECK, RINGS, RINGS_LEVEL, RING_SIZE, WELL_RADIUS, WELL_TOP, getIsleAngle, getRingWait, getWellStrength,
} from '../../shared/levels/rings.ts';
import { clamp, hashNumber } from '../../shared/math.ts';
import type { Solid } from '../../shared/solid.ts';
import { createGlow, createLacquer } from '../materials.ts';
import { PALETTE } from '../palette.ts';
import { ball, block, join, pill, place, ring, tube } from '../shapes.ts';
import { EVENING } from '../sky.ts';
import type { Weather } from '../sky.ts';
import { ArenaPlace } from './arena.ts';
import { createRoundFloor } from './gadgets.ts';
import { HULLS, createIsland } from './islands.ts';
import type { Hull } from './islands.ts';
import { CHALK, circleMarkings, scatterAround } from './floor-details.ts';
import { Markings, getMarkingMaterial } from './markings.ts';
import { createHalo, createSequence, createShell, fadeAlongY, getMaterial } from './place.ts';
import type { Moment } from './place.ts';
import { createLyingPropeller, createSpring } from './toys.ts';

/** The last golden hour, in which rings shine. */
const GOLDEN_HOUR: Weather = {
  ...EVENING, high: '#4a4fc4', middle: '#c98ad8', low: '#ffd9a0', glow: '#ff9a52', sunDirection: [0.58, 0.46, -0.6], sunColor: '#ffcf92', sunStrength: 3.4, ambience: 1.15, cloudLight: '#ffe2cc', cloudShade: '#8674d4', stars: 0.1,
};
const FLOORS = [
  { rim: [PALETTE.petrol, PALETTE.cream], band: ['#2f9fd4', '#46b2e2'], middle: [PALETTE.petrol, '#1b7f95'] }, { rim: [PALETTE.coral, PALETTE.cream], band: ['#ffc94f', '#ffb52e'], middle: [PALETTE.coral, '#ff8a6d'] },
  { rim: [PALETTE.cobalt, PALETTE.cream], band: ['#7be8b8', '#5ad9a4'], middle: [PALETTE.cobalt, '#5b7fff'] }, { rim: ['#8a4fe0', PALETTE.cream], band: ['#ffa77d', '#ff9364'], middle: ['#8a4fe0', '#a878ee'] },
] as const;
const STREAK_COUNT = 26;
/** A ring that comes back grows during the last moment. */
const GROW_SECONDS = 0.45;
const BURST_SECONDS = 0.3;

export class RingsPlace extends ArenaPlace {
  readonly weather = GOLDEN_HOUR;
  private readonly rings: THREE.InstancedMesh;
  private readonly stars: THREE.InstancedMesh;
  private readonly halos: THREE.InstancedMesh;
  private readonly springs: THREE.Object3D[] = [];
  private readonly propeller: THREE.Mesh;
  private readonly column: THREE.Mesh;
  private readonly streaks: THREE.InstancedMesh;
  private readonly wasThere = RINGS.map(() => true);

  constructor() {
    super(RINGS_LEVEL, { seatsAt: 26, islandsAt: 50, height: 1.2, podium: { x: 0, y: 0, z: 46 }, feet: ISLES.map(({ x, top, z }) => ({ x, y: top - 10, z })) });
    this.createSolids();
    this.createIsles();
    this.createRestDeck();
    this.rings = this.addInstances(createGoldenRing(), createLacquer({ emissive: '#ff9d00', emissiveIntensity: 0.45 }, true), RINGS.length);
    this.stars = this.addInstances(createStarRing(), createLacquer({ emissive: '#ff4d7d', emissiveIntensity: 0.4 }, true), RINGS.length);
    this.halos = this.addInstances(fadeAlongY(new THREE.TorusGeometry(RING_SIZE * 0.98, 0.42, 8, 36), () => 1), createHalo('#ffb52e', 0.1), RINGS.length);
    this.halos.castShadow = this.halos.receiveShadow = false;
    this.propeller = this.addMesh(createLyingPropeller(WELL_RADIUS * 0.95));
    this.propeller.position.set(0, 0.1, 0);
    this.propeller.scale.y = 0.18;
    this.column = new THREE.Mesh(fadeAlongY(new THREE.CylinderGeometry(WELL_RADIUS * 1.1, WELL_RADIUS * 0.85, WELL_TOP + 1.4, 30, 1, true).translate(0, WELL_TOP / 2 + 0.7, 0), (share) => (1 - share) ** 0.8), createHalo('#bfe6ff', 0.13));
    this.group.add(this.column);
    this.streaks = this.addInstances(new THREE.CapsuleGeometry(0.035, 1.2, 2, 5), createGlow('#ffffff', 1.1, { transparent: true, opacity: 0.6, depthWrite: false }), STREAK_COUNT);
    this.streaks.castShadow = this.streaks.receiveShadow = false;
    this.createStage(this.podium, { wall: '#3f6fe0', rays: '#6390f2', frame: PALETTE.sun, hull: 'coral' });
    this.createSurroundings(ISLES.map(({ x, z, top, radius }) => ({ x, y: top - 8.7, z, size: radius * 0.75, turn: 0 })));
  }

  protected override createSpecial(solid: Solid): THREE.BufferGeometry | null {
    if (solid.look === 'spring' && solid.shape.kind === 'cylinder') return createSpring(solid.shape.radius, solid.shape.halfHeight);
    return super.createSpecial(solid);
  }

  protected override createMover(solid: Solid): THREE.Object3D {
    const object = super.createMover(solid);
    if (solid.look === 'spring') this.springs.push(object);
    return object;
  }

  private createIsles(): void {
    const hulls = Object.keys(HULLS) as Hull[];
    const parts = ISLES.flatMap(({ x, z, top, radius }, isle) => [
      createRoundFloor(radius, 0.9, FLOORS[isle === 0 ? 0 : 1 + (isle % 3)]!).translate(x, top, z),
      createIsland({ width: radius * 0.92, depth: radius * 0.92, height: 7, hull: hulls[isle % hulls.length]!, at: [x, top - 0.6, z], hasLawn: false }),
    ]);
    // A grate over the big fan in the middle
    parts.push(ring(WELL_RADIUS + 0.15, 0.2, PALETTE.coral, { turn: [Math.PI / 2, 0, 0], scale: [1, 1, 0.45] }), tube(WELL_RADIUS, WELL_RADIUS, 0.02, PALETTE.ink, { at: [0, 0.01, 0] }, 32));
    for (let isle = 0; isle < ISLE_COUNT; isle++) {
      const angle = getIsleAngle(isle);
      const [x, z] = [Math.cos(angle) * PAD_REACH, -Math.sin(angle) * PAD_REACH];
      parts.push(ring(1.3, 0.12, PALETTE.cream, { at: [x, ISLES[isle + 1]!.top + 0.02, z], turn: [Math.PI / 2, 0, 0], scale: [1, 1, 0.5] }));
    }
    this.addMesh(join(parts));
    const markings = new Markings();
    ISLES.forEach(({ x, z, top, radius }, isle) => {
      const own = new Markings();
      circleMarkings(own, 'dash', { count: Math.round(radius * 4.5), radius: radius * 0.8, size: [0.09, 0.55], color: CHALK, strength: 0.7 });
      circleMarkings(own, isle % 2 ? 'star' : 'wings', { count: 6, radius: radius * 0.42, size: [1.05, 1.05], color: CHALK, strength: 0.42, isOutwards: true });
      scatterAround(own, 5, createSequence(isle + 3), '#5a2a3a', radius * 0.5, radius * 0.76);
      markings.addAll(own, [x, top, z]);
    });
    this.addMesh(markings.build(), getMarkingMaterial()).castShadow = false;
    this.createMarks();
  }

  /** On the floor: arrows to where a jump leads through a ring, and a circle below the ring above every isle. */
  private createMarks(): void {
    const marks = RINGS.flatMap(({ kind, x, z, from, to }) => {
      if (kind === 'hop') return [place(ring(1.05, 0.09, PALETTE.sun, { turn: [Math.PI / 2, 0, 0], scale: [1, 1, 0.35] }), { at: [x, ISLES[from]!.top + 0.015, z] })];
      if (kind !== 'gap' && kind !== 'side') return [];
      return [from, to].flatMap((isle) => {
        const here = ISLES[isle]!;
        const [wayX, wayZ] = [x - here.x, z - here.z];
        const length = Math.hypot(wayX, wayZ);
        return [1.75, 1.15].map((inside) => place(createChevron(), {
          at: [here.x + (wayX / length) * (here.radius - inside), here.top + 0.03, here.z + (wayZ / length) * (here.radius - inside)], turn: [0, Math.atan2(-wayX, -wayZ), 0],
        }));
      });
    });
    this.addMesh(join(marks)).castShadow = false;
  }

  /** A deck above the stands for those who are through. */
  private createRestDeck(): void {
    const { x, y, z, width, depth } = REST_DECK;
    this.addMesh(createShell({ shape: { kind: 'box', half: { x: width / 2, y: 0.4, z: depth / 2 } } }, 4), getMaterial('finish')).position.set(x, y - 0.4, z);
    this.addMesh(join([
      createIsland({ width: width * 0.46, depth: depth * 0.46, height: 6, hull: 'violet', at: [x, y - 0.6, z], hasLawn: false }), block(width + 0.4, 0.3, 0.4, 0.12, PALETTE.coral, { at: [x, y - 0.15, z + depth / 2] }),
      ...[-1, 1].map((side) => pill(0.2, 6.2, PALETTE.cream, { at: [x + side * (width / 2 - 0.4), y + 2.6, z - depth / 2 + 0.4] })),
    ]));
    this.addBanner('GESCHAFFT', width - 3, { x, y: y + 5.4, z: z - depth / 2 + 0.4 }, PALETTE.coral);
  }

  override releaseSpring({ x, z }: { x: number; z: number }): void {
    const nearest = this.springs.reduce((best, spring) => (Math.hypot(spring.position.x - x, spring.position.z - z) < Math.hypot(best.position.x - x, best.position.z - z) ? spring : best));
    nearest.children[0]!.scale.y = 4;
  }

  override update(moment: Moment): void {
    super.update(moment);
    const { courseTime, seconds, time, beat } = moment;
    for (const { children: [spring] } of this.springs) spring!.scale.y += (1 + Math.max(0, 0.25 - (beat % 1)) - spring!.scale.y) * Math.min(1, seconds * 9);
    const strength = courseTime > -100 ? getWellStrength(courseTime) : 1;
    this.propeller.rotation.y += seconds * (2 + 22 * strength);
    this.column.visible = strength > 0.02;
    this.column.scale.set(1, Math.max(0.01, strength), 1);
    const matrix = new THREE.Matrix4();
    for (let streak = 0; streak < STREAK_COUNT; streak++) {
      const way = (time * (0.8 + (streak % 3) * 0.2) + streak * 0.37) % 1;
      const angle = streak * 2.4 + time * 0.7;
      const away = WELL_RADIUS * (0.2 + 0.65 * hashNumber(streak * 7));
      const size = strength * Math.sin(way * Math.PI);
      this.streaks.setMatrixAt(streak, matrix.makeScale(size, size, size).setPosition(Math.cos(angle) * away, 0.4 + way * (WELL_TOP + 1), Math.sin(angle) * away));
    }
    this.streaks.instanceMatrix.needsUpdate = true;
    this.updateRings(moment);
  }

  private updateRings({ courseTime, state, time, beat, effects, eye, focus }: Moment): void {
    const view = new THREE.Line3(eye, new THREE.Vector3(focus.x, focus.y + 1, focus.z));
    const closest = new THREE.Vector3();
    const matrix = new THREE.Matrix4();
    const rotation = new THREE.Quaternion();
    const isPlaying = courseTime > -100;
    RINGS.forEach(({ x, y, z, worth, way }, index) => {
      const wait = isPlaying ? getRingWait(index, courseTime, state) : 0;
      const age = isPlaying ? courseTime - state.touches[index]! : Infinity;
      if (wait > 0 && this.wasThere[index]) {
        effects.addSparks({ x, y, z }, worth * 16);
        effects.addConfetti({ x, y: y - 1.2, z }, worth * 7);
      }
      this.wasThere[index] = wait === 0;
      // Bursts open once it is taken, and grows again before it is back.
      const isBursting = age >= 0 && age < BURST_SECONDS;
      // Between the camera and the pilot it would only be in the way.
      const middle = closest.set(x, y, z);
      const share = view.closestPointToPointParameter(middle, true);
      const seen = share > 0.85 ? 1 : THREE.MathUtils.smoothstep(view.at(share, new THREE.Vector3()).distanceTo(middle), 1.7, 2.8);
      const size = seen * (isBursting ? 1 + age * 2 : clamp(1 - wait / GROW_SECONDS, 0, 1));
      const pulse = 1 + Math.max(0, 0.12 - (beat % 1) * 0.4);
      const thickness = isBursting ? 1 - age / BURST_SECONDS : 1;
      // Across the way of whoever comes, with a little swing.
      if (way === null) rotation.setFromEuler(new THREE.Euler(Math.PI / 2 + Math.sin(time * 1.3 + index) * 0.12, 0, time * 0.8));
      else rotation.setFromEuler(new THREE.Euler(0, way + Math.sin(time * 1.3 + index) * 0.14, 0));
      const position = new THREE.Vector3(x, y + Math.sin(time * 1.6 + index * 1.3) * 0.12, z);
      const scale = new THREE.Vector3(size * pulse, size * pulse, size * pulse * thickness);
      const nothing = new THREE.Vector3(0, 0, 0);
      this.rings.setMatrixAt(index, matrix.compose(position, rotation, worth === 1 ? scale : nothing));
      this.stars.setMatrixAt(index, matrix.compose(position, rotation, worth > 1 ? scale : nothing));
      this.halos.setMatrixAt(index, matrix.compose(position, rotation, scale));
    });
    for (const mesh of [this.rings, this.stars, this.halos]) mesh.instanceMatrix.needsUpdate = true;
  }
}

/** Points to negative z. */
function createChevron(): THREE.BufferGeometry {
  return join([-1, 1].map((side) => block(0.72, 0.05, 0.2, 0.02, PALETTE.cream, { at: [side * 0.24, 0, 0], turn: [0, side * -0.75, 0] })));
}

function createGoldenRing(): THREE.BufferGeometry {
  return join([
    ring(RING_SIZE * 0.98, 0.17, '#ffb800', { finish: 'metal' }), ring(RING_SIZE * 0.98, 0.1, '#ffe08a', { scale: [0.94, 0.94, 1.6] }),
    ...Array.from({ length: 6 }, (_, stud) => ball(0.15, PALETTE.cream, { at: [Math.cos((stud / 6) * Math.PI * 2) * RING_SIZE * 1.05, Math.sin((stud / 6) * Math.PI * 2) * RING_SIZE * 1.05, 0] }, 10)),
  ]);
}

/** Worth two: a ring in coral with golden wings. */
function createStarRing(): THREE.BufferGeometry {
  return join([
    ring(RING_SIZE, 0.2, '#ff4d7d'), ring(RING_SIZE, 0.12, '#ffd766', { scale: [0.93, 0.93, 1.7] }), ball(0.32, '#ffc22e', { at: [0, RING_SIZE + 0.18, 0] }, 16),
    ...[-1, 1].flatMap((side) => [0, 1, 2].map((feather) => pill(0.1, 0.9 - feather * 0.2, PALETTE.cream, { at: [side * (RING_SIZE + 0.55 - feather * 0.06), 0.35 - feather * 0.27, 0], turn: [0, 0, side * (Math.PI / 2 + 0.3 - feather * 0.16)], scale: [1, 1, 0.6] }))),
  ]);
}
