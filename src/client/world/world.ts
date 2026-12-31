import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { findFloor } from '../../shared/level.ts';
import type { LevelId } from '../../shared/level.ts';
import type { Vec3 } from '../../shared/math.ts';
import { MAX_PILOTS } from '../../shared/protocol.ts';
import { createLacquer, setAmbience } from '../materials.ts';
import { PALETTE } from '../palette.ts';
import { Sky } from '../sky.ts';
import { createBanner } from '../textures.ts';
import { AlarmPlace } from './alarm.ts';
import { ClimbPlace } from './climb.ts';
import { LanternsPlace } from './lanterns.ts';
import { LuggagePlace } from './luggage.ts';
import { MorningPlace } from './morning.ts';
import { PinballPlace } from './pinball.ts';
import type { Moment, Place } from './place.ts';
import { RingsPlace } from './rings.ts';
import { RollersPlace } from './rollers.ts';
import { RotorPlace } from './rotor.ts';
import { ScarfPlace } from './scarf.ts';
import { SignalPlace } from './signal.ts';
import { SnakePlace } from './snake.ts';
import { StormPlace } from './storm.ts';
import { WashPlace } from './wash.ts';

/** Half the width of the area around the own pilot that has shadows, in meters. */
const SHADOW_RANGE = 25;
const SHADOW_PIXELS = 2048;
const MOST_CONTACTS = MAX_PILOTS;
const HIDDEN_LAYER = 5;
/** So many things are drawn at once while a level is prepared. */
const WARM_UP_PART = 4;

const PLACES: Record<LevelId, new () => Place> = {
  morning: MorningPlace, climb: ClimbPlace, wash: WashPlace,
  rotor: RotorPlace, rollers: RollersPlace, scarf: ScarfPlace, pinball: PinballPlace,
  signal: SignalPlace, luggage: LuggagePlace, rings: RingsPlace, alarm: AlarmPlace,
  storm: StormPlace, lanterns: LanternsPlace, snake: SnakePlace,
};

/** The scene with sky and light, and in it the place of the current level. */
export class World {
  readonly scene = new THREE.Scene();
  place!: Place;
  /** Only sees what is being prepared. */
  readonly hiddenCamera = new THREE.PerspectiveCamera();
  private readonly sun = new THREE.DirectionalLight();
  private readonly sky: Sky;
  private readonly contacts = createContacts();
  private readonly places = new Map<LevelId, Place>();
  private readonly steps = createSteps();
  private readonly warmPlaces = new Set<LevelId>();

  constructor(renderer: THREE.WebGLRenderer) {
    // The sky comes first, because it changes how all materials fade into the distance.
    this.sky = new Sky(renderer);
    this.scene.fog = new THREE.Fog('#ffffff', 70, 420);
    this.scene.environmentIntensity = 0.8;
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(SHADOW_PIXELS, SHADOW_PIXELS);
    Object.assign(this.sun.shadow.camera, { left: -SHADOW_RANGE, right: SHADOW_RANGE, top: SHADOW_RANGE, bottom: -SHADOW_RANGE, near: 1, far: 110 });
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.05;
    this.sun.shadow.radius = 2.6;
    this.sun.shadow.intensity = 0.86;
    this.steps.visible = false;
    this.hiddenCamera.layers.set(HIDDEN_LAYER);
    this.sun.layers.enable(HIDDEN_LAYER);
    this.scene.add(this.sky.group, this.contacts, this.steps, this.sun, this.sun.target);
    this.show('morning');
  }

  prepare(levelId: LevelId): Place {
    let place = this.places.get(levelId);
    if (!place) {
      place = new PLACES[levelId]();
      place.group.visible = false;
      this.places.set(levelId, place);
      this.scene.add(place.group);
    }
    return place;
  }

  show(levelId: LevelId): void {
    const next = this.prepare(levelId);
    if (next === this.place) return;
    if (this.place) this.place.group.visible = false;
    this.place = next;
    next.group.visible = true;
    const { weather } = next;
    this.sky.show(weather, next.clouds);
    this.scene.environment = this.sky.getReflections(weather);
    this.sun.color.set(weather.sunColor);
    this.setFlash(0);
  }

  private setFlash(flash: number): void {
    const { weather } = this.place;
    this.sky.setFlash(flash);
    setAmbience(weather, flash);
    this.sun.intensity = weather.sunStrength * (1 + flash * 1.2);
  }

  /** Moves the light along with the pilot, but only by whole pixels of the shadow, or its borders would flicker. */
  private updateSun(focus: Vec3): void {
    const direction = this.sky.sunDirection;
    const right = new THREE.Vector3(0, 1, 0).cross(direction).normalize();
    const up = new THREE.Vector3().crossVectors(direction, right);
    const pixel = (SHADOW_RANGE * 2) / SHADOW_PIXELS;
    const center = new THREE.Vector3(focus.x, focus.y, focus.z - 8);
    const target = new THREE.Vector3()
      .addScaledVector(right, Math.round(center.dot(right) / pixel) * pixel)
      .addScaledVector(up, Math.round(center.dot(up) / pixel) * pixel)
      .addScaledVector(direction, center.dot(direction));
    this.sun.target.position.copy(target);
    this.sun.position.copy(target).addScaledVector(direction, 55);
  }

  /** A soft dark spot below every pilot shows where she is going to land. */
  private updateContacts({ poses, courseTime, state }: Moment): void {
    const matrix = new THREE.Matrix4();
    let count = 0;
    for (const { position, action } of poses.values()) {
      if (count >= MOST_CONTACTS || action === 'ride') continue;
      const floor = findFloor(this.place.level, { ...position, y: position.y + 0.05 }, courseTime, state);
      if (!floor) continue;
      const height = Math.max(0, position.y - floor.point.y);
      const size = 1.05 + Math.min(height, 6) * 0.12;
      const rotation = new THREE.Quaternion(...floor.rotation);
      const lift = new THREE.Vector3(0, 0.03, 0).applyQuaternion(rotation);
      this.contacts.setMatrixAt(count, matrix.compose(lift.add(new THREE.Vector3(floor.point.x, floor.point.y, floor.point.z)), rotation, new THREE.Vector3(size, 1, size)));
      count++;
    }
    this.contacts.count = count;
    this.contacts.instanceMatrix.needsUpdate = true;
  }

  /** The three steps for the winners. */
  showSteps(areVisible: boolean): void {
    this.steps.visible = areVisible;
    const { x, y, z } = this.place.podium;
    this.steps.position.set(x, y, z);
  }

  update(moment: Moment): void {
    this.sky.update(moment.time, moment.eye);
    this.updateSun(moment.focus);
    this.updateContacts(moment);
    this.place.update(moment);
    if (this.place.weather.stars === 1) this.setFlash(this.place.getFlash(moment));
  }

  /**
   * Builds a level and brings all of it to the graphics card, also what is out of view, in many small steps.
   * Otherwise it would stutter as soon as the camera flies around the place. `draw` draws what the hidden camera sees.
   */
  *warmUp(levelId: LevelId, draw: () => void): Generator<void> {
    if (this.warmPlaces.has(levelId)) return;
    const { group, weather } = this.prepare(levelId);
    yield;
    this.sky.getReflections(weather);
    yield;
    const things: THREE.Object3D[] = [];
    const collect = (object: THREE.Object3D): void => object.traverse((thing) => {
      if (thing instanceof THREE.Mesh || thing instanceof THREE.LineSegments || thing instanceof THREE.Sprite) things.push(thing);
    });
    collect(group);
    // Dust, confetti and the like are also there before anybody sees them for the first time.
    if (this.warmPlaces.size === 0) for (const child of this.scene.children) if (![...this.places.values()].some((place) => place.group === child)) collect(child);
    for (let first = 0; first < things.length; first += WARM_UP_PART) {
      this.drawHidden(things.slice(first, first + WARM_UP_PART), draw);
      yield;
    }
    this.warmPlaces.add(levelId);
  }

  private drawHidden(things: readonly THREE.Object3D[], draw: () => void): void {
    const undo: (() => void)[] = [];
    for (const thing of things) {
      const { frustumCulled, layers: { mask } } = thing;
      undo.push(() => {
        thing.frustumCulled = frustumCulled;
        thing.layers.mask = mask;
      });
      thing.frustumCulled = false;
      thing.layers.set(HIDDEN_LAYER);
      for (let object: THREE.Object3D | null = thing; object; object = object.parent) {
        if (object.visible) continue;
        const hidden = object;
        hidden.visible = true;
        undo.push(() => (hidden.visible = false));
      }
    }
    draw();
    for (const step of undo) step();
  }
}

/** Where the first three stand, seen from the podium of the level. */
export const STEPS: readonly Vec3[] = [{ x: 0, y: 0.95, z: 0 }, { x: 1.5, y: 0.65, z: 0 }, { x: -1.5, y: 0.4, z: 0 }];

function createSteps(): THREE.Group {
  const group = new THREE.Group();
  STEPS.forEach(({ x, y, z }, index) => {
    const color = [PALETTE.sun, '#c9d6e6', '#e0925a'][index]!;
    const side = createLacquer({ color });
    const front = createLacquer({ map: createBanner(String(index + 1), color, PALETTE.ink, 256) });
    const step = new THREE.Mesh(new RoundedBoxGeometry(1.46, y, 1.4, 3, 0.1), [side, side, side, side, side, front]);
    step.position.set(x, y / 2, z);
    step.castShadow = step.receiveShadow = true;
    group.add(step);
  });
  return group;
}

function createContacts(): THREE.InstancedMesh {
  const geometry = new THREE.PlaneGeometry(1, 1).rotateX(-Math.PI / 2);
  const mesh = new THREE.InstancedMesh(geometry, new THREE.ShaderMaterial({
    transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2, polygonOffsetUnits: -2,
    vertexShader: 'varying vec2 place; void main(){ place = uv * 2.0 - 1.0; gl_Position = projectionMatrix * modelViewMatrix * instanceMatrix * vec4(position, 1.0); }',
    fragmentShader: 'varying vec2 place; void main(){ float near = max(0.0, 1.0 - dot(place, place)); gl_FragColor = vec4(0.05, 0.08, 0.16, 0.5 * near * near); }',
  }), MOST_CONTACTS);
  mesh.count = 0;
  mesh.frustumCulled = false;
  return mesh;
}
