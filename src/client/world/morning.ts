import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import {
  COURSE_END, CUSHION_CARRY, FINISH_DISTANCE, MAILBAGS, MAILBAG_PIVOT, MAILBAG_ROPE, MORNING_LEVEL, RAMP_END, RAMP_HEIGHT, SECTIONS, START_LINE, WIND_ZONES, getGust,
} from '../../shared/levels/morning.ts';
import type { Vec3 } from '../../shared/math.ts';
import type { Solid } from '../../shared/solid.ts';
import { createLacquer } from '../materials.ts';
import { PALETTE } from '../palette.ts';
import { ball, createIsland, join, paint, pill, place, ring, tube } from '../shapes.ts';
import { MORNING } from '../sky.ts';
import type { CloudPlan, Raft } from '../sky.ts';
import { createChecks } from '../textures.ts';
import { Place, createSequence } from './place.ts';
import type { Moment } from './place.ts';
import { createBalloon, createBiplane, createCushion, createSpring } from './toys.ts';

/** The islands that carry the course: distance, width, depth and height of the top. */
const COURSE_ISLANDS: readonly (readonly [number, number, number, number])[] = [
  [0.5, 9, 10, 0], [20.5, 8, 14.5, 0], [52.7, 7.4, 3.6, 0], [80, 7.6, 5.4, 0], [115, 7.4, 3.2, 0], [145, 9, 8.4, RAMP_HEIGHT],
];

/** Seats of the audience: distance, side and height. A cloud carries each of them. */
const RAFTS: readonly Raft[] = ([
  [14, 1, 0], [22, -1, 0.6], [42, 1, 0.4], [42, -1, 0.4], [66, -1, 0.8], [66, 1, 0.8], [89, 1, 0.6], [89, -1, 0.6], [128, -1, 4], [128, 1, 4], [146, 1, 6.6], [146, -1, 6.6],
] as const).map(([distance, side, height]) => ({ x: side * 10.8, y: height, z: -distance, turn: side > 0 ? Math.PI : 0 }));

interface LittleIsland {
  x: number;
  y: number;
  z: number;
  size: number;
}

/** Little islands with trees and windmills beside the course. */
const LITTLE_ISLANDS: readonly LittleIsland[] = ((): LittleIsland[] => {
  const random = createSequence(5);
  return Array.from({ length: 11 }, (_, index) => ({
    x: (index % 2 ? 1 : -1) * (19 + random() * 20), y: -7 + random() * 13, z: -14 - index * 14 - random() * 6, size: 3.4 + random() * 2.6,
  }));
})();

export class MorningPlace extends Place {
  readonly weather = MORNING;
  readonly clouds: CloudPlan = {
    isRound: false,
    feet: [
      ...COURSE_ISLANDS.map(([distance, , , top]) => ({ x: 0, y: top - 9, z: -distance })),
      ...LITTLE_ISLANDS.map(({ x, y, z, size }) => ({ x, y: y - size * 1.4, z })),
    ],
    rafts: RAFTS,
  };
  readonly podium = { x: 0, y: RAMP_HEIGHT, z: -(FINISH_DISTANCE + 5.6) };
  protected override readonly ropeLength = MAILBAG_ROPE;
  private readonly fans: { object: THREE.Object3D; zone: number; angle: number }[] = [];
  private readonly floaters: { object: THREE.Object3D; height: number; phase: number; drift: number }[] = [];
  private readonly windsocks: THREE.Object3D[] = [];
  private barrier: THREE.Object3D | null = null;
  private barrierDrop = 0;
  private readonly springs: THREE.Object3D[] = [];

  constructor() {
    super(MORNING_LEVEL);
    this.createSolids();
    this.createIslands();
    this.createSigns();
    this.createDecoration();
    this.createAudience(RAFTS);
  }

  protected override createSpecial(solid: Solid): THREE.BufferGeometry | null {
    const { shape } = solid;
    if (shape.kind !== 'cylinder') return super.createSpecial(solid);
    if (solid.look === 'spring') return createSpring(shape.radius, shape.halfHeight);
    if (solid.look === 'cushion') return createCushion(shape.radius, shape.halfHeight, solid.variant);
    return super.createSpecial(solid);
  }

  protected override createMover(solid: Solid): THREE.Object3D {
    const object = super.createMover(solid);
    if (solid.look === 'spring') this.springs.push(object.children[0]!);
    if (solid.look === 'barrier') this.barrier = object;
    return object;
  }

  /** Grass and rock under the platforms, so that they are islands and not boards in the air. */
  private createIslands(): void {
    const parts: THREE.BufferGeometry[] = [];
    const addIsland = (distance: number, width: number, depth: number, top: number): void => {
      parts.push(createIsland(width, depth, 13, distance, { at: [0, top - 1.15, -distance] }));
      for (let tuft = 0; tuft < 12; tuft++) {
        const angle = (tuft / 12) * Math.PI * 2 + distance;
        // Only beside the course, not on it.
        if (Math.abs(Math.cos(angle)) * width < 6.4) continue;
        parts.push(ball(0.9 + (tuft % 3) * 0.35, tuft % 2 ? '#6fc24f' : '#4fa844', {
          at: [Math.cos(angle) * width * 0.97, top - 1.1, -distance + Math.sin(angle) * depth * 0.97], scale: [1.2, 0.7, 1.2], finish: 'grass',
        }, 14));
      }
    };
    for (const island of COURSE_ISLANDS) addIsland(...island);
    // Scaffolding under everything between the islands
    for (const [from, to, spread] of [[36, 49.5, 4.2], [95.5, 113, 3.2]] as const) {
      for (let distance = from; distance <= to; distance += 4.3) {
        for (const x of [-spread, spread]) parts.push(pill(0.2, 12, '#e6d3ae', { at: [x, -7, -distance] }));
        parts.push(pill(0.13, spread * 2, '#d9b98a', { at: [0, -3, -distance], turn: [0, 0, Math.PI / 2] }));
      }
    }
    for (let distance = 121; distance < 138; distance += 5) {
      for (const x of [-4.2, 4.2]) parts.push(pill(0.22, 12, '#e6d3ae', { at: [x, (distance - 118) * 0.3 - 8, -distance] }));
    }
    this.addMesh(join(parts));
  }

  private createSigns(): void {
    const addArch = (text: string, distance: number, width: number, bottom: number, background: string, height = 6.8): void => {
      const posts: THREE.BufferGeometry[] = [];
      for (const side of [-1, 1]) {
        for (let part = 0; part < 9; part++) {
          posts.push(ball(0.46, part % 2 ? PALETTE.cream : PALETTE.coral, { at: [side * (width / 2 + 0.4), bottom + 0.4 + part * (height / 9), -distance] }));
        }
        posts.push(ball(0.34, PALETTE.sun, { at: [side * (width / 2 + 0.4), bottom + height + 0.55, -distance] }));
      }
      this.addMesh(join(posts));
      this.addBanner(text, width, { x: 0, y: bottom + height - 0.1, z: -distance }, background);
    };
    const [propellers, belts, cushions, bridge, , wind, ramp] = SECTIONS;
    addArch('START', START_LINE, 10.4, 0, PALETTE.coral, 6.6);
    addArch(propellers!.name, 8.6, 9.6, 0, PALETTE.petrol, 8.4);
    addArch(belts!.name, 33, 9.6, 0, PALETTE.petrol);
    addArch(cushions!.name, 54.4, 9.6, 0, PALETTE.petrol);
    addArch(bridge!.name, 76.6, 9.6, 0, PALETTE.petrol);
    addArch(wind!.name, 95, 9.6, 0, PALETTE.petrol);
    addArch(ramp!.name, 116.8, 9.6, 0, PALETTE.petrol);
    addArch('ZIEL', FINISH_DISTANCE, 10.4, RAMP_HEIGHT, PALETTE.coral, 6);

    const line = new THREE.Mesh(new THREE.PlaneGeometry(10.6, 1.6), createLacquer({ map: createChecks(PALETTE.cream, PALETTE.ink) }));
    (line.material.map as THREE.Texture).repeat.set(7, 1);
    line.rotation.x = -Math.PI / 2;
    line.position.set(0, RAMP_HEIGHT + 0.015, -FINISH_DISTANCE);
    line.receiveShadow = true;
    this.group.add(line);
    const startLine = line.clone();
    startLine.position.set(0, 0.015, -START_LINE);
    this.group.add(startLine);
  }

  private createDecoration(): void {
    const random = createSequence(6);
    const still: THREE.BufferGeometry[] = [];

    // Fans of the Windgasse
    WIND_ZONES.forEach((zone, zoneIndex) => {
      for (const share of [0.25, 0.75]) {
        const distance = zone.from + (zone.to - zone.from) * share;
        const x = -zone.direction * 7.4;
        still.push(pill(0.35, 9, PALETTE.steel, { at: [x - zone.direction * 0.6, -4, -distance] }));
        still.push(ring(2.1, 0.32, PALETTE.cobalt, { at: [x, 1.7, -distance], turn: [0, Math.PI / 2, 0] }));
        still.push(ball(0.55, PALETTE.petrol, { at: [x - zone.direction * 0.5, 1.7, -distance] }));
        const blades = this.addMesh(join([
          ball(0.42, PALETTE.sun),
          ...[0, 1, 2, 3].map((blade) => pill(0.34, 0.95, blade % 2 ? PALETTE.cream : PALETTE.coral, {
            at: [0, Math.cos((blade * Math.PI) / 2) * 1.05, Math.sin((blade * Math.PI) / 2) * 1.05], turn: [(blade * Math.PI) / 2, 0, 0], scale: [0.35, 1, 1],
          })),
        ]));
        blades.position.set(x, 1.7, -distance);
        this.fans.push({ object: blades, zone: zoneIndex, angle: 0 });
      }
    });

    // Gantry that drops the tyres onto the slope
    for (const side of [-1, 1]) still.push(pill(0.3, 8.6, PALETTE.petrol, { at: [side * 5.6, RAMP_HEIGHT + 3.2, -(RAMP_END - 1.5)] }));
    still.push(paint(place(new RoundedBoxGeometry(11.8, 1.3, 2.4, 3, 0.4), { at: [0, RAMP_HEIGHT + 7.2, -(RAMP_END - 1.5)] }), PALETTE.petrol));
    for (const lane of [-3.75, -1.25, 1.25, 3.75]) still.push(tube(0.9, 1, 1, PALETTE.sun, { at: [lane, RAMP_HEIGHT + 6.3, -(RAMP_END - 1.5)] }));

    // Frames that hold the mailbags over the bridge
    for (const mailbag of MAILBAGS) {
      for (const side of [-1, 1]) still.push(pill(0.24, MAILBAG_PIVOT + 6, PALETTE.coral, { at: [side * 6.6, MAILBAG_PIVOT / 2 - 3, -mailbag.distance], turn: [0, 0, side * 0.06] }));
      still.push(pill(0.24, 12.6, PALETTE.cream, { at: [0, MAILBAG_PIVOT + 0.15, -mailbag.distance], turn: [0, 0, Math.PI / 2] }), ball(0.4, PALETTE.sun, { at: [0, MAILBAG_PIVOT + 0.1, -mailbag.distance] }));
    }

    // Windsocks
    for (const [x, distance, bottom] of [[-6.8, 3, -1], [6.8, 7, -1], [-6.4, 31, -1], [6.2, 53, -1], [-6.4, 78, -1], [6.8, 147, 5]] as const) {
      still.push(pill(0.09, 5.4, PALETTE.cream, { at: [x, bottom + 2.8, -distance] }));
      const sock = this.addMesh(join([0, 1, 2, 3].map((part) => tube(0.42 - (part + 1) * 0.065, 0.42 - part * 0.065, 0.55, part % 2 ? PALETTE.cream : PALETTE.coral, {
        at: [0.35 + part * 0.54, 0, 0], turn: [0, 0, -Math.PI / 2],
      }))));
      sock.position.set(x, bottom + 5.3, -distance);
      this.windsocks.push(sock);
    }

    // Tower and hangar
    still.push(tube(2, 2.7, 13, PALETTE.cream, { at: [17, 2, -4] }, 24));
    for (const height of [-1, 3, 7]) still.push(tube(2.52 - height * 0.05, 2.62 - height * 0.05, 1.2, PALETTE.coral, { at: [17, height, -4] }, 24));
    still.push(tube(3.5, 2.7, 2.4, '#8fe0ee', { at: [17, 9.6, -4], finish: 'glass' }, 10), tube(1, 3.9, 1.3, PALETTE.coral, { at: [17, 11.5, -4] }, 10), ball(0.5, PALETTE.sun, { at: [17, 12.4, -4] }));
    still.push(createIsland(6, 6, 11, 4, { at: [17, -3.3, -4] }));
    still.push(paint(place(new THREE.CylinderGeometry(6.4, 6.4, 7, 30, 1, false, -Math.PI / 2, Math.PI), { at: [0, -0.2, 11.4], turn: [-Math.PI / 2, 0, 0], scale: [1.25, 1, 1] }), PALETTE.petrol));
    // Its back wall is the picture behind everybody before the start: rays of the morning and the winged propeller.
    for (let ray = 0; ray < 14; ray++) {
      still.push(paint(place(new THREE.CircleGeometry(5.7, 6, (ray / 14) * Math.PI, Math.PI / 14), { at: [0, -0.2, 7.86], turn: [0, Math.PI, 0], scale: [1.25, 1, 1] }), ray % 2 ? '#1f8aa3' : '#2fa3ba', 'cloth'));
    }
    still.push(place(ring(6.05, 0.42, PALETTE.coral, {}, Math.PI), { at: [0, -0.2, 7.9], scale: [1.25, 1, 1] }));
    still.push(ball(0.95, PALETTE.sun, { at: [0, 3.95, 7.8], scale: [1, 1, 0.3] }, 26), ball(0.42, PALETTE.coral, { at: [0, 3.95, 7.5], scale: [1, 1, 0.5] }));
    for (const side of [-1, 1]) {
      for (const [feather, length] of [2.5, 1.9, 1.25].entries()) {
        still.push(pill(0.24, length, PALETTE.cream, { at: [side * (0.85 + length / 2), 4.32 - feather * 0.46, 7.8], turn: [0, 0, side * (Math.PI / 2 + 0.16 - feather * 0.1)], scale: [1, 1, 0.5] }));
      }
    }
    still.push(createIsland(10.5, 7, 14, 9, { at: [0, -1.6, 12.5] }));

    // Little islands with windmills along the way
    LITTLE_ISLANDS.forEach(({ x, y, z, size }, index) => {
      still.push(createIsland(size, size, size * 2.1, index * 1.3, { at: [x, y + 0.5, z] }));
      for (let tree = 0; tree < 3; tree++) {
        const angle = random() * Math.PI * 2;
        const [treeX, treeZ] = [x + Math.cos(angle) * size * 0.62, z + Math.sin(angle) * size * 0.62];
        still.push(pill(0.14, 0.9, PALETTE.wood, { at: [treeX, y + 1.1, treeZ] }), ball(0.85, tree % 2 ? '#3ea865' : '#ffa24d', { at: [treeX, y + 2.2, treeZ], scale: [1, 1.2, 1], finish: 'leather' }));
      }
      if (index % 2 === 0) {
        still.push(tube(0.55, 0.95, 4.6, PALETTE.cream, { at: [x, y + 2.9, z] }), ball(0.72, PALETTE.coral, { at: [x, y + 5.3, z] }));
        const sails = this.addMesh(join([ball(0.28, PALETTE.sun), ...[0, 1, 2, 3].map((sail) => {
          const angle = (sail * Math.PI) / 2;
          return paint(place(new RoundedBoxGeometry(0.75, 2.5, 0.1, 2, 0.05), { at: [Math.sin(angle) * 1.5, Math.cos(angle) * 1.5, 0], turn: [0, 0, -angle] }), sail % 2 ? PALETTE.sun : PALETTE.cream);
        })]));
        sails.position.set(x, y + 5.2, z + 0.95);
        this.addSpinner(sails, 'z', 0.7 + random());
      }
    });
    this.addMesh(join(still));

    // Balloons, one of them waits behind the finish
    const balloonPlaces: [number, number, number, number][] = [[0, RAMP_HEIGHT + 8, -(COURSE_END + 9), 1.7], [-24, 12, -44, 1], [28, 15, -80, 1.1], [-31, 18, -125, 1.3], [22, 10, -24, 0.8], [-20, 24, -175, 1.3]];
    balloonPlaces.forEach(([x, y, z, size], index) => {
      const balloon = this.addMesh(createBalloon(index));
      balloon.position.set(x, y, z);
      balloon.scale.setScalar(size);
      this.floaters.push({ object: balloon, height: y, phase: index * 1.7, drift: 0 });
    });

    // Biplanes that circle over the course
    for (let index = 0; index < 3; index++) {
      const plane = this.addMesh(createBiplane(index));
      const propeller = this.addMesh(pill(0.09, 1.7, PALETTE.wood), undefined, plane);
      propeller.position.set(0, 0, -1.95);
      this.addSpinner(propeller, 'z', 25);
      this.floaters.push({ object: plane, height: 17 + index * 6, phase: index * 2.1, drift: 1 });
    }
  }

  /** Lets the spring closest to this place jump up. */
  override releaseSpring(position: Vec3): void {
    const nearest = this.springs.reduce((best, spring) => (getDistance(spring, position) < getDistance(best, position) ? spring : best));
    nearest.scale.y = 4;
  }

  override update(moment: Moment): void {
    super.update(moment);
    const { courseTime, state, seconds, time, beat, focus, effects } = moment;
    for (const spring of this.springs) spring.scale.y += (1 + Math.max(0, 0.25 - (beat % 1)) - spring.scale.y) * Math.min(1, seconds * 9);
    for (const { solid, object } of this.movers) {
      if (solid.look !== 'cushion') continue;
      const age = courseTime - state.cushionTouches[solid.variant]!;
      const shake = age > 0.1 && age < CUSHION_CARRY ? Math.sin(age * 50) * 0.05 * (age / CUSHION_CARRY) : 0;
      object.position.x += shake;
      object.rotation.z = shake * 0.6;
      object.position.y += age > 5 ? Math.sin(time * 1.5 + solid.variant) * 0.04 : 0;
    }
    if (this.barrier) {
      this.barrierDrop = courseTime < 0 ? 0 : Math.min(1, this.barrierDrop + seconds * 4);
      this.barrier.position.set(0, 0.8 - this.barrierDrop * 2.4, -START_LINE);
      // Long before a start signal nobody has to be held back, and it would be in the picture.
      this.barrier.visible = this.barrierDrop < 1 && courseTime > -100;
    }
    for (const fan of this.fans) {
      fan.angle += seconds * (1.5 + 24 * getGust(WIND_ZONES[fan.zone]!, courseTime + 0.45));
      fan.object.rotation.x = fan.angle;
    }
    for (const { object, height, phase, drift } of this.floaters) {
      if (drift === 0) {
        object.position.y = height + Math.sin(time * 0.6 + phase) * 0.6;
        object.rotation.y = Math.sin(time * 0.2 + phase) * 0.4;
        continue;
      }
      const angle = time * 0.17 + phase;
      object.position.set(Math.cos(angle) * 34, height + Math.sin(angle * 3) * 2, -70 + Math.sin(angle) * 85);
      object.rotation.set(0, Math.atan2(Math.sin(angle) * 34, -Math.cos(angle) * 85), 0.35, 'YXZ');
    }
    this.windsocks.forEach((sock, index) => sock.rotation.set(0, 0.5 + Math.sin(time * 1.3 + index) * 0.35, -0.12 + Math.sin(time * 2.7 + index) * 0.08));
    for (const zone of WIND_ZONES) {
      if (Math.abs(-focus.z - (zone.from + zone.to) / 2) > 45) continue;
      if (Math.random() > getGust(zone, courseTime) * seconds * 60) continue;
      effects.addWind({ x: -zone.direction * 6.6, y: 0.3 + Math.random() * 2.4, z: -(zone.from + Math.random() * (zone.to - zone.from)) }, zone.direction);
    }
  }
}

function getDistance(object: THREE.Object3D, position: Vec3): number {
  const { x, z } = object.parent!.position;
  return Math.hypot(x - position.x, z - position.z);
}
