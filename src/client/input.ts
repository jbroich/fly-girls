import type { Controls } from '../shared/body.ts';
import { clamp, turnTowards } from '../shared/math.ts';

const KEYS: Record<string, 'left' | 'right' | 'forward' | 'back' | 'jump' | 'dive' | 'shove'> = {
  KeyA: 'left', ArrowLeft: 'left', KeyD: 'right', ArrowRight: 'right', KeyW: 'forward', ArrowUp: 'forward',
  KeyS: 'back', ArrowDown: 'back', Space: 'jump', ShiftLeft: 'dive', ShiftRight: 'dive', KeyE: 'shove', KeyF: 'shove',
};
const STICK_RADIUS = 52;

/** Keyboard, mouse, touch and gamepad become the same controls. */
export class Input {
  yaw = 0;
  pitch = 0.36;
  /** In a round place there is no direction to come back to, so the camera follows whoever runs a curve. */
  isArena = false;
  readonly isTouch = matchMedia('(pointer: coarse)').matches;
  private readonly held = new Set<string>();
  private readonly touchButtons = new Set<string>();
  private isMouseShoving = false;
  private stick = { x: 0, y: 0 };
  private stickPointer: number | null = null;
  private lookPointer: number | null = null;
  private lookFrom = { x: 0, y: 0 };
  private isActive = false;
  /** Only looks around, without catching the mouse. */
  private isWatching = false;
  /** Called with a direction when somebody who watches wants to see another pilot. */
  onSwitch: (direction: 1 | -1) => void = () => {};
  private secondsSinceLook = 10;
  private readonly stage: HTMLElement;

  constructor(stage: HTMLElement) {
    this.stage = stage;
    addEventListener('keydown', (event) => {
      if (event.target instanceof HTMLInputElement || !KEYS[event.code]) return;
      if (this.isActive) event.preventDefault();
      this.held.add(event.code);
      const action = KEYS[event.code];
      if (this.isWatching && !event.repeat && (action === 'left' || action === 'right')) this.onSwitch(action === 'right' ? 1 : -1);
    });
    addEventListener('keyup', (event) => this.held.delete(event.code));
    addEventListener('blur', () => this.release());
    stage.addEventListener('pointerdown', (event) => this.startLooking(event));
    addEventListener('pointermove', (event) => this.look(event));
    for (const name of ['pointerup', 'pointercancel'] as const) {
      addEventListener(name, (event) => {
        if (event.pointerId === this.lookPointer) this.lookPointer = null;
        this.isMouseShoving = false;
      });
    }
    this.connectTouch();
  }

  setActive(isActive: boolean, isWatching = false): void {
    if (isActive === this.isActive && isWatching === this.isWatching) return;
    this.isActive = isActive;
    this.isWatching = isWatching;
    document.body.classList.toggle('playing', isActive && !isWatching);
    if (isActive && !isWatching) return;
    this.release();
    if (document.pointerLockElement) document.exitPointerLock();
  }

  /** Turns the view back by itself while nobody moves it. */
  easeYaw(target: number, seconds: number): void {
    if (this.secondsSinceLook < 2.5) return;
    this.yaw = turnTowards(this.yaw, target, 1 - Math.exp(-1.8 * seconds));
  }

  private release(): void {
    this.held.clear();
    this.touchButtons.clear();
    this.isMouseShoving = false;
    this.stick = { x: 0, y: 0 };
  }

  private startLooking(event: PointerEvent): void {
    if (!this.isActive) return;
    if (event.pointerType === 'mouse' && !this.isWatching) {
      // The first click only catches the mouse, from then on a click shoves.
      if (document.pointerLockElement) this.isMouseShoving = true;
      // Refused in some frames, dragging works there as well.
      const request = this.stage.requestPointerLock?.() as Promise<void> | undefined;
      request?.catch?.(() => {});
    }
    this.lookPointer = event.pointerId;
    this.lookFrom = { x: event.clientX, y: event.clientY };
  }

  private look(event: PointerEvent): void {
    if (!this.isActive) return;
    let moved: { x: number; y: number };
    if (document.pointerLockElement) moved = { x: event.movementX, y: event.movementY };
    else if (event.pointerId === this.lookPointer) {
      moved = { x: event.clientX - this.lookFrom.x, y: event.clientY - this.lookFrom.y };
      this.lookFrom = { x: event.clientX, y: event.clientY };
    } else return;
    const speed = event.pointerType === 'mouse' ? 0.0026 : 0.006;
    this.yaw -= moved.x * speed;
    this.pitch = clamp(this.pitch + moved.y * speed, 0.05, 1.15);
    this.secondsSinceLook = 0;
  }

  private connectTouch(): void {
    const zone = document.querySelector<HTMLElement>('#stick')!;
    const knob = document.querySelector<HTMLElement>('#knob')!;
    const move = (event: PointerEvent): void => {
      const box = zone.getBoundingClientRect();
      const x = event.clientX - box.left - box.width / 2;
      const y = event.clientY - box.top - box.height / 2;
      const length = Math.max(1, Math.hypot(x, y) / STICK_RADIUS);
      this.stick = { x: x / length / STICK_RADIUS, y: y / length / STICK_RADIUS };
      knob.style.transform = `translate(${this.stick.x * STICK_RADIUS}px, ${this.stick.y * STICK_RADIUS}px)`;
    };
    zone.addEventListener('pointerdown', (event) => {
      this.stickPointer = event.pointerId;
      zone.setPointerCapture(event.pointerId);
      move(event);
    });
    zone.addEventListener('pointermove', (event) => {
      if (event.pointerId === this.stickPointer) move(event);
    });
    for (const name of ['pointerup', 'pointercancel'] as const) {
      zone.addEventListener(name, () => {
        this.stickPointer = null;
        this.stick = { x: 0, y: 0 };
        knob.style.transform = '';
      });
    }
    for (const action of ['jump', 'dive', 'shove']) {
      const button = document.querySelector<HTMLElement>(`#${action}`)!;
      button.addEventListener('pointerdown', (event) => {
        event.preventDefault();
        button.setPointerCapture(event.pointerId);
        this.touchButtons.add(action);
      });
      for (const name of ['pointerup', 'pointercancel'] as const) button.addEventListener(name, () => this.touchButtons.delete(action));
    }
  }

  private isHeld(action: string): boolean {
    if (this.touchButtons.has(action)) return true;
    for (const code of this.held) if (KEYS[code] === action) return true;
    return false;
  }

  /** A push that can be felt, in the phone or in the gamepad. `strength` goes from 0 to 1. */
  rumble(strength: number, milliseconds: number): void {
    if (this.isTouch) navigator.vibrate?.(milliseconds);
    const pad = navigator.getGamepads?.().find((candidate) => candidate?.connected);
    pad?.vibrationActuator?.playEffect('dual-rumble', { duration: milliseconds, strongMagnitude: strength, weakMagnitude: strength * 0.7 }).catch(() => {});
  }

  read(seconds: number): Controls {
    let right = this.stick.x + (this.isHeld('right') ? 1 : 0) - (this.isHeld('left') ? 1 : 0);
    let forward = -this.stick.y + (this.isHeld('forward') ? 1 : 0) - (this.isHeld('back') ? 1 : 0);
    let jump = this.isHeld('jump');
    let dive = this.isHeld('dive');
    let shove = this.isHeld('shove') || this.isMouseShoving;
    const pad = navigator.getGamepads?.().find((candidate) => candidate?.connected);
    if (pad) {
      const readAxis = (index: number): number => (Math.abs(pad.axes[index] ?? 0) > 0.16 ? pad.axes[index]! : 0);
      right += readAxis(0);
      forward -= readAxis(1);
      jump ||= pad.buttons[0]?.pressed ?? false;
      dive ||= pad.buttons[2]?.pressed ?? false;
      shove ||= (pad.buttons[1]?.pressed || pad.buttons[7]?.pressed) ?? false;
      const turn = readAxis(2);
      if (turn || readAxis(3)) this.secondsSinceLook = 0;
      this.yaw -= turn * 2.6 * seconds;
      this.pitch = clamp(this.pitch + readAxis(3) * 1.8 * seconds, 0.05, 1.15);
    }
    this.secondsSinceLook += seconds;
    const length = Math.max(1, Math.hypot(right, forward));
    right /= length;
    forward /= length;
    // Without a hand free for the camera, it finds back to the course by itself.
    if (this.secondsSinceLook > (this.isArena ? 1 : 2) && (this.isTouch || pad || this.isArena) && !document.pointerLockElement) {
      if (this.isArena) this.yaw -= right * 1.25 * seconds;
      else this.yaw *= Math.exp(-1.6 * seconds);
    }
    return {
      moveX: right * Math.cos(this.yaw) - forward * Math.sin(this.yaw),
      moveZ: -right * Math.sin(this.yaw) - forward * Math.cos(this.yaw),
      jump, dive, shove,
    };
  }
}
