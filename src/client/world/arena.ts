import * as THREE from 'three';
import type { Level } from '../../shared/level.ts';
import type { Vec3 } from '../../shared/math.ts';
import { painted } from '../materials.ts';
import { PALETTE } from '../palette.ts';
import { ball, block, buildOnce, buildSimple, join, paint, pill, place, ring } from '../shapes.ts';
import type { CloudPlan, Raft } from '../sky.ts';
import { getIsletDepth } from './islands.ts';
import type { Islet } from './islands.ts';
import { Place } from './place.ts';
import type { Moment } from './place.ts';
import { createBalloonBunch, createLoudspeaker, createSpotlight, put } from './props.ts';
import { createAirship, createBalloon, createBiplane, createGiantPilot } from './toys.ts';

/*
 * What surrounds a place where everybody plays in one spot: full stands, garlands, inflated pilots as tall
 * as a house, little islands, balloons and planes. Wherever the camera looks, something is going on.
 */

/** Below this, the mist would be under the surface of the clouds. */
const LOWEST_FOOT = -7.5;
const FLAG_COLORS = [PALETTE.coral, PALETTE.sun, PALETTE.mint, PALETTE.cobalt, PALETTE.cream];
const STAND_COUNT = 8;
const STAND_GAP = 0.7;
const STAND = { rows: 3, seats: 7, size: 1.35 };
const POLE_HEIGHT = 9.5;
/** Jacket, scarf and hair of the inflated pilots, and where they stand between the stands. */
const GIANTS = [
  { colors: [PALETTE.coral, PALETTE.cream, '#e8a33a'], gap: 2 }, { colors: [PALETTE.cobalt, PALETTE.sun, '#4a2a1b'], gap: 4 }, { colors: [PALETTE.mint, PALETTE.coral, '#c4502b'], gap: 6 }, { colors: ['#8a4fe0', PALETTE.sun, '#f0d9a6'], gap: 0 },
] as const;

/** The small islands stand in three circles around the arena. */
const ISLET_COUNT = 9;
const ISLET_GAP = 0.62;
const CIRCLE_GAP = 13;
/** Between which islands the balloons float, counted from the one in the middle. */
const BALLOON_GAPS = [-3.5, -1.5, 0.5, 2.5, 3.5];
/** Beyond the last circle, where it stays in the picture and never meets an island. */
const AIRSHIP = { away: CIRCLE_GAP * 2 + 21, height: 15, size: 1.6 };

/** Balloons with parcels fill the air between the arena and the stands. They stay below the floor, so that nobody takes them for ground. */
const BUNCH = { kinds: 2, count: 12, gap: 5, height: -5.4 };

export interface ArenaPlan {
  /** Distance of the audience and of the islands around. */
  seatsAt: number;
  islandsAt: number;
  /** Height of the seats */
  height: number;
  /** Where the winners stand, in front of the arena. */
  podium: Vec3;
  /** More places where something rises from the clouds. */
  feet: readonly Vec3[];
  /** So many meters deeper than usual lies the sea of clouds. */
  drop?: number;
}

export abstract class ArenaPlace extends Place {
  readonly clouds: CloudPlan;
  readonly podium: Vec3;
  private readonly balloons: THREE.Object3D[] = [];
  private readonly planes: THREE.Object3D[] = [];
  private readonly giants: THREE.Object3D[] = [];
  private airship!: THREE.Object3D;
  private readonly bunches: THREE.InstancedMesh[] = [];
  private readonly rafts: readonly Raft[];
  private readonly islands: readonly Islet[];
  private readonly plan: ArenaPlan;

  constructor(level: Level, plan: ArenaPlan) {
    super(level);
    this.plan = plan;
    this.podium = plan.podium;
    this.rafts = Array.from({ length: STAND_COUNT }, (_, index) => {
      // None of them between the arena and the podium
      const angle = this.getStandAngle(index);
      return { x: Math.sin(angle) * plan.seatsAt, y: plan.height, z: Math.cos(angle) * plan.seatsAt, turn: angle + Math.PI / 2 };
    });
    this.islands = Array.from({ length: ISLET_COUNT }, (_, index) => {
      const angle = Math.PI + (index - (ISLET_COUNT - 1) / 2) * ISLET_GAP;
      const away = plan.islandsAt + (index % 3) * CIRCLE_GAP;
      // High enough to be seen above the stands
      return { x: Math.sin(angle) * away, y: 3.5 + ((index * 5) % 7) * 1.6, z: Math.cos(angle) * away, size: 5.6 + ((index * 4) % 5) * 0.5, turn: angle + Math.PI };
    });
    this.clouds = {
      isRound: true, rafts: this.rafts, drop: plan.drop ?? 0,
      feet: [...plan.feet, ...this.islands.map(({ x, y, z, size }) => ({ x, y: Math.max(y - getIsletDepth(size), LOWEST_FOOT), z })), { x: plan.podium.x, y: plan.podium.y - 9, z: plan.podium.z }],
    };
  }

  private getStandAngle(index: number): number {
    return Math.PI + (index - (STAND_COUNT - 1) / 2) * STAND_GAP;
  }

  /** Poles between the stands, with garlands from one to the next. */
  private createGarlands(): THREE.BufferGeometry[] {
    const { seatsAt, height } = this.plan;
    const tops = Array.from({ length: STAND_COUNT + 1 }, (_, index) => {
      const angle = this.getStandAngle(index - 0.5);
      return new THREE.Vector3(Math.sin(angle) * (seatsAt - 0.4), height + POLE_HEIGHT, Math.cos(angle) * (seatsAt - 0.4));
    });
    const parts = tops.flatMap(({ x, y, z }, index) => [
      pill(0.17, POLE_HEIGHT + 3, index % 2 ? PALETTE.cream : PALETTE.coral, { at: [x, y - POLE_HEIGHT / 2 - 1.5, z] }), ball(0.5, PALETTE.sun, { at: [x, y + 0.3, z] }),
    ]);
    // Rings, loudspeakers and lamps on the poles, all of them for the middle
    parts.push(...buildSimple(() => tops.flatMap(({ x, y, z }, index) => {
      const inwards = Math.atan2(-x, -z);
      const [inX, inZ] = [Math.sin(inwards), Math.cos(inwards)];
      return [
        ...[0.2, 0.42, 0.64, 0.86].map((share) => ring(0.2, 0.07, PALETTE.sun, { at: [x, y - POLE_HEIGHT * share, z], turn: [Math.PI / 2, 0, 0] })),
        ...put(createLoudspeaker(index % 2 ? '#7a45d8' : PALETTE.petrol), [x + inX * 0.65, y - 8.4, z + inZ * 0.65], inwards, 1.15),
        place(block(2.6, 0.16, 0.16, 0.05, PALETTE.ink, {}, 1), { at: [x + inX * 0.25, y - 0.75, z + inZ * 0.25], turn: [0, inwards, 0] }),
        ...[-1, 1].flatMap((side) => put(createSpotlight(side > 0 ? PALETTE.coral : PALETTE.mint), [x + inX * 0.55 + inZ * side, y - 1.35, z + inZ * 0.55 - inX * side], inwards, 1.15)),
      ];
    })));
    tops.slice(1).forEach((to, index) => {
      const from = tops[index]!;
      const count = 9;
      const turn = Math.atan2(to.x - from.x, to.z - from.z) + Math.PI / 2;
      for (let flag = 0; flag < count; flag++) {
        const share = (flag + 0.5) / count;
        const { x, y, z } = from.clone().lerp(to, share);
        const sag = Math.sin(share * Math.PI) * 2.4;
        parts.push(paint(place(new THREE.ConeGeometry(0.62, 1.15, 3), { at: [x, y - sag - 0.5, z], turn: [Math.PI, turn, 0], scale: [1, 1, 0.12] }), FLAG_COLORS[(flag + index) % FLAG_COLORS.length]!, 'cloth'));
      }
    });
    return parts;
  }

  /** `engines` are the propellers below the arena itself. */
  protected createSurroundings(engines: readonly Islet[] = []): void {
    this.createIslets(this.islands, engines);
    // Far away from where shadows are drawn
    this.addMesh(join(this.createGarlands())).castShadow = false;
    this.createAudience(this.rafts, STAND);
    for (const { colors: [jacket, scarf, hair], gap } of GIANTS) {
      const angle = this.getStandAngle(gap + 0.5);
      const giant = this.addMesh(buildOnce(`giant ${jacket}`, () => createGiantPilot(jacket, scarf, hair)));
      giant.position.set(Math.sin(angle) * (this.plan.seatsAt + 7), this.plan.height - 2.5, Math.cos(angle) * (this.plan.seatsAt + 7));
      giant.rotation.y = angle;
      giant.castShadow = false;
      this.giants.push(giant);
    }
    for (let variant = 0; variant < BUNCH.kinds; variant++) {
      const bunches = this.addInstances(buildOnce(`bunch ${variant}`, () => join(buildSimple(() => createBalloonBunch(variant)))), painted, BUNCH.count / BUNCH.kinds);
      bunches.castShadow = false;
      this.bunches.push(bunches);
    }
    this.airship = this.addMesh(buildOnce('airship', createAirship));
    this.airship.castShadow = false;
    this.airship.scale.setScalar(AIRSHIP.size);
    for (const [index, gap] of BALLOON_GAPS.entries()) {
      const angle = Math.PI + gap * ISLET_GAP;
      const balloon = this.addMesh(buildOnce(`balloon ${index % 4}`, () => createBalloon(index)));
      balloon.position.set(Math.sin(angle) * (this.plan.islandsAt + 4 + index * 4), 10 + ((index * 3) % 5) * 3, Math.cos(angle) * (this.plan.islandsAt + 4 + index * 4));
      this.balloons.push(balloon);
    }
    for (let index = 0; index < 2; index++) {
      const plane = this.addMesh(buildOnce(`biplane ${index}`, () => createBiplane(index)));
      const propeller = this.addMesh(pill(0.09, 1.7, PALETTE.wood), undefined, plane);
      propeller.position.set(0, 0, -1.95);
      this.addSpinner(propeller, 'z', 25);
      this.planes.push(plane);
    }
  }

  override update(moment: Moment): void {
    super.update(moment);
    const { time, beat } = moment;
    this.giants.forEach((giant, index) => {
      // Full of air: they bounce with the beat and lean into the wind.
      const bounce = Math.abs(Math.sin(beat * Math.PI * 0.5 + index));
      giant.scale.set(1.04 - bounce * 0.05, 0.97 + bounce * 0.06, 1.04 - bounce * 0.05);
      giant.rotation.z = Math.sin(time * 1.1 + index * 2) * 0.07;
    });
    const matrix = new THREE.Matrix4();
    const rotation = new THREE.Quaternion();
    for (let bunch = 0; bunch < BUNCH.count; bunch++) {
      const angle = (bunch / BUNCH.count) * Math.PI * 2 + 0.2 + time * 0.012;
      const away = this.plan.seatsAt - BUNCH.gap + Math.sin(bunch * 4.1) * 1.2;
      rotation.setFromEuler(new THREE.Euler(Math.sin(time * 0.9 + bunch) * 0.08, time * 0.2 + bunch, Math.cos(time * 0.8 + bunch * 2) * 0.08));
      matrix.compose(new THREE.Vector3(Math.sin(angle) * away, BUNCH.height + Math.sin(time * 0.6 + bunch * 1.9) * 0.5 - (bunch % 3) * 0.9, Math.cos(angle) * away), rotation, new THREE.Vector3(1, 1, 1));
      this.bunches[bunch % BUNCH.kinds]!.setMatrixAt(Math.floor(bunch / BUNCH.kinds), matrix);
    }
    for (const bunches of this.bunches) bunches.instanceMatrix.needsUpdate = true;
    const way = time * 0.06;
    const far = this.plan.islandsAt + AIRSHIP.away;
    this.airship.position.set(Math.cos(way) * far, AIRSHIP.height + Math.sin(time * 0.4) * 1.2, Math.sin(way) * far);
    this.airship.rotation.y = -way + Math.PI;
    this.balloons.forEach((balloon, index) => {
      balloon.position.y = 10 + ((index * 3) % 5) * 3 + Math.sin(time * 0.6 + index * 1.7) * 0.6;
      balloon.rotation.y = Math.sin(time * 0.2 + index) * 0.4;
    });
    const reach = this.plan.seatsAt + 16;
    this.planes.forEach((plane, index) => {
      const angle = time * 0.2 + index * Math.PI;
      plane.position.set(Math.cos(angle) * reach, 19 + index * 5 + Math.sin(angle * 3) * 2, Math.sin(angle) * reach);
      plane.rotation.set(0, Math.atan2(Math.sin(angle), -Math.cos(angle)), 0.4, 'YXZ');
    });
  }
}
