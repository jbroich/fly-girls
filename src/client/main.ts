import '@fontsource-variable/unbounded/wght.css';
import '@fontsource-variable/figtree/wght.css';
import * as THREE from 'three';
import { ACTIONS, STEP, createBody, stepBody } from '../shared/body.ts';
import type { Body } from '../shared/body.ts';
import type { Level, LevelState } from '../shared/level.ts';
import { LIGHTHOUSE_RADIUS, getPace } from '../shared/levels/evening.ts';
import { FLIGHT_DAY, LEVELS } from '../shared/levels/index.ts';
import { FINISH_DISTANCE, RAMP_END, RAMP_HEIGHT, START_LINE, getRampHeight } from '../shared/levels/morning.ts';
import { WARNING_SECONDS, MATS, getPuffPause, getRiderAngle, getRiderPosition, getStrikes } from '../shared/levels/storm.ts';
import { clamp, mix, smoothStep, turnTowards } from '../shared/math.ts';
import type { Vec3 } from '../shared/math.ts';
import type { ClientMessage, Motion, PilotLook, PilotView, RoomView, ServerMessage } from '../shared/protocol.ts';
import { rankPilots } from '../shared/ranking.ts';
import { createMotion } from '../shared/room.ts';
import { Effects } from './effects.ts';
import { Input } from './input.ts';
import { openPractice, openServer } from './link.ts';
import type { Link } from './link.ts';
import { STEP_SECONDS } from './party.ts';
import { Picture } from './picture.ts';
import { PilotFigure, createPose } from './pilot.ts';
import type { PilotPose } from './pilot.ts';
import { Sound } from './sound.ts';
import './style.css';
import { Ui, sortByResult } from './ui.ts';
import { dimHalos } from './world/place.ts';
import type { Moment } from './world/place.ts';
import { STEPS, World } from './world/world.ts';

declare const __SOLO__: boolean;

/** Others are shown this much later, so that there is always a next movement to go to. */
const VIEW_DELAY = 110;
const SEND_EVERY = 50;
/** Further away than this, a pilot is shown without small parts and without her name. */
const DETAIL_REACH = 19;
const LABEL_REACH = 26;
const PROFILE_KEY = 'fly-girls-profile';

interface Sample {
  at: number;
  motion: Motion;
}

interface PilotOnScreen {
  figure: PilotFigure;
  samples: Sample[];
  pose: PilotPose;
  appearance: string;
}

interface Profile {
  name: string;
  look: PilotLook | null;
  isMuted: boolean;
}

function loadProfile(): Profile {
  try {
    const saved = JSON.parse(localStorage.getItem(PROFILE_KEY) ?? '{}') as Partial<Profile>;
    return { name: saved.name ?? '', look: saved.look ?? null, isMuted: saved.isMuted ?? false };
  } catch {
    return { name: '', look: null, isMuted: false };
  }
}

const profile = loadProfile();

function saveProfile(): void {
  try {
    localStorage.setItem(PROFILE_KEY, JSON.stringify(profile));
  } catch {
    // Without storage, the look only lasts until the page is closed.
  }
}

async function start(): Promise<void> {
  // The signs in the world are drawn with the font, so it has to be there first.
  await Promise.all([document.fonts.load('800 40px "Unbounded Variable"'), document.fonts.load('600 16px "Figtree Variable"')]).catch(() => {});

  const stage = document.querySelector<HTMLCanvasElement>('#stage')!;
  const picture = new Picture(stage);
  const camera = new THREE.PerspectiveCamera(56, 1, 0.1, 700);
  const world = new World(picture.renderer);
  picture.prepare(world.scene, camera);
  const effects = new Effects(world.scene);
  const input = new Input(stage);
  const sound = new Sound();
  sound.isMuted = profile.isMuted;

  let link: Link | null = null;
  let room: RoomView | null = null;
  let pilotId = 0;
  let body: Body | null = null;
  let level: Level = LEVELS.morning;
  let state: LevelState = level.createState(1, 2);
  /** The level as it looks when nobody plays in it. */
  let calmState: LevelState = state;
  let puffedAt = -100;
  let wasPuffHeld = false;
  let deliveredAt = 0;
  let heardUntil = 0;
  let clockOffset = 0;
  let bestDelay = Infinity;
  let leftOver = 0;
  let lastSentAt = 0;
  let lastCount = '';
  let shake = 0;
  let speedView = 0;
  const isCalm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  const pilots = new Map<number, PilotOnScreen>();
  const cameraFocus = new THREE.Vector3(0, 1, 0);
  const cameraPosition = new THREE.Vector3(0, 5, 12);

  const getServerNow = (): number => performance.now() + clockOffset;
  const isFlying = (): boolean => room?.phase === 'countdown' || room?.phase === 'running';
  /** Between the rounds the time is far before any start signal. */
  const getCourseTime = (): number => (room && isFlying() ? (getServerNow() - room.startsAt) / 1000 : performance.now() / 1000 - 10_000);
  const findView = (id: number): PilotView | undefined => room?.pilots.find((view) => view.id === id);

  const send = (message: ClientMessage): void => link?.send(message);
  const ui = new Ui({
    send,
    changeProfile(name, look) {
      profile.name = name;
      profile.look = look;
      saveProfile();
      send({ type: 'profile', name, look });
    },
    click() {
      sound.unlock();
      sound.play('click');
    },
    toggleMute() {
      sound.unlock();
      sound.setMuted(!sound.isMuted);
      profile.isMuted = sound.isMuted;
      saveProfile();
      return sound.isMuted;
    },
  }, input.isTouch);
  ui.showMuted(sound.isMuted);
  for (const name of ['pointerdown', 'keydown'] as const) addEventListener(name, () => sound.unlock());

  // -------------------------------------------------------------- Messages

  function receive(message: ServerMessage): void {
    switch (message.type) {
      case 'welcome':
        pilotId = message.pilotId;
        clockOffset = message.now - performance.now();
        bestDelay = Infinity;
        body = null;
        room = null;
        showRoom(message.room);
        if (profile.look) send({ type: 'profile', name: profile.name, look: profile.look });
        for (let count = 0; count < 5; count++) setTimeout(() => send({ type: 'ping', sentAt: performance.now() }), count * 250);
        break;
      case 'room':
        showRoom(message.room);
        break;
      case 'motions':
        for (const [id, ...motion] of message.motions) {
          const samples = pilots.get(id)?.samples;
          samples?.push({ at: message.now, motion });
          if (samples && samples.length > 30) samples.shift();
        }
        break;
      case 'cushion':
        state.cushionTouches[message.index] = message.courseTime;
        break;
      case 'state': {
        const wasCarrying = isCarrying(pilotId);
        Object.assign(state, message.change);
        if (!wasCarrying && isCarrying(pilotId)) sound.play('grab');
        if (wasCarrying && !isCarrying(pilotId) && performance.now() - deliveredAt > 400) {
          sound.play('lost');
          ui.showToast('Paket verloren!');
        }
        break;
      }
      case 'news':
        showNews(message.about, message.pilotId, message.worth);
        break;
      case 'pong': {
        const delay = performance.now() - message.sentAt;
        if (delay < bestDelay) {
          bestDelay = delay;
          clockOffset = message.now + delay / 2 - performance.now();
        }
        break;
      }
    }
  }

  const isCarrying = (id: number): boolean => state.parcels.some((parcel) => parcel.holder === id);

  function showForAMoment(text: string, milliseconds = 1600): void {
    ui.showBig(text);
    setTimeout(() => ui.showBig(''), milliseconds);
  }

  function showNews(about: 'finish' | 'delivery' | 'out' | 'spare', id: number, worth: number): void {
    const isOwn = id === pilotId;
    const name = findView(id)?.name ?? '';
    const position = pilots.get(id)?.pose.position;
    if (about === 'finish') {
      if (position) effects.addConfetti(position, isOwn ? 130 : 45);
      if (!isOwn) return ui.showToast(`${name} ist im Ziel`);
      sound.play('finish');
      showForAMoment(`Platz ${worth}`);
    } else if (about === 'delivery') {
      if (position) effects.addConfetti(position, isOwn ? 70 : 20);
      if (!isOwn) return;
      deliveredAt = performance.now();
      sound.play('deliver');
      showForAMoment(`+${worth}`, 900);
    } else if (about === 'out') {
      if (!isOwn) return ui.showToast(`${name} ist runter`);
      sound.play('out');
      showForAMoment(`Platz ${worth}`);
    } else {
      if (!isOwn) return;
      showForAMoment('Fallschirm!', 1300);
    }
  }

  function showRoom(next: RoomView): void {
    const previousPhase = room?.phase;
    const isNewRound = room?.startsAt !== next.startsAt || room.level !== next.level;
    const isInRound = next.phase === 'countdown' || next.phase === 'running';
    if (!isNewRound && next.level === 'morning' && next.phase === 'running' && next.endsAt < room!.endsAt - 1000 && findView(pilotId)?.finishedAfter === null) {
      showForAMoment('Endspurt!', 1400);
      sound.play('go');
    }
    room = next;
    level = LEVELS[next.phase === 'lobby' ? 'morning' : next.level];
    if (isNewRound) {
      state = level.createState(next.seed, next.groupSize);
      calmState = level.createState(next.seed, next.groupSize);
      puffedAt = -100;
      heardUntil = 0;
    }
    world.show(level.id);
    world.showSteps(next.phase === 'results' || next.phase === 'closed');
    for (const view of next.pilots) {
      const appearance = JSON.stringify([view.look, view.name, view.isChampion]);
      const known = pilots.get(view.id);
      if (known?.appearance === appearance) continue;
      known?.figure.dispose();
      const figure = new PilotFigure(view.look, view.name, view.id === pilotId, view.isChampion);
      figure.addTo(world.scene);
      pilots.set(view.id, { figure, appearance, samples: known?.samples ?? [], pose: known?.pose ?? createPose(level.getSpawn(0, view.place, state)) });
    }
    for (const [id, onScreen] of pilots) {
      if (next.pilots.some((view) => view.id === id)) continue;
      onScreen.figure.dispose();
      pilots.delete(id);
    }
    const own = findView(pilotId);
    if (own && isInRound && (isNewRound || !body)) {
      body = createBody(level, state, own.place, own.spares);
      body.isOut = own.outAfter !== null;
      // After a lost connection the round continues at the last checkpoint.
      body.checkpointIndex = own.checkpointIndex;
      body.position = { ...level.getSpawn(own.checkpointIndex, own.place, state, getCourseTime()) };
      input.isArena = level.id !== 'morning';
      input.yaw = body.facing;
      input.pitch = input.isArena ? 0.56 : 0.36;
      leftOver = 0;
      for (const view of next.pilots) {
        const onScreen = pilots.get(view.id)!;
        onScreen.samples.length = 0;
        onScreen.pose = createPose(level.getSpawn(0, view.place, state), { facing: level.getFacing(view.place, state) });
      }
    }
    if (next.phase === 'results' && previousPhase === 'running') {
      const isHappy = own !== undefined && own.rank > 0 && own.rank <= Math.max(1, next.groupSize / 2);
      sound.play(isHappy ? 'win' : 'lose');
      const { x, y, z } = world.place.podium;
      effects.addConfetti({ x, y: y + 1, z }, 160);
    }
    if (!isInRound) {
      body = null;
      ui.showBig('');
      document.body.classList.remove('riding');
      if (previousPhase !== next.phase || next.phase === 'lobby') prepareNextLevel(next);
    }
    input.setActive(isInRound);
    ui.showRoom(next, pilotId);
  }

  /** Builds what comes next while nobody has to react, because it takes a moment. */
  function prepareNextLevel({ phase, settings, round, isDayOver }: RoomView): void {
    const next = phase === 'results' && !isDayOver ? FLIGHT_DAY[round + 1] : settings.plan === 'day' ? 'morning' : settings.plan;
    if (next) setTimeout(() => !isFlying() && world.warmUp(next, camera), 1200);
  }

  // -------------------------------------------------------------- Pilots

  function updateOwnPilot(seconds: number, courseTime: number): void {
    const onScreen = pilots.get(pilotId);
    if (!body || !onScreen || !room) return;
    // The room has the last word about who is still flying.
    if (findView(pilotId)?.outAfter !== null) body.isOut = true;
    const controls = input.read(seconds);
    if (body.isOut) {
      const isHeld = controls.jump || controls.shove || controls.dive;
      if (isHeld && !wasPuffHeld && getPuffWait(courseTime) === 0) {
        puffedAt = courseTime;
        send({ type: 'puff' });
        sound.play('puff');
      }
      wasPuffHeld = isHeld;
      sendMotion(body);
      return;
    }
    wasPuffHeld = true;
    body.pace = getPace(state, pilotId);
    const neighbors = [...pilots].flatMap(([id, { pose }]) => {
      const view = findView(id);
      return id !== pilotId && view?.isOnline && view.outAfter === null ? [{ id, position: pose.position, velocity: pose.velocity, facing: pose.facing, action: pose.action }] : [];
    });
    leftOver = Math.min(leftOver + seconds, 0.25);
    const checkpointBefore = body.checkpointIndex;
    let before = { ...body.position };
    while (leftOver >= STEP) {
      leftOver -= STEP;
      before = { ...body.position };
      stepBody(level, body, controls, courseTime - leftOver, state, neighbors);
      for (const event of body.events) {
        if (event !== 'out') sound.play(event);
        if (event === 'hit' || event === 'shoved') {
          effects.addImpact(body.position);
          shake = event === 'hit' ? 0.5 : 0.3;
        }
        if (event === 'shove') effects.addShove(body.position, body.facing);
        if (event === 'spring') world.place.releaseSpring(body.position);
        if (event === 'bump') shake = Math.max(shake, 0.1);
        if (event === 'land' || event === 'jump' || event === 'bounce' || event === 'spring') effects.addDust(body.position, event === 'land' || event === 'spring' ? 9 : 4);
        if (event === 'respawn') before = { ...body.position };
      }
      for (const index of body.touchedCushions) send({ type: 'cushion', index });
    }
    if (body.checkpointIndex > checkpointBefore) {
      sound.play('checkpoint');
      ui.showToast(level.checkpoints[body.checkpointIndex]!.name);
      for (const side of [-4.6, 4.6]) effects.addConfetti({ x: side, y: body.position.y, z: body.position.z - 2 }, 35);
    }
    // Between two steps of the simulation, so that fast screens show even movements.
    const share = leftOver / STEP;
    const { pose } = onScreen;
    pose.position = { x: mix(before.x, body.position.x, share), y: mix(before.y, body.position.y, share), z: mix(before.z, body.position.z, share) };
    pose.velocity = body.velocity;
    pose.facing = body.facing;
    pose.action = body.action;
    pose.isGrounded = body.isGrounded;
    pose.isCheering = pose.isDancing = findView(pilotId)?.finishedAfter !== null;
    pose.isCarrying = isCarrying(pilotId);
    sendMotion(body);
  }

  function sendMotion(moved: Body): void {
    const now = performance.now();
    if (now - lastSentAt < SEND_EVERY || room?.phase !== 'running') return;
    lastSentAt = now;
    send({ type: 'motion', motion: createMotion(moved) });
  }

  function getPuffWait(courseTime: number): number {
    const riderCount = room!.pilots.filter((view) => view.outAfter !== null && view.isOnline).length;
    return Math.max(0, puffedAt + getPuffPause(riderCount) - courseTime);
  }

  /** Whoever fell off sits on her cloud, at the same place for everybody. */
  function showRider(onScreen: PilotOnScreen, view: PilotView, courseTime: number): void {
    const angle = getRiderAngle(view.place, courseTime);
    const position = getRiderPosition(angle);
    position.y += Math.sin(courseTime * 1.3 + view.place) * 0.18;
    const isBlowing = state.puffs.some((puff) => courseTime - puff.at < 0.7 && Math.abs(puff.angle - getRiderAngle(view.place, puff.at)) < 0.01);
    onScreen.pose = createPose(position, { action: 'ride', facing: angle, isBlowing });
  }

  function updateOtherPilot(onScreen: PilotOnScreen, view: PilotView): void {
    const at = getServerNow() - VIEW_DELAY;
    const { samples, pose } = onScreen;
    while (samples.length > 2 && samples[1]!.at < at) samples.shift();
    const [first, second] = samples;
    if (!first) return;
    const next = second ?? first;
    const span = next.at - first.at;
    const isLeap = Math.hypot(next.motion[0] - first.motion[0], next.motion[1] - first.motion[1], next.motion[2] - first.motion[2]) > 6;
    const share = span > 0 ? (isLeap ? 1 : clamp((at - first.at) / span, 0, 1.6)) : 0;
    const read = (index: number): number => mix(first.motion[index]!, next.motion[index]!, share);
    pose.position = { x: read(0), y: read(1), z: read(2) };
    pose.velocity = { x: read(3), y: read(4), z: read(5) };
    pose.facing = turnTowards(first.motion[6], next.motion[6], Math.min(1, share));
    const action = ACTIONS[next.motion[7]] ?? 'move';
    if (action !== pose.action && (action === 'tumble' || action === 'stagger')) effects.addImpact(pose.position);
    if (action !== pose.action && action === 'shove') effects.addShove(pose.position, pose.facing);
    pose.action = action;
    pose.isGrounded = next.motion[8] === 1;
    pose.isCheering = pose.isDancing = view.finishedAfter !== null;
    pose.isCarrying = isCarrying(view.id);
  }

  /** Before a flight day everybody stands together for the picture, the own pilot in front. */
  function lineUp(view: RoomView): Vec3 {
    const base = { x: 0, y: 0, z: 0.6 };
    const others = view.pilots.filter((pilot) => pilot.id !== pilotId);
    for (const pilot of view.pilots) {
      const index = others.indexOf(pilot);
      const row = index < 0 ? 0 : 1 + Math.floor(index / 4);
      const column = index < 0 ? 0 : [-0.9, 0.9, -2.3, 2.3][index % 4]! * (row % 2 ? 1 : 0.8);
      standAt(pilot, { x: base.x + column, y: base.y, z: base.z + row * 1.35 - Math.abs(column) * 0.12 }, column * -0.09, false, row < 2);
    }
    return base;
  }

  /** After a round, the first three stand on the steps, the own pilot beside them and everybody else behind. */
  function lineUpWinners(view: RoomView): Vec3 {
    const base = world.place.podium;
    const sorted = sortByResult(view);
    const winners = sorted.slice(0, STEPS.length);
    const isOwnWinner = winners.some((pilot) => pilot.id === pilotId);
    const crowd = sorted.slice(STEPS.length).filter((pilot) => pilot.id !== pilotId);
    for (const pilot of sorted) {
      const step = STEPS[winners.indexOf(pilot)];
      const index = crowd.indexOf(pilot);
      const column = (index % 7) - 3 + (Math.floor(index / 7) % 2) * 0.5;
      if (step) standAt(pilot, { x: base.x + step.x, y: base.y + step.y, z: base.z + step.z }, step.x * -0.1, true, true);
      else if (!isOwnWinner && pilot.id === pilotId) standAt(pilot, { x: base.x - 2.85, y: base.y, z: base.z - 0.5 }, 0.25, false, true);
      else standAt(pilot, { x: base.x + column * 1.2, y: base.y, z: base.z + 1.7 + Math.floor(index / 7) * 1.15 }, column * -0.06, false, false);
    }
    return base;
  }

  function standAt(pilot: PilotView, position: Vec3, facing: number, isCheering: boolean, isNamed: boolean): void {
    const onScreen = pilots.get(pilot.id);
    if (!onScreen) return;
    onScreen.samples.length = 0;
    onScreen.pose = createPose(position, { facing, isCheering, isDancing: true });
    onScreen.figure.setLabelVisible(isNamed);
    onScreen.figure.setDetailed(true);
  }

  // -------------------------------------------------------------- Camera

  function updateCamera(seconds: number, courseTime: number, base: Vec3 | null): void {
    const isPortrait = camera.aspect < 0.8;
    if (base) {
      // The panel covers the left side or, on a phone, the lower part. The group stands in what remains.
      const sway = Math.sin(performance.now() / 4000) * 0.25;
      const isResult = room!.phase !== 'lobby';
      const distance = (isPortrait ? 6.6 : 5.2) + (isResult ? 1.3 : 0);
      const shift = isPortrait ? 0 : Math.min(1.9, camera.aspect * 0.95);
      cameraPosition.set(base.x + sway + shift * 0.4, base.y + (isResult ? 2.4 : 1.75), base.z - distance);
      cameraFocus.set(base.x + shift, base.y + (isPortrait ? -0.75 : 1.1) + (isResult ? 0.35 : 0), base.z);
      camera.position.copy(cameraPosition);
      camera.lookAt(cameraFocus);
      return;
    }
    const own = pilots.get(pilotId);
    if (!own) return;
    if (own.pose.action === 'ride') {
      // From behind her cloud across the whole raft
      const { x, y, z } = own.pose.position;
      const outwards = isPortrait ? 1.52 : 1.36;
      cameraPosition.lerp(new THREE.Vector3(x * outwards, y + 4.2, z * outwards), 1 - Math.exp(-5 * seconds));
      cameraFocus.lerp(new THREE.Vector3(x * 0.12, 0.2, z * 0.12), 1 - Math.exp(-5 * seconds));
      camera.position.copy(cameraPosition);
      camera.lookAt(cameraFocus);
      return;
    }
    if (courseTime < -3.2 && input.isArena) {
      // Once around the place, down to the own pilot
      const share = smoothStep(-7, -3.2, courseTime);
      const angle = input.yaw + (1 - share) * 2.6;
      const reach = mix(33, 13, share);
      camera.position.set(Math.sin(angle) * reach, mix(19, 7.5, share), Math.cos(angle) * reach);
      camera.lookAt(0, 0.5, 0);
      cameraPosition.copy(camera.position);
      cameraFocus.set(own.pose.position.x, own.pose.position.y + 1.2, own.pose.position.z);
      return;
    }
    if (courseTime < -3.2) {
      // Flight along the course, from the finish back to the start
      const share = smoothStep(-7, -3.2, courseTime);
      const distance = mix(FINISH_DISTANCE + 2, -START_LINE, share);
      const height = (distance > RAMP_END ? RAMP_HEIGHT : getRampHeight(distance)) + mix(12, 9, share);
      camera.position.set(Math.sin(share * Math.PI * 2) * 9, height, -distance + 11);
      camera.lookAt(0, height - 11, -distance - 9);
      cameraPosition.copy(camera.position);
      cameraFocus.set(own.pose.position.x, own.pose.position.y + 1.2, own.pose.position.z);
      return;
    }
    const { position } = own.pose;
    const follow = 1 - Math.exp(-16 * seconds);
    const isFarAway = cameraFocus.distanceTo(new THREE.Vector3(position.x, position.y, position.z)) > 14;
    cameraFocus.x = mix(cameraFocus.x, position.x, isFarAway ? 1 : follow);
    cameraFocus.z = mix(cameraFocus.z, position.z, isFarAway ? 1 : follow);
    cameraFocus.y = mix(cameraFocus.y, Math.max(position.y, -4) + 1.3, isFarAway ? 1 : 1 - Math.exp(-7 * seconds));
    const speed = Math.hypot(own.pose.velocity.x, own.pose.velocity.y * 0.6, own.pose.velocity.z);
    speedView = mix(speedView, clamp((speed - 5) / 8, 0, 1), 1 - Math.exp(-5 * seconds));
    const reach = keepClear((isPortrait ? 9.4 : 6.6) + (input.isArena ? 1.9 : 0) + speedView * 0.8);
    cameraPosition.set(
      cameraFocus.x + Math.sin(input.yaw) * Math.cos(input.pitch) * reach,
      cameraFocus.y + Math.sin(input.pitch) * reach + 0.6,
      cameraFocus.z + Math.cos(input.yaw) * Math.cos(input.pitch) * reach,
    );
    if (courseTime < -2.2) camera.position.lerp(cameraPosition, 1 - Math.exp(-6 * seconds));
    else camera.position.copy(cameraPosition);
    if (!isCalm) {
      // Hits shake the picture, speed widens it.
      shake = Math.max(0, shake - seconds * 1.4);
      const strength = shake ** 2 * 1.6;
      camera.position.x += Math.sin(performance.now() * 0.071) * strength;
      camera.position.y += Math.sin(performance.now() * 0.093) * strength;
      camera.fov = (isPortrait ? 66 : 56) + speedView * 9;
      camera.updateProjectionMatrix();
    }
    camera.lookAt(cameraFocus.x - Math.sin(input.yaw) * 2, cameraFocus.y + 0.5, cameraFocus.z - Math.cos(input.yaw) * 2);
  }

  /** Comes closer when the lighthouse would stand between the camera and the pilot. */
  function keepClear(reach: number): number {
    if (level.id !== 'evening') return reach;
    const direction = { x: Math.sin(input.yaw), z: Math.cos(input.yaw) };
    const along = -(cameraFocus.x * direction.x + cameraFocus.z * direction.z);
    const beside = Math.abs(cameraFocus.x * direction.z - cameraFocus.z * direction.x);
    const width = LIGHTHOUSE_RADIUS + 0.7;
    if (along < 0 || beside > width) return reach;
    return Math.max(2.2, Math.min(reach, (along - Math.sqrt(width ** 2 - beside ** 2)) / Math.cos(input.pitch)));
  }

  /** Crackling before lightning strikes, and thunder afterwards. */
  function playStorm(courseTime: number): void {
    if (level.id !== 'storm' || courseTime < 0) return;
    for (const strike of getStrikes(state)) {
      if (strike.at - WARNING_SECONDS > heardUntil && strike.at - WARNING_SECONDS <= courseTime) sound.play('warn');
      if (strike.at <= heardUntil || strike.at > courseTime) continue;
      sound.play('thunder');
      const { x, z } = MATS[strike.mat]!;
      const own = pilots.get(pilotId)?.pose.position;
      if (own) shake = Math.max(shake, clamp(0.6 - Math.hypot(own.x - x, own.z - z) * 0.045, 0.15, 0.5));
    }
    heardUntil = courseTime;
  }

  function resize(): void {
    const { clientWidth, clientHeight } = stage;
    picture.resize(clientWidth, clientHeight);
    camera.aspect = clientWidth / Math.max(1, clientHeight);
    camera.fov = camera.aspect < 0.8 ? 66 : 56;
    camera.updateProjectionMatrix();
  }
  new ResizeObserver(resize).observe(stage);
  resize();

  // -------------------------------------------------------------- Frames

  let lastFrameAt = performance.now();
  let slowSeconds = 0;

  function showCountdown(courseTime: number): void {
    const count = courseTime < -3 || courseTime > 0.9 ? '' : courseTime < 0 ? String(Math.ceil(-courseTime)) : 'Flieg!';
    if (count === lastCount) return;
    if (lastCount !== '' || count !== '') ui.showBig(count);
    if (count) sound.play(count === 'Flieg!' ? 'go' : 'tick');
    lastCount = count;
  }

  function renderFrame(): void {
    const now = performance.now();
    const seconds = Math.min(0.1, (now - lastFrameAt) / 1000);
    lastFrameAt = now;
    const time = now / 1000;
    const courseTime = getCourseTime();

    // A slow device gets a coarser picture instead of a stuttering one.
    slowSeconds = seconds > 1 / 38 ? slowSeconds + seconds : Math.max(0, slowSeconds - seconds * 2);
    if (slowSeconds > 2) {
      picture.simplify();
      if (!picture.hasGlow()) dimHalos();
      slowSeconds = 0;
    }

    // The music of a round follows the start signal, so everybody hears and sees the same beat.
    const songSeconds = isFlying() ? courseTime : time;
    const beat = songSeconds / (STEP_SECONDS * 4) + 1000;
    const secondsLeft = room ? (room.endsAt - Math.max(getServerNow(), room.startsAt)) / 1000 : 0;
    const isFinale = room?.phase === 'running' && (level.id === 'storm' || secondsLeft < 26);

    let base: Vec3 | null = null;
    if (room && isFlying()) {
      for (const view of room.pilots) {
        const onScreen = pilots.get(view.id);
        if (!onScreen) continue;
        if (view.outAfter !== null) showRider(onScreen, view, courseTime);
        else if (view.id !== pilotId) updateOtherPilot(onScreen, view);
      }
      updateOwnPilot(seconds, courseTime);
      showCountdown(courseTime);
      playStorm(courseTime);
      showFacts(room, courseTime, secondsLeft);
    } else if (room) {
      base = room.phase === 'lobby' ? lineUp(room) : lineUpWinners(room);
      if (room.nextAt !== null) ui.showBreak(room, (room.nextAt - getServerNow()) / 1000);
    }
    if (room) ui.showTitle(room, isFlying() && courseTime < -3.2);
    for (const view of room?.pilots ?? []) {
      const onScreen = pilots.get(view.id);
      if (!onScreen) continue;
      const { figure, pose } = onScreen;
      figure.group.visible = view.isOnline || base !== null;
      if (!base) {
        const distance = camera.position.distanceTo(figure.group.position);
        figure.setLabelVisible(view.id !== pilotId && distance < LABEL_REACH);
        figure.setDetailed(view.id === pilotId || distance < DETAIL_REACH);
      }
      figure.update(pose, seconds, time, beat);
      if (pose.isGrounded && Math.hypot(pose.velocity.x, pose.velocity.z) > 4.5 && Math.random() < seconds * 7) effects.addDust(pose.position, 1, 0.5);
    }
    updateCamera(seconds, courseTime, base);
    const moment: Moment = {
      courseTime, seconds, time, beat, effects, ownId: pilotId,
      state: isFlying() ? state : calmState,
      excitement: isFinale || room?.phase === 'results' ? 1 : 0.6,
      focus: base ?? pilots.get(pilotId)?.pose.position ?? { x: 0, y: 0, z: 0 },
      poses: new Map([...pilots].filter(([id]) => base !== null || findView(id)?.isOnline).map(([id, { pose }]) => [id, pose])),
    };
    world.update(moment, camera.position);
    effects.update(seconds);
    sound.updateMusic(!isFlying() ? 'lounge' : isFinale ? 'finale' : 'run', songSeconds);
    picture.render(world.scene, camera, seconds);
  }

  function showFacts(view: RoomView, courseTime: number, secondsLeft: number): void {
    const distances = new Map([...pilots].map(([id, onScreen]) => [id, -onScreen.pose.position.z]));
    const standings = view.pilots.filter((pilot) => pilot.isOnline || pilot.finishedAfter !== null).map((pilot) => ({ view: pilot, distance: distances.get(pilot.id) ?? 0 }));
    ui.showRun(view, {
      secondsLeft, courseTime, distances,
      ranks: rankPilots(level.id, standings),
      isCarrying: isCarrying(pilotId),
      puffWait: body?.isOut ? getPuffWait(courseTime) : null,
    });
  }

  // -------------------------------------------------------------- Connection

  if (__SOLO__) link = openPractice(profile.name || 'Du', receive);
  else {
    const setup = (await (await fetch('setup')).json()) as { hasHub: boolean; returnUrl: string | null };
    if (setup.hasHub) {
      // The one-time code leaves the address bar before anything else happens with it.
      const ticket = new URLSearchParams(location.hash.slice(1)).get('gamehub_ticket');
      history.replaceState(null, '', location.pathname);
      if (ticket) {
        const joined = await fetch('join', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ ticket }) });
        if (!joined.ok) {
          ui.hideLoading();
          ui.showNotice('Dein Zugang ist abgelaufen. Die Lobby gibt dir einen neuen.', setup.returnUrl);
          return;
        }
      }
    }
    link = openServer(receive, (status) => {
      if (room?.phase === 'closed') return;
      if (status === 'open') ui.showNotice('');
      if (status === 'lost') ui.showNotice('Verbindung verloren, wir versuchen es gleich wieder …');
      if (status === 'refused') ui.showNotice('Das Spiel ist nicht erreichbar.', setup.returnUrl);
      if (status === 'replaced') ui.showNotice('Du spielst jetzt in einem anderen Fenster weiter.');
    });
  }
  picture.renderer.setAnimationLoop(renderFrame);
  ui.hideLoading();
}

start().catch((error: unknown) => {
  console.error(error);
  const loading = document.querySelector<HTMLElement>('#loading')!;
  loading.style.fontSize = '18px';
  loading.textContent = 'Fly Girls braucht WebGL. Bitte probier es in einem anderen Browser.';
});
