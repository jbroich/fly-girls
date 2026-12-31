import * as THREE from 'three';
import { createLacquer } from '../materials.ts';
import { MARKINGS, MARKING_COLUMNS, createMarkingSheet } from '../textures.ts';
import type { Marking } from '../textures.ts';

/*
 * What is painted onto the floors: arrows, runway keys, hatches, patches and the marks of tyres and boots.
 * Everything of a level lies in one mesh.
 */

export interface MarkingPlan {
  /** The middle of it on the floor */
  at: readonly [number, number, number];
  /** Along x and along z, before it turns */
  size: readonly [number, number];
  color: string;
  strength?: number;
  /** Around the y axis. Without a turn it points to -z, where courses lead to. */
  turn?: number;
  /** How far the floor rises toward where the marking points to, as an angle. */
  slope?: number;
  /** Instead of turn and slope, for anything that is not a floor: turns a floor with the marking on it to where it belongs. */
  rotation?: THREE.Quaternion;
  lift?: number;
  /** So many times next to each other within its size */
  repeat?: number;
}

/** So high above the floor that nothing flickers, together with the offset of the material. */
const LIFT = 0.014;
let material: THREE.Material | null = null;

export function getMarkingMaterial(): THREE.Material {
  material ??= createLacquer({
    map: createMarkingSheet(), vertexColors: true, transparent: true, depthWrite: false, roughness: 0.6, clearcoat: 0.5, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
  });
  return material;
}

/** Collects markings and turns them into one geometry. */
export class Markings {
  private readonly positions: number[] = [];
  private readonly normals: number[] = [];
  private readonly places: number[] = [];
  private readonly colors: number[] = [];

  add(marking: Marking, { at, size: [width, depth], color, strength = 1, turn = 0, slope = 0, rotation = new THREE.Quaternion().setFromEuler(new THREE.Euler(slope, turn, 0, 'YXZ')), lift = LIFT, repeat = 1 }: MarkingPlan): this {
    const index = MARKINGS.indexOf(marking);
    const [left, top] = [(index % MARKING_COLUMNS) / MARKING_COLUMNS, Math.floor(index / MARKING_COLUMNS) / MARKING_COLUMNS];
    const cell = 1 / MARKING_COLUMNS;
    const normal = new THREE.Vector3(0, 1, 0).applyQuaternion(rotation);
    const { r, g, b } = new THREE.Color(color);
    for (let copy = 0; copy < repeat; copy++) {
      for (const [across, along] of [[0, 1], [1, 1], [1, 0], [0, 1], [1, 0], [0, 0]] as const) {
        const corner = new THREE.Vector3(((copy + across) / repeat - 0.5) * width, 0, (along - 0.5) * depth).applyQuaternion(rotation).addScaledVector(normal, lift);
        this.positions.push(at[0] + corner.x, at[1] + corner.y, at[2] + corner.z);
        this.normals.push(normal.x, normal.y, normal.z);
        this.places.push(left + across * cell, 1 - (top + along * cell));
        this.colors.push(r, g, b, strength);
      }
    }
    return this;
  }

  /** Takes over all markings of others, moved by `by`. */
  addAll(others: Markings, by: readonly [number, number, number]): this {
    this.positions.push(...others.positions.map((position, index) => position + by[index % 3]!));
    this.normals.push(...others.normals);
    this.places.push(...others.places);
    this.colors.push(...others.colors);
    return this;
  }

  build(): THREE.BufferGeometry {
    const geometry = new THREE.BufferGeometry();
    geometry.setAttribute('position', new THREE.Float32BufferAttribute(this.positions, 3));
    geometry.setAttribute('normal', new THREE.Float32BufferAttribute(this.normals, 3));
    geometry.setAttribute('uv', new THREE.Float32BufferAttribute(this.places, 2));
    geometry.setAttribute('color', new THREE.Float32BufferAttribute(this.colors, 4));
    return geometry;
  }
}
