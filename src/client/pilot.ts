import * as THREE from 'three';
import type { Action } from '../shared/body.ts';
import type { PilotLook } from '../shared/protocol.ts';
import { createLacquer } from './materials.ts';
import { PALETTE, SCARVES } from './palette.ts';
import { createScarfCloth } from './textures.ts';

/* How a little pilot moves: running, dancing, tumbling, and a scarf in the wind. Her parts are in figure.ts. */

const HIP_HEIGHT = 0.36;
const ARROW_SIZE = 0.44;
const LABEL_HEIGHT = 0.36;
/** Closer than this, a name does not get any larger in the picture. */
const LABEL_FULL_SIZE_FROM = 8;
const SCARF_POINTS = 7;
const SCARF_LENGTH = 0.13;

const scarfMaterials = new Map<string, THREE.Material>();

function createScarf(jacket: number): THREE.Mesh {
  const color = SCARVES[jacket]!;
  const material = scarfMaterials.get(color) ?? createLacquer({ map: createScarfCloth(color), alphaTest: 0.5, side: THREE.DoubleSide, roughness: 0.8, clearcoat: 0 });
  scarfMaterials.set(color, material);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(SCARF_POINTS * 2 * 3), 3));
  geometry.setAttribute('uv', new THREE.BufferAttribute(Float32Array.from({ length: SCARF_POINTS * 4 }, (_, index) => (index % 2 ? 1 - Math.floor(index / 4) / (SCARF_POINTS - 1) : Math.floor(index / 2) % 2)), 2));
  geometry.setIndex(Array.from({ length: SCARF_POINTS - 1 }, (_, part) => [part * 2, part * 2 + 1, part * 2 + 2, part * 2 + 1, part * 2 + 3, part * 2 + 2]).flat());
  const scarf = new THREE.Mesh(geometry, material);
  scarf.frustumCulled = false;
  scarf.castShadow = true;
  return scarf;
}

function createLabel(text: string, isOwn: boolean): THREE.Sprite {
  const canvas = document.createElement('canvas');
  const context = canvas.getContext('2d')!;
  const font = '700 44px "Unbounded Variable", sans-serif';
  context.font = font;
  canvas.width = Math.ceil(context.measureText(text).width) + 56;
  canvas.height = 76;
  context.font = font;
  context.fillStyle = isOwn ? PALETTE.sun : 'rgba(22, 50, 61, 0.78)';
  context.beginPath();
  context.roundRect(0, 0, canvas.width, canvas.height, 38);
  context.fill();
  context.fillStyle = isOwn ? PALETTE.ink : PALETTE.cream;
  context.textBaseline = 'middle';
  context.fillText(text, 28, 41);
  return createSign(canvas, LABEL_HEIGHT);
}

function setSignHeight(sprite: THREE.Sprite, height: number): void {
  const { width, height: pixels } = sprite.material.map!.image as HTMLCanvasElement;
  sprite.scale.set((width / pixels) * height, height, 1);
}

function createSign(canvas: HTMLCanvasElement, height: number): THREE.Sprite {
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true, depthWrite: false, fog: false }));
  setSignHeight(sprite, height);
  // After the clouds, which are transparent too
  sprite.renderOrder = 3;
  return sprite;
}

/** Points at the own pilot, because in a crowd of a hundred it is easy to lose her. */
function createArrow(): THREE.Sprite {
  const canvas = document.createElement('canvas');
  [canvas.width, canvas.height] = [112, 92];
  const context = canvas.getContext('2d')!;
  context.lineJoin = 'round';
  context.lineWidth = 20;
  context.beginPath();
  context.moveTo(20, 20);
  context.lineTo(92, 20);
  context.lineTo(56, 70);
  context.closePath();
  context.strokeStyle = PALETTE.ink;
  context.stroke();
  context.lineWidth = 6;
  context.strokeStyle = context.fillStyle = PALETTE.sun;
  context.stroke();
  context.fill();
  const arrow = createSign(canvas, ARROW_SIZE);
  // Also seen through others who stand in front of her
  arrow.material.depthTest = false;
  return arrow;
}

export interface PilotPose {
  position: { x: number; y: number; z: number };
  velocity: { x: number; y: number; z: number };
  facing: number;
  action: Action;
  isGrounded: boolean;
  isCheering: boolean;
  isDancing: boolean;
  /** Blows a gust from her cloud. */
  isBlowing: boolean;
}

export function createPose(position: PilotPose['position'], change: Partial<PilotPose> = {}): PilotPose {
  return {
    position: { ...position }, velocity: { x: 0, y: 0, z: 0 }, facing: 0, action: 'move',
    isGrounded: true, isCheering: false, isDancing: false, isBlowing: false, ...change,
  };
}

/** Moves the limbs of one pilot. It draws nothing but the name and the scarf, the rest is up to the crowd. */
export class PilotFigure {
  readonly group = new THREE.Object3D();
  readonly torso: THREE.Object3D;
  readonly head: THREE.Object3D;
  readonly arms: THREE.Object3D[];
  readonly legs: THREE.Object3D[];
  readonly wings: THREE.Object3D[];
  readonly parachute: THREE.Object3D;
  readonly look: PilotLook;
  readonly isChampion: boolean;
  private readonly tilt = new THREE.Object3D();
  private readonly scene: THREE.Scene;
  private readonly name: string;
  private readonly isOwn: boolean;
  private scarf: THREE.Mesh | null = null;
  private readonly scarfPoints: THREE.Vector3[] = [];
  private label: THREE.Sprite | null = null;
  private arrow: THREE.Sprite | null = null;
  /** How far her arms are until the next shove, 1 when they are ready. */
  private readiness = 1;
  private readyAt = -10;
  private stride = 0;
  private wingSpread = 0;
  private squash = 0;
  private squashSpeed = 0;
  private wasGrounded = true;
  private spin = 0;
  private lean = 0;
  private lastVelocity = { x: 0, z: 0 };
  private readonly wobble = { forward: 0, side: 0 };
  private readonly wobbleSpeed = { forward: 0, side: 0 };
  private readonly phase = Math.random() * 10;

  constructor(scene: THREE.Scene, look: PilotLook, name: string, isOwn: boolean, isChampion = false) {
    this.scene = scene;
    this.look = look;
    this.name = name;
    this.isOwn = isOwn;
    this.isChampion = isChampion;
    const createJoint = (parent: THREE.Object3D, x: number, y: number, z: number): THREE.Object3D => {
      const joint = new THREE.Object3D();
      joint.position.set(x, y, z);
      parent.add(joint);
      return joint;
    };
    this.group.add(this.tilt);
    this.torso = createJoint(this.tilt, 0, HIP_HEIGHT, 0);
    this.head = createJoint(this.torso, 0, 0.75, 0);
    this.arms = [-1, 1].map((side) => createJoint(this.torso, side * 0.27, 0.33, 0));
    this.legs = [-1, 1].map((side) => createJoint(this.tilt, side * 0.13, HIP_HEIGHT + 0.02, 0));
    this.wings = [-1, 1].map((side) => createJoint(this.torso, side * 0.1, 0.36, 0.36));
    this.parachute = createJoint(this.group, 0, 0, 0);
    this.parachute.visible = false;
  }

  /** Name and scarf only exist once somebody has been close enough to see them. Right in front of the camera, a name would hide everything behind it. */
  setLabelVisible(isVisible: boolean, distance = LABEL_FULL_SIZE_FROM): void {
    if (isVisible && !this.label) {
      this.label = createLabel(this.name, this.isOwn);
      this.scene.add(this.label);
    }
    if (!this.label) return;
    this.label.visible = isVisible;
    setSignHeight(this.label, LABEL_HEIGHT * Math.min(1, distance / LABEL_FULL_SIZE_FROM));
  }

  setArrowVisible(isVisible: boolean): void {
    if (isVisible && !this.arrow) {
      this.arrow = createArrow();
      this.scene.add(this.arrow);
    }
    if (this.arrow) this.arrow.visible = isVisible;
  }

  /** The arrow fades while she cannot shove, and jumps when she can again. */
  showReadiness(share: number, time: number): void {
    if (share >= 1 && this.readiness < 1) this.readyAt = time;
    this.readiness = share;
    if (!this.arrow) return;
    this.arrow.material.opacity = share >= 1 ? 1 : 0.3;
    const size = share >= 1 ? 1 + 0.6 * Math.exp(-(time - this.readyAt) * 6) : 0.55 + share * 0.35;
    this.arrow.scale.set(ARROW_SIZE * 1.22 * size, ARROW_SIZE * size, 1);
  }

  setScarfVisible(isVisible: boolean): void {
    if (isVisible && !this.scarf) {
      this.scarf = createScarf(this.look.color);
      this.scene.add(this.scarf);
    }
    if (this.scarf) this.scarf.visible = isVisible;
  }

  /** Whether the wings are open far enough to be seen from a distance. */
  hasOpenWings(): boolean {
    return this.wingSpread > 0.05;
  }

  dispose(): void {
    this.label?.removeFromParent();
    this.label?.material.map?.dispose();
    this.label?.material.dispose();
    this.arrow?.removeFromParent();
    this.arrow?.material.map?.dispose();
    this.arrow?.material.dispose();
    this.scarf?.removeFromParent();
    this.scarf?.geometry.dispose();
  }

  /** `beat` counts the beats of the music, for dancing. */
  update(pose: PilotPose, seconds: number, time: number, beat: number): void {
    const { action, velocity, isGrounded } = pose;
    this.group.position.set(pose.position.x, pose.position.y, pose.position.z);
    const speed = Math.hypot(velocity.x, velocity.z);
    const ease = 1 - Math.exp(-13 * seconds);

    // Rubbery landing: a spring that is pushed by the fall.
    if (isGrounded && !this.wasGrounded) this.squashSpeed = -4.2;
    if (!isGrounded && this.wasGrounded && velocity.y > 3) this.squashSpeed = 3.4;
    this.wasGrounded = isGrounded;
    // In small steps, because a stiff spring goes wild on a slow device otherwise.
    for (let left = seconds; left > 0; left -= 1 / 60) {
      const step = Math.min(left, 1 / 60);
      this.squashSpeed += (-this.squash * 190 - this.squashSpeed * 11) * step;
      this.squash = THREE.MathUtils.clamp(this.squash + this.squashSpeed * step, -0.36, 0.36);
    }

    // The heavy upper body lags behind: it swings against every change of speed and wobbles afterwards.
    if (seconds > 0) {
      const ahead = { x: -Math.sin(pose.facing), z: -Math.cos(pose.facing) };
      const change = { x: (velocity.x - this.lastVelocity.x) / seconds, z: (velocity.z - this.lastVelocity.z) / seconds };
      this.lastVelocity = { x: velocity.x, z: velocity.z };
      const push = (amount: number): number => THREE.MathUtils.clamp(amount, -45, 45) * 0.55;
      const forward = push(change.x * ahead.x + change.z * ahead.z);
      const sideways = push(change.x * -ahead.z + change.z * ahead.x);
      this.wobbleSpeed.forward += (forward - this.wobble.forward * 95 - this.wobbleSpeed.forward * 6.5) * seconds;
      this.wobbleSpeed.side += (sideways - this.wobble.side * 95 - this.wobbleSpeed.side * 6.5) * seconds;
      this.wobble.forward = THREE.MathUtils.clamp(this.wobble.forward + this.wobbleSpeed.forward * seconds, -0.45, 0.45);
      this.wobble.side = THREE.MathUtils.clamp(this.wobble.side + this.wobbleSpeed.side * seconds, -0.45, 0.45);
    }

    // Short quick steps that throw the whole body from one foot to the other.
    this.stride += speed * seconds * 2.5;
    const running = isGrounded ? Math.min(1, speed / 4) : 0;
    const swing = Math.sin(this.stride) * running;
    const breath = Math.sin(time * 2.4 + this.phase);
    const targets = {
      lean: running * 0.2, bob: Math.abs(Math.cos(this.stride)) * 0.11 * running, roll: swing * 0.16, turn: swing * 0.14,
      armX: [swing * 1.25, -swing * 1.25], armZ: [0.45 + running * 0.35, 0.45 + running * 0.35], legX: [-swing, swing], headX: 0,
    };
    if (!isGrounded && action === 'move') {
      const flap = Math.sin(time * 19 + this.phase) * 0.5;
      const isRising = velocity.y > 0;
      targets.armX = isRising ? [-0.5, -0.5] : [0.2, 0.2];
      targets.armZ = isRising ? [2.1, 2.1] : [1.6 + flap, 1.6 - flap];
      targets.legX = isRising ? [0.6, -0.5] : [flap, -flap];
    }
    if (action === 'glide') {
      targets.lean = 0.95;
      targets.armX = [0.2, 0.2];
      targets.armZ = [1.5, 1.5];
      targets.legX = [0.35, 0.25];
      targets.headX = -0.6;
    }
    if (action === 'dive') {
      targets.lean = 1.45;
      targets.armX = [-2.9, -2.9];
      targets.armZ = [0.1, 0.1];
      targets.legX = [0.2, 0.05];
      targets.headX = -0.9;
    }
    if (action === 'respawn') {
      targets.armX = [-3, -3];
      targets.armZ = [0.25, 0.25];
      targets.legX = [Math.sin(time * 6) * 0.4, -Math.sin(time * 6) * 0.4];
    }
    if (action === 'shove') {
      targets.lean = 0.75;
      targets.armX = [-1.75, -1.75];
      targets.armZ = [0.08, 0.08];
      targets.headX = -0.25;
    }
    if (action === 'stagger') {
      const flail = Math.sin(time * 26);
      targets.lean = -0.85;
      targets.armX = [-1.4 + flail, -1.4 - flail];
      targets.armZ = [1.7, 1.7];
      targets.legX = [flail * 0.8, -flail * 0.8];
      targets.roll = flail * 0.18;
    }
    if (action === 'ride') {
      targets.lean = pose.isBlowing ? 0.6 : 0;
      targets.bob = -0.24;
      targets.armX = pose.isBlowing ? [-2.1, -2.1] : [-0.5, -0.5];
      targets.armZ = pose.isBlowing ? [-0.35, -0.35] : [0.7, 0.7];
      targets.legX = [1.15 + Math.sin(time * 3 + this.phase) * 0.12, 1.15 - Math.sin(time * 3 + this.phase) * 0.12];
      targets.headX = pose.isBlowing ? -0.4 : 0;
    }
    if (pose.isDancing && isGrounded && speed < 1) this.dance(targets, beat, pose.isCheering);

    if (action === 'tumble') {
      this.spin += seconds * 11;
      targets.armZ = [1.8, 1.8];
      targets.legX = [0.9, -0.7];
    } else {
      this.spin = THREE.MathUtils.lerp(this.spin % (Math.PI * 2) > Math.PI ? (this.spin % (Math.PI * 2)) - Math.PI * 2 : this.spin % (Math.PI * 2), 0, ease);
    }
    this.lean = THREE.MathUtils.lerp(this.lean, targets.lean, action === 'shove' ? 1 - Math.exp(-28 * seconds) : ease);
    const isLying = action === 'glide' || action === 'dive';
    this.tilt.rotation.set(-(isLying ? this.lean : this.lean * 0.45) - this.spin, pose.facing, targets.roll + this.wobble.side * 0.4, 'YXZ');
    // Rolling and lying turn around the middle of the body, not around the feet.
    const middle = 0.75;
    const angle = this.tilt.rotation.x;
    this.tilt.position.set(0, targets.bob, 0);
    if (Math.abs(angle) > 0.4) {
      this.tilt.position.y += middle - middle * Math.cos(angle) - (action === 'dive' && isGrounded ? 0.32 : 0);
      this.tilt.position.x = middle * -Math.sin(pose.facing) * Math.sin(angle);
      this.tilt.position.z = middle * -Math.cos(pose.facing) * Math.sin(angle);
    }
    this.tilt.scale.set(1 - this.squash * 0.55, 1 + this.squash + breath * 0.012, 1 - this.squash * 0.55);
    this.torso.rotation.set(isLying ? 0 : -this.lean * 0.55 + this.wobble.forward, targets.turn, this.wobble.side);

    this.arms.forEach((arm, index) => {
      const side = index === 0 ? -1 : 1;
      const armEase = action === 'shove' ? 1 - Math.exp(-32 * seconds) : ease;
      arm.rotation.x = THREE.MathUtils.lerp(arm.rotation.x, targets.armX[index]! + this.wobble.forward, armEase);
      arm.rotation.z = THREE.MathUtils.lerp(arm.rotation.z, side * (targets.armZ[index]! + Math.abs(this.wobble.side)), armEase);
    });
    this.legs.forEach((leg, index) => {
      leg.rotation.x = THREE.MathUtils.lerp(leg.rotation.x, targets.legX[index]! * 1.25, 1 - Math.exp(-22 * seconds));
    });
    // The head follows even later than the body.
    this.head.rotation.x = THREE.MathUtils.lerp(this.head.rotation.x, -targets.headX + this.wobble.forward * 0.9 + breath * 0.02, ease);
    this.head.rotation.z = this.wobble.side * 0.8 - targets.roll * 0.9;
    this.head.position.y = 0.75 + this.squash * 0.18;

    this.wingSpread = THREE.MathUtils.lerp(this.wingSpread, action === 'glide' ? 1 : this.isChampion ? 0.45 : 0, 1 - Math.exp(-18 * seconds));
    this.wings.forEach((wing, index) => {
      const side = index === 0 ? -1 : 1;
      const flutter = this.wingSpread * Math.sin(time * 22 + index) * 0.06;
      wing.rotation.z = side * (-1.35 * (1 - this.wingSpread) + 0.1 * this.wingSpread + flutter);
      wing.scale.set(0.5 + this.wingSpread * 0.75, 0.6 + this.wingSpread * 0.5, 1);
    });
    this.parachute.visible = action === 'respawn';
    if (this.parachute.visible) this.parachute.rotation.z = Math.sin(time * 2.2) * 0.1;
    this.group.updateMatrixWorld();
    this.label?.position.set(pose.position.x, pose.position.y + 2.15 + (action === 'respawn' ? 1.4 : 0), pose.position.z);
    this.arrow?.position.set(pose.position.x, pose.position.y + 2.12 + Math.abs(Math.sin(time * 4)) * 0.14 + (action === 'respawn' ? 1.4 : 0), pose.position.z);
    if (this.scarf?.visible) this.updateScarf(this.scarf.geometry, seconds, time);
  }

  /** Three dances, every pilot has a favorite. */
  private dance(targets: { lean: number; bob: number; roll: number; turn: number; armX: number[]; armZ: number[]; legX: number[] }, beat: number, isWild: boolean): void {
    const hop = Math.abs(Math.sin(beat * Math.PI));
    const sway = Math.sin(beat * Math.PI);
    const strength = isWild ? 1 : 0.55;
    targets.bob = hop * 0.26 * strength;
    targets.roll = sway * 0.16 * strength;
    const favorite = Math.floor(this.phase) % 3;
    if (favorite === 0) {
      targets.armX = [-2.7 * strength, -2.7 * strength];
      targets.armZ = [0.5 + sway * 0.4, 0.5 - sway * 0.4];
    } else if (favorite === 1) {
      targets.armX = [sway > 0 ? -2.9 * strength : 0.3, sway > 0 ? 0.3 : -2.9 * strength];
      targets.legX = [sway * 0.5 * strength, -sway * 0.5 * strength];
    } else {
      targets.armZ = [1.5 * strength + sway * 0.5, 1.5 * strength - sway * 0.5];
      targets.turn = sway * 0.6 * strength;
      targets.lean = 0.15 * hop;
    }
  }

  private updateScarf(geometry: THREE.BufferGeometry, seconds: number, time: number): void {
    const anchor = new THREE.Vector3(0.1, 0.44, 0.17).applyMatrix4(this.torso.matrixWorld);
    const sideways = new THREE.Vector3(1, 0, 0).transformDirection(this.torso.matrixWorld);
    if (this.scarfPoints.length === 0 || this.scarfPoints[0]!.distanceTo(anchor) > 3) {
      this.scarfPoints.length = 0;
      for (let part = 0; part < SCARF_POINTS; part++) this.scarfPoints.push(anchor.clone().add(new THREE.Vector3(0, -part * SCARF_LENGTH, 0.05)));
    }
    this.scarfPoints[0]!.copy(anchor);
    const attribute = geometry.getAttribute('position') as THREE.BufferAttribute;
    for (let part = 0; part < SCARF_POINTS; part++) {
      const point = this.scarfPoints[part]!;
      if (part > 0) {
        point.y -= 1.6 * seconds;
        point.z += (0.55 + Math.sin(time * 7 + part * 1.1 + this.phase) * 0.5) * seconds;
        point.x += Math.sin(time * 5 + part * 0.9 + this.phase) * 0.35 * seconds;
        const previous = this.scarfPoints[part - 1]!;
        point.sub(previous).setLength(SCARF_LENGTH).add(previous);
      }
      const width = 0.075 + part * 0.008;
      attribute.setXYZ(part * 2, point.x - sideways.x * width, point.y - sideways.y * width, point.z - sideways.z * width);
      attribute.setXYZ(part * 2 + 1, point.x + sideways.x * width, point.y + sideways.y * width, point.z + sideways.z * width);
    }
    attribute.needsUpdate = true;
    geometry.computeVertexNormals();
  }
}
