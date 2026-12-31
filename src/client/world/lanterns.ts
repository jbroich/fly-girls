import * as THREE from 'three';
import {
  BURNT_SECONDS, BURN_SECONDS, LANTERNS, LANTERNS_LEVEL, LANTERN_INSIDE, findFloorBelow, getBurnAge, isLanternUsed,
} from '../../shared/levels/lanterns.ts';
import { hashNumber } from '../../shared/math.ts';
import { createGlow, createLacquer } from '../materials.ts';
import { PALETTE } from '../palette.ts';
import { join, paint, place } from '../shapes.ts';
import { STORM } from '../sky.ts';
import type { Weather } from '../sky.ts';
import { ArenaPlace } from './arena.ts';
import { createLantern } from './gadgets.ts';
import { createHalo, fadeAlongY } from './place.ts';
import type { Moment } from './place.ts';

/** A clear, warm night. */
const FESTIVAL_NIGHT: Weather = {
  ...STORM, high: '#0a0e38', middle: '#2b2a78', low: '#8a4a9c', glow: '#ff8a5c', sunDirection: [-0.5, 0.7, 0.5], sunColor: '#ffd9c0', sunStrength: 2.6, ambience: 1,
  cloudLight: '#b48ad8', cloudShade: '#2a2466', cloudGlow: '#ff8f70',
};
/** Paper of every floor from the top to the bottom. Neighbors never have the same color. */
const PAPERS = [['#ff5a55', '#ff8f45', '#ff6fa5'], ['#ffc23a', '#ffa02e', '#ffe07a'], ['#2fcf9c', '#38b6d0', '#8fe08a'], ['#8a6cf5', '#5f82ff', '#c07cf0']].map((colors) => colors.map((color) => new THREE.Color(color)));
const FLAME = new THREE.Color(2.7, 1.9, 0.75);
const EMBER = new THREE.Color(2.3, 0.5, 0.14);
const SKY_LANTERNS = 70;
const SKY_COLORS = ['#ffb45c', '#ff8a5c', '#ffd27a'].map((color) => new THREE.Color(color).multiplyScalar(1.5));

export class LanternsPlace extends ArenaPlace {
  readonly weather = FESTIVAL_NIGHT;
  private readonly lanterns: THREE.InstancedMesh;
  /** Those that burn right now. */
  private readonly flames: THREE.InstancedMesh;
  private readonly halos: THREE.InstancedMesh;
  private readonly skyLanterns: THREE.InstancedMesh;

  constructor() {
    super(LANTERNS_LEVEL, { seatsAt: 27, islandsAt: 50, height: 0.6, podium: { x: 0, y: 0, z: 47 }, feet: [{ x: 0, y: -27, z: 0 }] });
    const lantern = createLantern(LANTERN_INSIDE, 0.3);
    this.lanterns = this.addInstances(lantern, createLacquer({ emissive: '#ff6a3c', emissiveIntensity: 0.07 }, true), LANTERNS.length);
    this.lanterns.castShadow = false;
    this.flames = this.addInstances(lantern, createGlow('#ffffff', 1, { vertexColors: true }), LANTERNS.length);
    this.flames.castShadow = this.flames.receiveShadow = false;
    this.halos = this.addInstances(fadeAlongY(new THREE.CylinderGeometry(LANTERN_INSIDE * 1.35, LANTERN_INSIDE * 1.1, 1.5, 6, 1, true).translate(0, 1, 0), (share) => (1 - share) ** 1.6), createHalo('#ffa03c', 0.55), LANTERNS.length);
    this.halos.castShadow = this.halos.receiveShadow = false;
    this.skyLanterns = this.addInstances(paint(place(new THREE.CylinderGeometry(0.62, 0.42, 1.25, 8), {}), '#ffffff'), createGlow('#ffffff', 1, { fog: true }), SKY_LANTERNS);
    this.skyLanterns.castShadow = this.skyLanterns.receiveShadow = false;
    for (let lantern = 0; lantern < SKY_LANTERNS; lantern++) this.skyLanterns.setColorAt(lantern, SKY_COLORS[lantern % SKY_COLORS.length]!);
    this.createMoon();
    this.createStage(this.podium, { wall: '#4a2f9a', rays: '#6242b8', frame: PALETTE.coral, hull: 'petrol' });
    this.createSurroundings();
  }

  private createMoon(): void {
    const at = new THREE.Vector3(-150, 95, -210);
    const moon = new THREE.Mesh(new THREE.CircleGeometry(20, 48), createGlow('#ffe9c9', 1.5, { fog: false }));
    moon.position.copy(at);
    moon.lookAt(0, 0, 0);
    const craters = new THREE.Mesh(join([[-6, 5, 4], [5, -3, 5.5], [7, 9, 2.6], [-8, -8, 3]].map(([x, y, size]) => paint(place(new THREE.CircleGeometry(size, 24), { at: [x!, y!, 0.4] }), '#f3cfa6'))), createGlow('#ffffff', 1.3, { vertexColors: true, fog: false }));
    craters.position.copy(at);
    craters.lookAt(0, 0, 0);
    this.group.add(moon, craters);
  }

  override update(moment: Moment): void {
    super.update(moment);
    this.updateLanterns(moment);
    this.updateSky(moment.time);
  }

  private updateLanterns({ courseTime, state, time, effects, focus, eye, poses }: Moment): void {
    const isPlaying = courseTime > -100;
    const ownFloor = findFloorBelow(focus.y + 0.4);
    const view = new THREE.Line3(eye, new THREE.Vector3(focus.x, focus.y + 1, focus.z));
    const closest = new THREE.Vector3();
    /** Whatever hangs above the own floor makes way for the view. */
    const getSize = (x: number, y: number, z: number, floor: number): number => {
      if (floor >= ownFloor) return 1;
      const distance = view.closestPointToPoint(position.set(x, y, z), true, closest).distanceTo(position);
      return THREE.MathUtils.smoothstep(distance, 2.4, 3.8);
    };
    const matrix = new THREE.Matrix4();
    const rotation = new THREE.Quaternion();
    const position = new THREE.Vector3();
    const scale = new THREE.Vector3();
    const color = new THREE.Color();
    let dark = 0;
    let burning = 0;
    LANTERNS.forEach(({ x, y, z, floor, column, row }, index) => {
      const age = isPlaying ? getBurnAge(index, courseTime, state) : -1;
      if (!isLanternUsed(index, state.groupSize) || age > BURNT_SECONDS) return;
      if (age < 0) {
        const size = getSize(x, y, z, floor);
        this.lanterns.setMatrixAt(dark, matrix.makeScale(size, size, size).setPosition(x, y - 0.3 + Math.sin(time * 1.3 + index) * 0.015, z));
        this.lanterns.setColorAt(dark++, PAPERS[floor % PAPERS.length]![(((column - row) % 3) + 3) % 3]!);
        return;
      }
      // Lights up, trembles more and more, and falls down as ember.
      const burnt = Math.max(0, age - BURN_SECONDS) / (BURNT_SECONDS - BURN_SECONDS);
      const shake = Math.sin(time * 55 + index) * 0.03 * (age / BURN_SECONDS);
      const seen = getSize(x, y, z, floor);
      const size = (1 - burnt * 0.75) * seen;
      position.set(x + shake, y - 0.3 - 0.07 * Math.min(1, age * 9) - burnt ** 2 * 2.6, z);
      this.flames.setMatrixAt(burning, matrix.compose(position, rotation.setFromEuler(new THREE.Euler(burnt * 0.7, 0, burnt * 0.5)), scale.setScalar(size)));
      color.copy(FLAME).lerp(EMBER, Math.min(1, age / BURN_SECONDS) ** 2).multiplyScalar((0.86 + 0.14 * Math.sin(time * 30 + index)) * (1 - burnt * 0.8));
      this.flames.setColorAt(burning, color);
      this.halos.setMatrixAt(burning++, matrix.compose(position, rotation, scale.setScalar((1 - burnt) * seen)));
      if (burnt > 0 && burnt < 0.12 && Math.random() < 0.5) effects.addSparks({ x, y: y - 0.3, z }, 3);
    });
    // Whoever is still up when all is over dances on the last one, wherever she is.
    for (const pose of poses.values()) {
      if (!isPlaying || !pose.isDancing || burning >= LANTERNS.length) continue;
      this.flames.setMatrixAt(burning, matrix.makeTranslation(pose.position.x, pose.position.y - 0.29, pose.position.z));
      this.flames.setColorAt(burning, FLAME);
      this.halos.setMatrixAt(burning++, matrix);
    }
    this.lanterns.count = dark;
    this.flames.count = this.halos.count = burning;
    for (const mesh of [this.lanterns, this.flames, this.halos]) {
      mesh.instanceMatrix.needsUpdate = true;
      if (mesh.instanceColor) mesh.instanceColor.needsUpdate = true;
    }
  }

  /** Lanterns that rise into the night all around. */
  private updateSky(time: number): void {
    const matrix = new THREE.Matrix4();
    for (let lantern = 0; lantern < SKY_LANTERNS; lantern++) {
      const angle = lantern * 2.4;
      const away = 34 + hashNumber(lantern * 5) * 60;
      const height = -24 + ((time * (0.7 + hashNumber(lantern * 3) * 0.7) + hashNumber(lantern) * 80) % 80);
      const size = 1 + hashNumber(lantern * 11) * 1.3;
      matrix.makeScale(size, size, size).setPosition(Math.cos(angle) * away + Math.sin(time * 0.3 + lantern) * 1.4, height, Math.sin(angle) * away);
      this.skyLanterns.setMatrixAt(lantern, matrix);
    }
    this.skyLanterns.instanceMatrix.needsUpdate = true;
  }
}
