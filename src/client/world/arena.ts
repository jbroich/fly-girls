import type * as THREE from 'three';
import type { Level } from '../../shared/level.ts';
import type { Vec3 } from '../../shared/math.ts';
import { PALETTE } from '../palette.ts';
import { ball, createIsland, join, pill } from '../shapes.ts';
import type { CloudPlan, Raft } from '../sky.ts';
import { Place, createSequence } from './place.ts';
import type { Moment } from './place.ts';
import { createBalloon, createBiplane } from './toys.ts';

/* What surrounds a place where everybody plays in one spot: audience, little islands, balloons and planes. */

/** Below this, the mist would be under the surface of the clouds. */
const LOWEST_FOOT = -7.5;
const TREE_COLORS = ['#3ea865', '#ffa24d', '#58b96b'];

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
  private readonly rafts: readonly Raft[];
  private readonly islands: readonly Vec3[];
  private readonly plan: ArenaPlan;

  constructor(level: Level, plan: ArenaPlan) {
    super(level);
    this.plan = plan;
    this.podium = plan.podium;
    this.rafts = Array.from({ length: 6 }, (_, index) => {
      // None of them between the arena and the podium
      const angle = Math.PI + (index - 2.5) * 0.92;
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
    this.addMesh(join(parts));
    this.createAudience(this.rafts);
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
    const { time } = moment;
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
