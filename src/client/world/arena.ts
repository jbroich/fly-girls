import * as THREE from 'three';
import type { Level } from '../../shared/level.ts';
import type { Vec3 } from '../../shared/math.ts';
import { PALETTE } from '../palette.ts';
import { ball, createIsland, join, paint, pill, place } from '../shapes.ts';
import type { CloudPlan, Raft } from '../sky.ts';
import { Place, createSequence } from './place.ts';
import type { Moment } from './place.ts';
import { createAirship, createBalloon, createBiplane, createGiantPilot } from './toys.ts';

/*
 * What surrounds a place where everybody plays in one spot: full stands, garlands, inflated pilots as tall
 * as a house, little islands, balloons and planes. Wherever the camera looks, something is going on.
 */

/** Below this, the mist would be under the surface of the clouds. */
const LOWEST_FOOT = -7.5;
const TREE_COLORS = ['#3ea865', '#ffa24d', '#58b96b'];
const FLAG_COLORS = [PALETTE.coral, PALETTE.sun, PALETTE.mint, PALETTE.cobalt, PALETTE.cream];
const STAND_COUNT = 8;
const STAND_GAP = 0.7;
const STAND = { rows: 3, seats: 7, size: 1.35 };
const POLE_HEIGHT = 9.5;
/** Jacket, scarf and hair of the inflated pilots, and where they stand between the stands. */
const GIANTS = [
  { colors: [PALETTE.coral, PALETTE.cream, '#e8a33a'], gap: 2 }, { colors: [PALETTE.cobalt, PALETTE.sun, '#4a2a1b'], gap: 4 }, { colors: [PALETTE.mint, PALETTE.coral, '#c4502b'], gap: 6 }, { colors: ['#8a4fe0', PALETTE.sun, '#f0d9a6'], gap: 0 },
] as const;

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
}

export abstract class ArenaPlace extends Place {
  readonly clouds: CloudPlan;
  readonly podium: Vec3;
  private readonly balloons: THREE.Object3D[] = [];
  private readonly planes: THREE.Object3D[] = [];
  private readonly giants: THREE.Object3D[] = [];
  private airship!: THREE.Object3D;
  private readonly rafts: readonly Raft[];
  private readonly islands: readonly Vec3[];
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
    this.islands = Array.from({ length: 9 }, (_, index) => {
      const angle = Math.PI + (index - 4) * 0.62;
      const away = plan.islandsAt + (index % 3) * 13;
      return { x: Math.sin(angle) * away, y: -3.5 + ((index * 5) % 7) * 1.4, z: Math.cos(angle) * away };
    });
    this.clouds = {
      isRound: true, rafts: this.rafts,
      feet: [...plan.feet, ...this.islands.map(({ x, y, z }) => ({ x, y: Math.max(y - 7, LOWEST_FOOT), z })), { x: plan.podium.x, y: plan.podium.y - 9, z: plan.podium.z }],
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

  protected createSurroundings(): void {
    const random = createSequence(this.plan.islandsAt);
    const parts: THREE.BufferGeometry[] = [];
    this.islands.forEach(({ x, y, z }, index) => {
      const size = 4 + random() * 2.8;
      parts.push(createIsland(size, size, size * 2.1, index * 1.9 + 1, { at: [x, y, z] }));
      for (let tree = 0; tree < 4; tree++) {
        const angle = random() * Math.PI * 2;
        const [treeX, treeZ] = [x + Math.cos(angle) * size * 0.6, z + Math.sin(angle) * size * 0.6];
        parts.push(pill(0.15, 1, PALETTE.wood, { at: [treeX, y + 0.7, treeZ] }), ball(0.95, TREE_COLORS[(tree + index) % 3]!, { at: [treeX, y + 1.9, treeZ], scale: [1, 1.2, 1], finish: 'leather' }));
      }
    });
    // Far away from where shadows are drawn
    this.addMesh(join([...parts, ...this.createGarlands()])).castShadow = false;
    this.createAudience(this.rafts, STAND);
    for (const { colors: [jacket, scarf, hair], gap } of GIANTS) {
      const angle = this.getStandAngle(gap + 0.5);
      const giant = this.addMesh(createGiantPilot(jacket, scarf, hair));
      giant.position.set(Math.sin(angle) * (this.plan.seatsAt + 7), this.plan.height - 2.5, Math.cos(angle) * (this.plan.seatsAt + 7));
      giant.rotation.y = angle;
      giant.castShadow = false;
      this.giants.push(giant);
    }
    this.airship = this.addMesh(createAirship());
    this.airship.castShadow = false;
    for (let index = 0; index < 5; index++) {
      const angle = Math.PI + (index - 2) * 0.95;
      const balloon = this.addMesh(createBalloon(index));
      balloon.position.set(Math.sin(angle) * (this.plan.islandsAt + 4 + index * 4), 10 + ((index * 3) % 5) * 3, Math.cos(angle) * (this.plan.islandsAt + 4 + index * 4));
      this.balloons.push(balloon);
    }
    for (let index = 0; index < 2; index++) {
      const plane = this.addMesh(createBiplane(index));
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
    const way = time * 0.06;
    const far = this.plan.seatsAt + 26;
    this.airship.position.set(Math.cos(way) * far, 21 + Math.sin(time * 0.4) * 1.2, Math.sin(way) * far);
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
