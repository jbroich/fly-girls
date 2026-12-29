import * as THREE from 'three';
import { mergeGeometries } from 'three/addons/utils/BufferGeometryUtils.js';

/** Colors the whole geometry, so that many parts can share one material and one draw call. */
export function paint(geometry: THREE.BufferGeometry, color: string): THREE.BufferGeometry {
  const painted = geometry.index ? geometry.toNonIndexed() : geometry;
  painted.deleteAttribute('uv');
  const { r, g, b } = new THREE.Color(color);
  const count = painted.getAttribute('position').count;
  const colors = new Float32Array(count * 3);
  for (let vertex = 0; vertex < count; vertex++) colors.set([r, g, b], vertex * 3);
  painted.setAttribute('color', new THREE.BufferAttribute(colors, 3));
  return painted;
}

export interface Placement {
  at?: [number, number, number];
  turn?: [number, number, number];
  scale?: [number, number, number];
}

export function place(geometry: THREE.BufferGeometry, { at = [0, 0, 0], turn = [0, 0, 0], scale = [1, 1, 1] }: Placement): THREE.BufferGeometry {
  geometry.applyMatrix4(new THREE.Matrix4().compose(
    new THREE.Vector3(...at), new THREE.Quaternion().setFromEuler(new THREE.Euler(...turn)), new THREE.Vector3(...scale),
  ));
  return geometry;
}

export function join(parts: THREE.BufferGeometry[]): THREE.BufferGeometry {
  return mergeGeometries(parts)!;
}

export const ball = (radius: number, color: string, placement: Placement = {}, detail = 18): THREE.BufferGeometry =>
  paint(place(new THREE.SphereGeometry(radius, detail, Math.round(detail * 0.7)), placement), color);

export const pill = (radius: number, length: number, color: string, placement: Placement = {}): THREE.BufferGeometry =>
  paint(place(new THREE.CapsuleGeometry(radius, length, 5, 12), placement), color);

export const ring = (radius: number, thickness: number, color: string, placement: Placement = {}, arc = Math.PI * 2): THREE.BufferGeometry =>
  paint(place(new THREE.TorusGeometry(radius, thickness, 8, 22, arc), placement), color);

export const tube = (top: number, bottom: number, height: number, color: string, placement: Placement = {}, segments = 20): THREE.BufferGeometry =>
  paint(place(new THREE.CylinderGeometry(top, bottom, height, segments), placement), color);
