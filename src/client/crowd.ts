import * as THREE from 'three';
import { MAX_PILOTS } from '../shared/protocol.ts';
import { DYE_COLORS, buildFigure } from './figure.ts';
import type { FigureParts } from './figure.ts';
import { createDyedLacquer } from './materials.ts';
import type { PilotFigure } from './pilot.ts';

/*
 * Draws all pilots at once. A hundred figures of ten parts each would be a thousand draw calls, so every
 * part is drawn for all pilots together. The closest pilots get the full figure, everybody else a coarse one.
 */

/** So many pilots are shown with all details at most. */
export const MOST_DETAILED = 14;
/** How many corners the full figure needs to look round right in front of the camera, and the coarse one from far away. */
const FULL_SHARE = 0.84;
const COARSE_SHARE = 0.4;

/** One part of the figure, drawn for many pilots. */
class PartMesh {
  readonly mesh: THREE.InstancedMesh;
  private readonly looks: THREE.InstancedBufferAttribute;

  constructor(geometry: THREE.BufferGeometry, material: THREE.Material, capacity: number) {
    this.looks = new THREE.InstancedBufferAttribute(new Float32Array(capacity * 4), 4);
    geometry.setAttribute('look', this.looks);
    this.mesh = new THREE.InstancedMesh(geometry, material, capacity);
    this.mesh.castShadow = this.mesh.receiveShadow = true;
    // The crowd only contains pilots who can be seen.
    this.mesh.frustumCulled = false;
    this.mesh.count = 0;
  }

  add(matrix: THREE.Matrix4, { look, isChampion }: PilotFigure): void {
    this.looks.setXYZW(this.mesh.count, look.color, look.hair, look.skin, isChampion ? 1 : 0);
    this.mesh.setMatrixAt(this.mesh.count, matrix);
    this.mesh.count++;
  }

  finish(): void {
    this.mesh.visible = this.mesh.count > 0;
    this.mesh.instanceMatrix.needsUpdate = this.looks.needsUpdate = true;
  }
}

/** All parts in one level of detail. */
class PartSet {
  private readonly parts: Record<Exclude<keyof FigureParts, 'heads'>, PartMesh>;
  private readonly heads: PartMesh[];

  constructor(scene: THREE.Scene, share: number, material: THREE.Material, capacity: number) {
    const { heads, ...others } = buildFigure(share, share < FULL_SHARE);
    const create = (geometry: THREE.BufferGeometry, count = capacity): PartMesh => {
      const part = new PartMesh(geometry, material, count);
      scene.add(part.mesh);
      return part;
    };
    this.heads = heads.map((head) => create(head));
    this.parts = {
      torso: create(others.torso), arm: create(others.arm, capacity * 2), leg: create(others.leg, capacity * 2),
      leftWing: create(others.leftWing), rightWing: create(others.rightWing), parachute: create(others.parachute),
    };
  }

  private getMeshes(): PartMesh[] {
    return [...this.heads, ...Object.values(this.parts)];
  }

  begin(): void {
    for (const { mesh } of this.getMeshes()) mesh.count = 0;
  }

  add(figure: PilotFigure, hasWings: boolean): void {
    const { torso, arm, leg, leftWing, rightWing, parachute } = this.parts;
    torso.add(figure.torso.matrixWorld, figure);
    this.heads[figure.look.hair]!.add(figure.head.matrixWorld, figure);
    for (const joint of figure.arms) arm.add(joint.matrixWorld, figure);
    for (const joint of figure.legs) leg.add(joint.matrixWorld, figure);
    if (hasWings) {
      leftWing.add(figure.wings[0]!.matrixWorld, figure);
      rightWing.add(figure.wings[1]!.matrixWorld, figure);
    }
    if (figure.parachute.visible) parachute.add(figure.parachute.matrixWorld, figure);
  }

  finish(): void {
    for (const part of this.getMeshes()) part.finish();
  }
}

export class Crowd {
  private readonly full: PartSet;
  private readonly coarse: PartSet;

  constructor(scene: THREE.Scene) {
    const material = createDyedLacquer(DYE_COLORS);
    this.full = new PartSet(scene, FULL_SHARE, material, MOST_DETAILED);
    this.coarse = new PartSet(scene, COARSE_SHARE, material, MAX_PILOTS);
  }

  /** Forgets everybody. Afterwards, all who can be seen have to be added again. */
  begin(): void {
    this.full.begin();
    this.coarse.begin();
  }

  add(figure: PilotFigure, isDetailed: boolean): void {
    if (isDetailed) this.full.add(figure, true);
    else this.coarse.add(figure, figure.hasOpenWings() || figure.isChampion);
  }

  finish(): void {
    this.full.finish();
    this.coarse.finish();
  }
}
