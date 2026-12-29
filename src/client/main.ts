import '@fontsource-variable/unbounded/wght.css';
import '@fontsource-variable/figtree/wght.css';
import * as THREE from 'three';
import { ACTIONS, STEP, createBody, stepBody } from '../shared/body.ts';
import type { Body } from '../shared/body.ts';
import {
  CHECKPOINTS, FINISH_DISTANCE, START_LINE, RAMP_END, RAMP_HEIGHT, createCourseState, getBridgeProgress, getRampHeight, getSpawn,
} from '../shared/course.ts';
import type { CourseState } from '../shared/course.ts';
import { clamp, mix, smoothStep, turnTowards } from '../shared/math.ts';
import type { Vec3 } from '../shared/math.ts';
import type { ClientMessage, Motion, PilotLook, RoomView, ServerMessage } from '../shared/protocol.ts';
import { createMotion } from '../shared/room.ts';
import { Effects } from './effects.ts';
import { Input } from './input.ts';
import { openPractice, openServer } from './link.ts';
import type { Link } from './link.ts';
import { STEP_SECONDS } from './party.ts';
import { PilotFigure } from './pilot.ts';
import type { PilotPose } from './pilot.ts';
import { Sound } from './sound.ts';
import './style.css';
import { Ui } from './ui.ts';
import { World } from './world.ts';

declare const __SOLO__: boolean;

/** Others are shown this much later, so that there is always a next movement to go to. */
const VIEW_DELAY = 110;
const SEND_EVERY = 50;
/** Where everybody stands together after the run. */
const PODIUM = FINISH_DISTANCE + 5.6;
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
  const renderer = new THREE.WebGLRenderer({ canvas: stage, antialias: true, powerPreference: 'high-performance' });
  renderer.shadowMap.enabled = true;
  renderer.shadowMap.type = THREE.PCFShadowMap;
  renderer.toneMapping = THREE.NeutralToneMapping;
  renderer.toneMappingExposure = 1.02;
  let pixelRatio = Math.min(devicePixelRatio, 2);
  const camera = new THREE.PerspectiveCamera(56, 1, 0.1, 700);
  const world = new World(renderer);
  const effects = new Effects(world.scene);
  const input = new Input(stage);
  const sound = new Sound();
  sound.isMuted = profile.isMuted;

  let link: Link | null = null;
  let room: RoomView | null = null;
  let pilotId = 0;
  let body: Body | null = null;
  let course: CourseState = createCourseState();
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
  const getCourseTime = (): number => (room && room.phase !== 'lobby' ? (getServerNow() - room.startsAt) / 1000 : performance.now() / 1000 - 10_000);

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
        course = createCourseState();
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
        course.cushionTouches[message.index] = message.courseTime;
        break;
      case 'bridge': {
        const wasOut = getBridgeProgress(course.bridge, message.bridge.since) >= 1;
        course.bridge = message.bridge;
        if (!wasOut && message.bridge.progress >= 1 && room?.phase === 'running') {
          ui.showToast('Die Brücke steht');
          sound.play('checkpoint');
        }
        break;
      }
      case 'finish': {
        const pilot = room?.pilots.find((candidate) => candidate.id === message.pilotId);
        const onScreen = pilots.get(message.pilotId);
        if (onScreen) effects.addConfetti(onScreen.pose.position, message.pilotId === pilotId ? 130 : 45);
        if (message.pilotId === pilotId) {
          sound.play('finish');
          ui.showBig(`Platz ${message.rank}`);
          setTimeout(() => ui.showBig(''), 1600);
        } else if (pilot) ui.showToast(`${pilot.name} ist im Ziel`);
        break;
      }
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

  function showRoom(next: RoomView): void {
    const previousPhase = room?.phase;
    const isNewRun = next.phase === 'countdown' && (previousPhase !== 'countdown' || room?.startsAt !== next.startsAt);
    if (room?.phase === 'running' && next.phase === 'running' && next.endsAt < room.endsAt - 1000) {
      ui.showBig('Endspurt!');
      sound.play('go');
      setTimeout(() => ui.showBig(''), 1400);
    }
    room = next;
    for (const view of next.pilots) {
      const appearance = JSON.stringify([view.look, view.name]);
      const known = pilots.get(view.id);
      if (known?.appearance === appearance) continue;
      known?.figure.dispose();
      const figure = new PilotFigure(view.look, view.name, view.id === pilotId);
      figure.addTo(world.scene);
      const spawn = getSpawn(0, view.place);
      pilots.set(view.id, {
        figure, appearance, samples: known?.samples ?? [],
        pose: known?.pose ?? { position: { ...spawn }, velocity: { x: 0, y: 0, z: 0 }, facing: 0, action: 'move', isGrounded: true, isCheering: false, isDancing: false },
      });
    }
    for (const [id, onScreen] of pilots) {
      if (next.pilots.some((view) => view.id === id)) continue;
      onScreen.figure.dispose();
      pilots.delete(id);
    }
    const own = next.pilots.find((view) => view.id === pilotId);
    if (isNewRun || (!body && own && (next.phase === 'running' || next.phase === 'countdown'))) {
      if (isNewRun) course = createCourseState();
      body = createBody(own?.place ?? 0);
      // After a lost connection the run continues at the last checkpoint.
      body.checkpointIndex = own?.checkpointIndex ?? 0;
      body.position = getSpawn(body.checkpointIndex, body.place);
      input.yaw = 0;
      input.pitch = 0.36;
      leftOver = 0;
      for (const onScreen of pilots.values()) onScreen.samples.length = 0;
    }
    if (next.phase === 'results' && previousPhase === 'running') {
      const arrived = next.pilots.filter((view) => view.finishedAfter !== null).length;
      const hasWon = next.settings.mode === 'squad' ? arrived >= next.goal : own?.finishedAfter !== null;
      sound.play(hasWon ? 'win' : 'lose');
      if (hasWon) effects.addConfetti({ x: 0, y: RAMP_HEIGHT + 1, z: -PODIUM }, 160);
    }
    if (next.phase !== 'countdown' && next.phase !== 'running') {
      body = null;
      ui.showBig('');
    }
    input.setActive(next.phase === 'countdown' || next.phase === 'running');
    ui.showRoom(next, pilotId);
  }

  // -------------------------------------------------------------- Pilots

  function updateOwnPilot(seconds: number, courseTime: number): void {
    const onScreen = pilots.get(pilotId);
    if (!body || !onScreen || !room) return;
    const controls = input.read(seconds);
    const neighbors = [...pilots].filter(([id]) => id !== pilotId && room!.pilots.find((view) => view.id === id)?.isOnline).map(([, other]) => other.pose);
    leftOver = Math.min(leftOver + seconds, 0.25);
    const checkpointBefore = body.checkpointIndex;
    let before = { ...body.position };
    while (leftOver >= STEP) {
      leftOver -= STEP;
      before = { ...body.position };
      stepBody(body, controls, courseTime - leftOver, course, neighbors);
      for (const event of body.events) {
        sound.play(event);
        if (event === 'hit' || event === 'shoved') {
          effects.addImpact(body.position);
          shake = event === 'hit' ? 0.5 : 0.3;
        }
        if (event === 'shove') effects.addShove(body.position, body.facing);
        if (event === 'spring') world.releaseSpring(body.position);
        if (event === 'bump') shake = Math.max(shake, 0.1);
        if (event === 'land' || event === 'jump' || event === 'bounce' || event === 'spring') effects.addDust(body.position, event === 'land' || event === 'spring' ? 9 : 4);
        if (event === 'respawn') before = { ...body.position };
      }
      for (const index of body.touchedCushions) send({ type: 'cushion', index });
    }
    if (body.checkpointIndex > checkpointBefore) {
      sound.play('checkpoint');
      ui.showToast(CHECKPOINTS[body.checkpointIndex]!.name);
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
    pose.isCheering = room.pilots.find((view) => view.id === pilotId)?.finishedAfter !== null;
    pose.isDancing = pose.isCheering;
    const now = performance.now();
    if (now - lastSentAt >= SEND_EVERY && room.phase === 'running') {
      lastSentAt = now;
      send({ type: 'motion', motion: createMotion(body) });
    }
  }

  function updateOtherPilot(onScreen: PilotOnScreen, hasFinished: boolean): void {
    const at = getServerNow() - VIEW_DELAY;
    const { samples, pose } = onScreen;
    while (samples.length > 2 && samples[1]!.at < at) samples.shift();
    const [first, second] = samples;
    if (!first) return;
    const next = second ?? first;
    const span = next.at - first.at;
    const isJump = Math.hypot(next.motion[0] - first.motion[0], next.motion[1] - first.motion[1], next.motion[2] - first.motion[2]) > 6;
    const share = span > 0 ? (isJump ? 1 : clamp((at - first.at) / span, 0, 1.6)) : 0;
    const read = (index: number): number => mix(first.motion[index]!, next.motion[index]!, share);
    pose.position = { x: read(0), y: read(1), z: read(2) };
    pose.velocity = { x: read(3), y: read(4), z: read(5) };
    pose.facing = turnTowards(first.motion[6], next.motion[6], Math.min(1, share));
    const action = ACTIONS[next.motion[7]] ?? 'move';
    if (action !== pose.action && (action === 'tumble' || action === 'stagger')) effects.addImpact(pose.position);
    if (action !== pose.action && action === 'shove') effects.addShove(pose.position, pose.facing);
    pose.action = action;
    pose.isGrounded = next.motion[8] === 1;
    pose.isCheering = hasFinished;
    pose.isDancing = hasFinished;
  }

  /** Before and after a run, everybody stands together for the picture, the own pilot in front. */
  function lineUp(view: RoomView): Vec3 {
    const isResult = view.phase === 'results' || view.phase === 'closed';
    const base = isResult ? { x: 0, y: RAMP_HEIGHT, z: -PODIUM } : { x: 0, y: 0, z: 0.6 };
    const others = view.pilots.filter((pilot) => pilot.id !== pilotId);
    for (const pilot of view.pilots) {
      const onScreen = pilots.get(pilot.id);
      if (!onScreen) continue;
      const index = others.indexOf(pilot);
      const row = index < 0 ? 0 : 1 + Math.floor(index / 4);
      const column = index < 0 ? 0 : [-0.9, 0.9, -2.3, 2.3][index % 4]! * (row % 2 ? 1 : 0.8);
      onScreen.samples.length = 0;
      onScreen.pose = {
        position: { x: base.x + column, y: base.y, z: base.z + row * 1.35 - Math.abs(column) * 0.12 },
        velocity: { x: 0, y: 0, z: 0 },
        facing: column * -0.09,
        action: 'move', isGrounded: true,
        isCheering: isResult && pilot.finishedAfter !== null,
        isDancing: !isResult || pilot.finishedAfter !== null,
      };
    }
    return base;
  }

  // -------------------------------------------------------------- Camera

  function updateCamera(seconds: number, courseTime: number, base: Vec3 | null): void {
    const isPortrait = camera.aspect < 0.8;
    if (base) {
      // The panel covers the left side or, on a phone, the lower part. The group stands in what remains.
      const sway = Math.sin(performance.now() / 4000) * 0.25;
      const distance = isPortrait ? 6.6 : 5.2;
      const shift = isPortrait ? 0 : Math.min(1.9, camera.aspect * 0.95);
      cameraPosition.set(base.x + sway + shift * 0.4, base.y + 1.75, base.z - distance);
      cameraFocus.set(base.x + shift, base.y + (isPortrait ? -0.75 : 1.1), base.z);
      camera.position.copy(cameraPosition);
      camera.lookAt(cameraFocus);
      return;
    }
    const own = pilots.get(pilotId);
    if (!own) return;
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
    const reach = (isPortrait ? 9 : 6.6) + speedView * 0.8;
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

  function resize(): void {
    const { clientWidth, clientHeight } = stage;
    renderer.setPixelRatio(pixelRatio);
    renderer.setSize(clientWidth, clientHeight, false);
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
    if (slowSeconds > 2 && pixelRatio > 0.8) {
      pixelRatio = Math.max(0.8, pixelRatio * 0.8);
      slowSeconds = 0;
      resize();
    }

    // The music of a run follows the start signal, so everybody hears and sees the same beat.
    const isFlying = room?.phase === 'countdown' || room?.phase === 'running';
    const songSeconds = isFlying ? courseTime : time;
    const beat = songSeconds / (STEP_SECONDS * 4) + 1000;
    const isFinale = room?.phase === 'running' && room.endsAt - getServerNow() < 41_000;

    let base: Vec3 | null = null;
    if (room) {
      const isRunning = room.phase === 'countdown' || room.phase === 'running';
      if (isRunning) {
        for (const view of room.pilots) {
          const onScreen = pilots.get(view.id);
          if (onScreen && view.id !== pilotId) updateOtherPilot(onScreen, view.finishedAfter !== null);
        }
        updateOwnPilot(seconds, courseTime);
        showCountdown(courseTime);
        const distances = new Map([...pilots].map(([id, onScreen]) => [id, -onScreen.pose.position.z]));
        ui.showRun(room, (room.endsAt - Math.max(getServerNow(), room.startsAt)) / 1000, distances, distances.get(pilotId) ?? 0, courseTime);
      } else base = lineUp(room);
      for (const view of room.pilots) {
        const onScreen = pilots.get(view.id);
        if (!onScreen) continue;
        onScreen.figure.group.visible = view.isOnline || base !== null;
        onScreen.figure.setLabelVisible(view.id !== pilotId || base !== null);
        onScreen.figure.update(onScreen.pose, seconds, time, beat);
        const { pose } = onScreen;
        if (pose.isGrounded && Math.hypot(pose.velocity.x, pose.velocity.z) > 4.5 && Math.random() < seconds * 7) effects.addDust(pose.position, 1, 0.5);
      }
    }
    updateCamera(seconds, courseTime, base);
    const focus = base ?? pilots.get(pilotId)?.pose.position ?? { x: 0, y: 0, z: 0 };
    world.update(courseTime, course, seconds, time, focus, [...pilots.values()].map((onScreen) => onScreen.pose.position), beat, isFinale || room?.phase === 'results' ? 1 : 0.6);
    world.addWindStreaks(effects, courseTime, seconds, focus);
    effects.update(seconds);
    sound.updateMusic(!isFlying ? 'lounge' : isFinale ? 'finale' : 'run', songSeconds);
    renderer.render(world.scene, camera);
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
  renderer.setAnimationLoop(renderFrame);
  ui.hideLoading();
}

start().catch((error: unknown) => {
  console.error(error);
  const loading = document.querySelector<HTMLElement>('#loading')!;
  loading.style.fontSize = '18px';
  loading.textContent = 'Fly Girls braucht WebGL. Bitte probier es in einem anderen Browser.';
});
