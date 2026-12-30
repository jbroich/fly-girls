import * as THREE from 'three';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import type { Action } from '../shared/body.ts';
import type { PilotLook } from '../shared/protocol.ts';
import { createLacquer } from './materials.ts';
import { HAIR_COLORS, JACKETS, PALETTE, SCARVES, SKINS } from './palette.ts';
import { ball, join, paint, pill, place, ring, tube } from './shapes.ts';

/*
 * A little pilot: a big head with flying cap and goggles, padded jacket, boots, a scarf in the wind
 * and folding canvas wings on her back, which open when she glides. Everything is built from code.
 */

const material = createLacquer({}, true);
const HIP_HEIGHT = 0.36;
const SCARF_POINTS = 7;
const SCARF_LENGTH = 0.13;

function buildHair(style: number, color: string): THREE.BufferGeometry[] {
  const fringe = [-0.17, 0, 0.17].map((x) => ball(0.1, color, { at: [x, 0.17, -0.31], scale: [1.15, 0.75, 0.6] }, 12));
  switch (style) {
    case 0: // two buns
      return [...fringe, ...[-1, 1].map((side) => ball(0.16, color, { at: [side * 0.32, -0.16, 0.14] }))];
    case 1: // braids
      return [...fringe, ...[-1, 1].flatMap((side) => [0, 1, 2, 3].map((part) =>
        ball(0.1 - part * 0.012, part === 3 ? PALETTE.sun : color, { at: [side * (0.34 + part * 0.025), -0.16 - part * 0.13, 0.02 - part * 0.015] }, 12)))];
    case 2: // ponytail
      return [...fringe, ball(0.15, color, { at: [0, -0.1, 0.4], scale: [1, 1, 1.2] }), ball(0.13, color, { at: [0, -0.3, 0.52], scale: [0.9, 1.5, 0.9] }), ring(0.08, 0.035, PALETTE.coral, { at: [0, -0.05, 0.36] })];
    case 3: // bob
      return [...fringe, ...[-1, 1].map((side) => ball(0.17, color, { at: [side * 0.27, -0.2, 0.05], scale: [0.75, 1.15, 1.3] })), ball(0.27, color, { at: [0, -0.18, 0.18], scale: [1.1, 0.8, 0.7] })];
    case 4: // curls
      return [...fringe, ...Array.from({ length: 11 }, (_, curl) => {
        const angle = (curl / 10) * Math.PI;
        return ball(0.13, color, { at: [Math.cos(angle) * 0.35, -0.16 - (curl % 2) * 0.1, Math.sin(angle) * 0.3] }, 12);
      })];
    default: // long and open
      return [...fringe, ball(0.3, color, { at: [0, -0.28, 0.2], scale: [1.05, 1.2, 0.6] }), ball(0.2, color, { at: [0, -0.56, 0.24], scale: [1.2, 0.9, 0.55] })];
  }
}

function buildHead(look: PilotLook): THREE.BufferGeometry {
  const skin = SKINS[look.skin]!;
  const cap = new THREE.Color(JACKETS[look.color]!).offsetHSL(0, 0, -0.1).getStyle();
  const hairColor = HAIR_COLORS[look.hair]!;
  const parts = [
    ball(0.36, skin, { scale: [1, 0.95, 0.96] }, 26),
    // Cap: a shell that leaves the face free, with a padded edge.
    paint(place(new THREE.SphereGeometry(0.392, 26, 16, 0, Math.PI * 2, 0, 1.75), { turn: [0.62, 0, 0], at: [0, 0.015, 0.02] }), cap),
    ring(0.385, 0.032, PALETTE.cream, { turn: [Math.PI / 2 + 0.62, 0, 0], at: [0, -0.052, -0.028] }),
    ...[-1, 1].map((side) => ball(0.12, cap, { at: [side * 0.35, -0.07, 0.03], scale: [0.55, 1.1, 1] })),
    ...[-1, 1].map((side) => ball(0.055, PALETTE.sun, { at: [side * 0.41, -0.07, 0.03], scale: [0.5, 1, 1] }, 10)),
    // Goggles pushed up onto the forehead
    ring(0.4, 0.03, PALETTE.ink, { at: [0, 0.2, 0.0], turn: [Math.PI / 2 - 0.25, 0, 0], scale: [0.93, 0.93, 1] }),
    ...[-1, 1].flatMap((side) => [
      ring(0.105, 0.034, PALETTE.sun, { at: [side * 0.13, 0.285, -0.315], turn: [0.55, side * -0.25, 0] }),
      ball(0.1, '#9fe8f5', { at: [side * 0.13, 0.28, -0.305], turn: [0.55, side * -0.25, 0], scale: [1, 1, 0.45] }, 14),
      ball(0.026, '#ffffff', { at: [side * 0.13 - 0.03, 0.325, -0.345] }, 8),
    ]),
    // Face
    ...[-1, 1].flatMap((side) => [
      ball(0.058, '#2a1c1a', { at: [side * 0.125, 0.0, -0.325], scale: [0.85, 1.25, 0.5] }, 14),
      ball(0.019, '#ffffff', { at: [side * 0.125 - 0.016, 0.03, -0.352] }, 8),
      ball(0.06, '#ff8f80', { at: [side * 0.215, -0.085, -0.275], scale: [1, 0.6, 0.4] }, 10),
    ]),
    ball(0.028, skin, { at: [0, -0.05, -0.352] }, 10),
    ring(0.055, 0.012, '#8a2f2c', { at: [0, -0.095, -0.325], turn: [0.25, 0, Math.PI] }, Math.PI),
    ...buildHair(look.hair, hairColor),
  ];
  return join(parts);
}

function buildTorso(look: PilotLook): THREE.BufferGeometry {
  const jacket = JACKETS[look.color]!;
  const darker = new THREE.Color(jacket).offsetHSL(0, 0, -0.08).getStyle();
  return join([
    ball(0.29, jacket, { at: [0, 0.2, 0], scale: [1, 0.95, 0.86] }, 22),
    ball(0.25, PALETTE.ink, { at: [0, 0.02, 0], scale: [1, 0.62, 0.88] }, 20),
    ring(0.262, 0.036, darker, { at: [0, 0.07, 0], turn: [Math.PI / 2, 0, 0], scale: [1, 0.88, 1] }),
    ring(0.2, 0.075, PALETTE.cream, { at: [0, 0.42, 0], turn: [Math.PI / 2, 0, 0] }),
    // Zip and a badge with wings
    pill(0.014, 0.24, PALETTE.sun, { at: [0, 0.22, -0.252], turn: [-0.08, 0, 0] }),
    ball(0.035, PALETTE.sun, { at: [0.12, 0.29, -0.215], scale: [1, 1, 0.4] }, 10),
    ...[-1, 1].map((side) => ball(0.03, PALETTE.cream, { at: [0.12 + side * 0.045, 0.298, -0.208], scale: [1.4, 0.6, 0.4] }, 8)),
    // Backpack that carries the wings
    paint(place(new RoundedBoxGeometry(0.3, 0.32, 0.15, 3, 0.06), { at: [0, 0.22, 0.28] }), PALETTE.wood),
    pill(0.02, 0.2, PALETTE.ink, { at: [0, 0.28, 0.36], turn: [0, 0, Math.PI / 2] }),
  ]);
}

function buildArm(look: PilotLook): THREE.BufferGeometry {
  return join([
    pill(0.088, 0.17, JACKETS[look.color]!, { at: [0, -0.12, 0] }),
    ring(0.075, 0.034, PALETTE.cream, { at: [0, -0.24, 0], turn: [Math.PI / 2, 0, 0] }),
    ball(0.088, PALETTE.wood, { at: [0, -0.32, 0] }, 14),
  ]);
}

function buildLeg(): THREE.BufferGeometry {
  return join([
    pill(0.1, 0.1, PALETTE.ink, { at: [0, -0.1, 0] }),
    tube(0.115, 0.105, 0.13, PALETTE.wood, { at: [0, -0.24, 0] }, 14),
    ball(0.125, PALETTE.wood, { at: [0, -0.3, -0.05], scale: [0.95, 0.62, 1.4] }, 14),
    ring(0.112, 0.03, PALETTE.cream, { at: [0, -0.175, 0], turn: [Math.PI / 2, 0, 0] }),
  ]);
}

/** One wing: three canvas panels on a wooden spar, pointing to +x. The champion has golden ones. */
function buildWing(look: PilotLook, isGolden: boolean): THREE.BufferGeometry {
  const color = isGolden ? '#ffd76a' : JACKETS[look.color]!;
  return join([
    pill(0.022, 0.72, PALETTE.wood, { at: [0.4, 0.04, 0], turn: [0, 0, Math.PI / 2] }),
    ...[0, 1, 2].map((panel) => paint(
      place(new RoundedBoxGeometry(0.25, 0.4 - panel * 0.07, 0.035, 2, 0.017), { at: [0.17 + panel * 0.24, -0.15 + panel * 0.035, 0], turn: [0, 0, 0.05] }),
      isGolden ? (panel === 1 ? '#fff0b8' : '#ffc62e') : panel === 1 ? color : PALETTE.cream, isGolden ? 'metal' : 'lacquer',
    )),
  ]);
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
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: texture, transparent: true, depthWrite: false, fog: false }));
  sprite.scale.set((canvas.width / canvas.height) * 0.36, 0.36, 1);
  sprite.position.y = 2.15;
  // After the clouds, which are transparent too
  sprite.renderOrder = 3;
  return sprite;
}

export interface PilotPose {
  position: { x: number; y: number; z: number };
  velocity: { x: number; y: number; z: number };
  facing: number;
  action: Action;
  isGrounded: boolean;
  isCheering: boolean;
  isDancing: boolean;
  /** Holds a parcel above her head. */
  isCarrying: boolean;
  /** Blows a gust from her cloud. */
  isBlowing: boolean;
}

export function createPose(position: PilotPose['position'], change: Partial<PilotPose> = {}): PilotPose {
  return {
    position: { ...position }, velocity: { x: 0, y: 0, z: 0 }, facing: 0, action: 'move',
    isGrounded: true, isCheering: false, isDancing: false, isCarrying: false, isBlowing: false, ...change,
  };
}

export class PilotFigure {
  readonly group = new THREE.Group();
  private readonly tilt = new THREE.Group();
  private readonly torso: THREE.Mesh;
  private readonly head: THREE.Mesh;
  private readonly arms: THREE.Mesh[];
  private readonly legs: THREE.Mesh[];
  private readonly wings: THREE.Mesh[];
  private readonly scarf: THREE.Mesh;
  private readonly scarfPoints: THREE.Vector3[] = [];
  private readonly parachute: THREE.Mesh;
  private label: THREE.Sprite | null = null;
  private stride = 0;
  private isDetailed = true;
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

  private readonly isChampion: boolean;

  constructor(look: PilotLook, name: string, isOwn: boolean, isChampion = false) {
    this.isChampion = isChampion;
    const createMesh = (geometry: THREE.BufferGeometry, parent: THREE.Object3D, x: number, y: number, z: number): THREE.Mesh => {
      const mesh = new THREE.Mesh(geometry, material);
      mesh.castShadow = true;
      mesh.position.set(x, y, z);
      parent.add(mesh);
      return mesh;
    };
    this.group.add(this.tilt);
    this.torso = createMesh(buildTorso(look), this.tilt, 0, HIP_HEIGHT, 0);
    this.head = createMesh(buildHead(look), this.torso, 0, 0.75, 0);
    const arm = buildArm(look);
    this.arms = [-1, 1].map((side) => createMesh(arm, this.torso, side * 0.27, 0.33, 0));
    const leg = buildLeg();
    this.legs = [-1, 1].map((side) => createMesh(leg, this.tilt, side * 0.13, HIP_HEIGHT + 0.02, 0));
    const wing = buildWing(look, isChampion);
    this.wings = [-1, 1].map((side) => {
      const mesh = createMesh(wing, this.torso, side * 0.1, 0.36, 0.36);
      mesh.scale.x = side;
      return mesh;
    });

    const scarfGeometry = new THREE.BufferGeometry();
    scarfGeometry.setAttribute('position', new THREE.BufferAttribute(new Float32Array(SCARF_POINTS * 2 * 3), 3));
    scarfGeometry.setIndex(Array.from({ length: SCARF_POINTS - 1 }, (_, part) => [part * 2, part * 2 + 1, part * 2 + 2, part * 2 + 1, part * 2 + 3, part * 2 + 2]).flat());
    this.scarf = new THREE.Mesh(scarfGeometry, createLacquer({ color: SCARVES[look.color]!, side: THREE.DoubleSide, roughness: 0.8, clearcoat: 0 }));
    this.scarf.frustumCulled = false;
    this.scarf.castShadow = true;

    this.parachute = createMesh(join([
      paint(place(new THREE.SphereGeometry(1.1, 24, 10, 0, Math.PI * 2, 0, 1.25), { scale: [1, 0.8, 1], at: [0, 2.2, 0] }), JACKETS[look.color]!),
      ring(1.04, 0.06, PALETTE.cream, { at: [0, 2.48, 0], turn: [Math.PI / 2, 0, 0] }),
      ...[0, 1, 2, 3].map((line) => {
        const angle = (line / 4) * Math.PI * 2 + 0.4;
        return pill(0.012, 1.75, PALETTE.cream, { at: [Math.cos(angle) * 0.52, 1.65, Math.sin(angle) * 0.52], turn: [Math.sin(angle) * 0.56, 0, -Math.cos(angle) * 0.56] });
      }),
    ]), this.group, 0, 0, 0);
    this.parachute.visible = false;
    this.setLabel(name, isOwn);
  }

  setLabel(name: string, isOwn: boolean): void {
    if (this.label) {
      this.label.material.map?.dispose();
      this.label.material.dispose();
      this.group.remove(this.label);
    }
    this.label = createLabel(name, isOwn);
    this.group.add(this.label);
  }

  setLabelVisible(isVisible: boolean): void {
    if (this.label) this.label.visible = isVisible;
  }

  /** Far away nobody sees small parts, and every part costs time. */
  setDetailed(isDetailed: boolean): void {
    this.isDetailed = isDetailed;
  }

  addTo(scene: THREE.Scene): void {
    scene.add(this.group, this.scarf);
  }

  dispose(): void {
    this.group.removeFromParent();
    this.scarf.removeFromParent();
    this.scarf.geometry.dispose();
    for (const mesh of [this.torso, this.head, this.arms[0]!, this.legs[0]!, this.wings[0]!, this.parachute]) mesh.geometry.dispose();
    (this.scarf.material as THREE.Material).dispose();
    this.label?.material.map?.dispose();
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
    if (pose.isCarrying) {
      targets.armX = [-2.75, -2.75];
      targets.armZ = [0.12, 0.12];
    }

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
      wing.scale.set(side * (0.5 + this.wingSpread * 0.75), 0.6 + this.wingSpread * 0.5, 1);
    });
    for (const wing of this.wings) wing.visible = this.isDetailed || this.wingSpread > 0.05;
    this.scarf.visible = this.isDetailed && this.group.visible;
    this.parachute.visible = action === 'respawn';
    if (this.parachute.visible) this.parachute.rotation.z = Math.sin(time * 2.2) * 0.1;
    if (this.label) this.label.position.y = 2.15 + (action === 'respawn' ? 1.4 : 0);
    if (this.isDetailed) this.updateScarf(seconds, time);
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

  private updateScarf(seconds: number, time: number): void {
    this.torso.updateWorldMatrix(true, false);
    const anchor = new THREE.Vector3(0.1, 0.44, 0.17).applyMatrix4(this.torso.matrixWorld);
    const sideways = new THREE.Vector3(1, 0, 0).transformDirection(this.torso.matrixWorld);
    if (this.scarfPoints.length === 0 || this.scarfPoints[0]!.distanceTo(anchor) > 3) {
      this.scarfPoints.length = 0;
      for (let part = 0; part < SCARF_POINTS; part++) this.scarfPoints.push(anchor.clone().add(new THREE.Vector3(0, -part * SCARF_LENGTH, 0.05)));
    }
    this.scarfPoints[0]!.copy(anchor);
    const attribute = this.scarf.geometry.getAttribute('position') as THREE.BufferAttribute;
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
    this.scarf.geometry.computeVertexNormals();
  }
}
