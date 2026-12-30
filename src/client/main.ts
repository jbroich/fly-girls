import '@fontsource-variable/unbounded/wght.css';
import '@fontsource-variable/figtree/wght.css';
import { STEP, canShove, createBody, stepBody } from '../shared/body.ts';
import type { Body } from '../shared/body.ts';
import { applyChange } from '../shared/change.ts';
import { createMotion } from '../shared/flock.ts';
import type { Level, LevelState } from '../shared/level.ts';
import { LEVELS } from '../shared/levels/index.ts';
import { FIRST_DOOR } from '../shared/levels/morning.ts';
import { getCall, getField } from '../shared/levels/signal.ts';
import { getPuffPause } from '../shared/levels/storm.ts';
import { mix } from '../shared/math.ts';
import type { Vec3 } from '../shared/math.ts';
import type { ClientMessage, PilotLook, PilotView, RoomView, ServerMessage } from '../shared/protocol.ts';
import { rankPilots } from '../shared/ranking.ts';
import { isRider } from '../shared/rules/storm.ts';
import { Director, TITLE_ENDS } from './camera.ts';
import { Crew, isStillFlying } from './crew.ts';
import { Effects } from './effects.ts';
import { Input } from './input.ts';
import { openPractice, openServer } from './link.ts';
import type { Link } from './link.ts';
import { playPlace } from './noises.ts';
import { STEP_SECONDS } from './party.ts';
import { Picture } from './picture.ts';
import { isAnybodyPlaying, isFlightDay } from './results.ts';
import { Sound } from './sound.ts';
import './style.css';
import { Ui } from './ui.ts';
import { dimHalos } from './world/place.ts';
import type { Moment } from './world/place.ts';
import { World } from './world/world.ts';

declare const __SOLO__: boolean;

const SEND_EVERY = 50;
/** Numbers in the display do not need to change with every frame. */
const SHOW_FACTS_EVERY = 100;
/** Whoever has arrived or fallen off first sees that, and only then the others. */
const OWN_END_SECONDS = 2.2;
/** So long the camera stays with somebody who has arrived or fallen off. */
const OTHER_END_SECONDS = 1.3;
const PROFILE_KEY = 'fly-girls-profile';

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
  const input = new Input(stage);
  const director = new Director(input);
  const world = new World(picture.renderer);
  picture.prepare(world.scene, director.camera);
  const effects = new Effects(world.scene);
  const crew = new Crew(world.scene, effects);
  const sound = new Sound();
  sound.isMuted = profile.isMuted;

  let link: Link | null = null;
  let room: RoomView | null = null;
  let pilotId = 0;
  /** Only exists while the own pilot is flying. */
  let body: Body | null = null;
  let level: Level = LEVELS.morning;
  let state: LevelState = level.createState(1, 2);
  /** The level as it looks when nobody plays in it. */
  let calmState: LevelState = state;
  let puffedAt = -100;
  let wasPuffHeld = false;
  let wasShoveReady = true;
  let heardUntil = 0;
  let clockOffset = 0;
  let bestDelay = Infinity;
  let leftOver = 0;
  let lastSentAt = 0;
  let lastFactsAt = 0;
  let lastCount = '';
  /** Whom the camera follows while the own pilot does not fly, and since when that one has stopped as well. */
  let watchedId = 0;
  let watchedStoppedAt = 0;
  let ownStoppedAt = 0;

  const getServerNow = (): number => performance.now() + clockOffset;
  const isInRound = (): boolean => room?.phase === 'countdown' || room?.phase === 'running';
  /** Between the rounds the time is far before any start signal. */
  const getCourseTime = (): number => (room && isInRound() ? (getServerNow() - room.startsAt) / 1000 : performance.now() / 1000 - 10_000);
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
    switchPilot,
  }, input.isTouch);
  input.onSwitch = switchPilot;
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
        Object.assign(state, message.state);
        if (profile.look) send({ type: 'profile', name: profile.name, look: profile.look });
        for (let count = 0; count < 5; count++) setTimeout(() => send({ type: 'ping', sentAt: performance.now() }), count * 250);
        break;
      case 'change':
        if (room) showRoom(applyChange(room, message.change));
        break;
      case 'motions':
        crew.addMotions(message.now, message.motions);
        break;
      case 'touch':
        state.touches[message.index] = message.courseTime;
        break;
      case 'state':
        Object.assign(state, message.change);
        break;
      case 'news':
        showNews(message.about, message.pilotId, message.rank);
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

  function showForAMoment(text: string, milliseconds = 1600): void {
    ui.showBig(text);
    setTimeout(() => ui.showBig(''), milliseconds);
  }

  /** With a hundred pilots, only news about people are worth a line. */
  function showNews(about: 'finish' | 'out', id: number, rank: number): void {
    const isOwn = id === pilotId;
    const view = findView(id);
    const position = crew.getPose(id)?.position;
    if (about === 'finish') {
      const eye = director.camera.position;
      const isNear = position !== undefined && Math.hypot(position.x - eye.x, position.z - eye.z) < 40;
      if (position && (isOwn || isNear)) effects.addConfetti(position, isOwn ? 130 : 16);
      if (view && !isOwn && !view.isBot) ui.showToast(`${view.name} ist im Ziel`);
      if (!isOwn) return;
      sound.play('finish');
      showForAMoment(rank === 1 ? 'Erste!' : 'Geschafft!');
    } else {
      // Whoever falls in the last moment still gets further if the others have fallen before her.
      const isThrough = room !== null && rank <= room.quota;
      if (view && !isOwn && !view.isBot && !isThrough) ui.showToast(`${view.name} ist raus`);
      if (!isOwn) return;
      sound.play(isThrough ? 'finish' : 'out');
      showForAMoment(isThrough ? 'Gerade so!' : 'Raus!');
    }
  }

  function showRoom(next: RoomView): void {
    const previous = room;
    const isNewRound = !previous || previous.startsAt !== next.startsAt || previous.level !== next.level;
    const isRound = next.phase === 'countdown' || next.phase === 'running';
    const ownBefore = findView(pilotId);
    if (previous && !isNewRound && next.phase === 'running' && level.course && next.endsAt < previous.endsAt - 1000 && next.endsAt - getServerNow() > 5000 && ownBefore && isStillFlying(ownBefore)) {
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
      ownStoppedAt = watchedStoppedAt = 0;
      watchedId = 0;
    }
    world.show(level.id);
    world.showSteps(next.phase === 'results' || next.phase === 'closed');
    crew.show(next.pilots, pilotId);
    const own = findView(pilotId);
    if (isRound && isNewRound) {
      crew.startRound(next.pilots, level, state);
      input.isArena = level.course === null;
      input.yaw = own ? level.getFacing(own.place, state) : 0;
      input.pitch = input.isArena ? 0.56 : 0.36;
      if (own && !own.isIn) ownStoppedAt = -Infinity;
    }
    if (own && isRound) {
      if (!isStillFlying(own)) {
        if (body) ownStoppedAt = performance.now();
        body = null;
      } else if (isNewRound || !body) {
        body = createBody(level, state, own.place);
        // After a lost connection the round continues at the last checkpoint.
        body.checkpointIndex = own.checkpointIndex;
        body.position = { ...level.getSpawn(own.checkpointIndex, own.place, state) };
        leftOver = 0;
      }
    }
    if (next.phase === 'results' && previous?.phase === 'running' && own) {
      // Whoever only watched has nothing to be happy or sad about.
      if (own.isIn) sound.play('win');
      else if (ownBefore?.isIn) sound.play('lose');
      const { x, y, z } = world.place.podium;
      effects.addConfetti({ x, y: y + 1, z }, 160);
    }
    if (!isRound) {
      body = null;
      ui.showBig('');
      if (previous?.phase !== next.phase || next.phase === 'lobby') prepareNextLevel(next);
    }
    input.setActive(isRound, isRound && isWatching());
    ui.showRoom(next, pilotId);
  }

  /** Builds what comes next while nobody has to react, because it takes a moment. */
  function prepareNextLevel({ phase, settings, levels, round, isDayOver }: RoomView): void {
    const next = phase === 'results' && !isDayOver ? levels[round + 1] : settings.plan === 'day' ? 'morning' : settings.plan;
    if (next) setTimeout(() => !isInRound() && world.warmUp(next, director.camera), 1200);
  }

  // -------------------------------------------------------------- The own pilot

  const isRiding = (): boolean => {
    const own = findView(pilotId);
    return level.id === 'storm' && own !== undefined && isRider(own);
  };
  const isWatching = (): boolean => body === null && !isRiding();

  function updateOwnPilot(seconds: number, courseTime: number): void {
    const controls = input.read(seconds);
    if (isRiding()) {
      const isHeld = controls.jump || controls.shove || controls.dive;
      if (isHeld && !wasPuffHeld && getPuffWait(courseTime) === 0) {
        puffedAt = courseTime;
        send({ type: 'puff' });
        sound.play('puff');
      }
      wasPuffHeld = isHeld;
      return;
    }
    wasPuffHeld = true;
    const pose = crew.getPose(pilotId);
    if (!body || !pose || !room) return;
    const neighbors = crew.findNeighbors(room.pilots, body.position);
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
          director.shakeBy(event === 'hit' ? 0.5 : 0.3);
        }
        if (event === 'shove') effects.addShove(body.position, body.facing);
        if (event === 'spring') world.place.releaseSpring(body.position);
        if (event === 'bump') director.shakeBy(0.1);
        if (event === 'land' || event === 'jump' || event === 'bounce' || event === 'spring') effects.addDust(body.position, event === 'land' || event === 'spring' ? 9 : 4);
        if (event === 'respawn') before = { ...body.position };
      }
      for (const index of body.touched) {
        send({ type: 'touch', index });
        if (level.id !== 'morning' || index < FIRST_DOOR) continue;
        sound.play('door');
        director.shakeBy(0.25);
      }
    }
    if (body.checkpointIndex > checkpointBefore) {
      sound.play('checkpoint');
      ui.showToast(level.checkpoints[body.checkpointIndex]!.name);
      for (const side of [-7, 7]) effects.addConfetti({ x: side, y: body.position.y, z: body.position.z - 2 }, 35);
    }
    const isShoveReady = canShove(body, courseTime);
    if (isShoveReady && !wasShoveReady && courseTime > 4) sound.play('ready');
    wasShoveReady = isShoveReady;
    // Between two steps of the simulation, so that fast screens show even movements.
    const share = leftOver / STEP;
    pose.position = { x: mix(before.x, body.position.x, share), y: mix(before.y, body.position.y, share), z: mix(before.z, body.position.z, share) };
    pose.velocity = body.velocity;
    pose.facing = body.facing;
    pose.action = body.action;
    pose.isGrounded = body.isGrounded;
    sendMotion(body);
  }

  function sendMotion(moved: Body): void {
    const now = performance.now();
    if (now - lastSentAt < SEND_EVERY || room?.phase !== 'running') return;
    lastSentAt = now;
    send({ type: 'motion', motion: createMotion(moved) });
  }

  function getPuffWait(courseTime: number): number {
    return Math.max(0, puffedAt + getPuffPause(room!.pilots.filter(isRider).length) - courseTime);
  }

  // -------------------------------------------------------------- Watching others

  /** People come first, then in the order of the race or of their places. */
  function findWatchable({ pilots }: RoomView): PilotView[] {
    const getOrder = (view: PilotView): number => (view.isBot ? 1000 : 0) + (level.course ? (crew.getPose(view.id)?.position.z ?? 0) : view.place);
    return pilots.filter((view) => view.id !== pilotId && isStillFlying(view)).sort((first, second) => getOrder(first) - getOrder(second));
  }

  function switchPilot(direction: 1 | -1): void {
    if (!room || !isInRound() || !isWatching()) return;
    const watchable = findWatchable(room);
    if (watchable.length === 0) return;
    const index = watchable.findIndex((view) => view.id === watchedId);
    watchedId = watchable[(Math.max(index, direction > 0 ? -1 : 0) + direction + watchable.length) % watchable.length]!.id;
    watchedStoppedAt = 0;
    ownStoppedAt = -Infinity;
    sound.play('switch');
  }

  /** The pilot the camera follows: the own one as long as she flies and a moment longer. */
  function chooseWatched(view: RoomView): number {
    const now = performance.now();
    if (body || now - ownStoppedAt < OWN_END_SECONDS * 1000) return pilotId;
    const watched = findView(watchedId);
    if (watched && isStillFlying(watched)) return watchedId;
    if (watched && watchedStoppedAt === 0) watchedStoppedAt = now;
    if (watched && now - watchedStoppedAt < OTHER_END_SECONDS * 1000) return watchedId;
    const next = findWatchable(view)[0];
    if (next) watchedId = next.id;
    watchedStoppedAt = 0;
    return watchedId || pilotId;
  }

  function updateCamera(view: RoomView, seconds: number, courseTime: number): Vec3 {
    const id = isRiding() ? pilotId : chooseWatched(view);
    const pose = crew.getPose(id) ?? crew.getPose(pilotId)!;
    if (courseTime < TITLE_ENDS) director.showPlace(level, courseTime, pose.position);
    else if (isRiding()) director.showRider(pose, seconds);
    else {
      if (!body) input.easeYaw(level.course ? 0 : Math.atan2(pose.position.x, pose.position.z), seconds);
      director.follow(pose, world.place, seconds, body === null, courseTime < -2.2);
    }
    return pose.position;
  }

  function resize(): void {
    const { clientWidth, clientHeight } = stage;
    picture.resize(clientWidth, clientHeight);
    director.resize(clientWidth, clientHeight);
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
      crew.simplify();
      if (!picture.hasGlow()) dimHalos();
      slowSeconds = 0;
    }
    if (!room) return;

    // The music of a round follows the start signal, so everybody hears and sees the same beat.
    const isFlying = isInRound();
    const songSeconds = isFlying ? courseTime : time;
    const beat = songSeconds / (STEP_SECONDS * 4) + 1000;
    const secondsLeft = (room.endsAt - Math.max(getServerNow(), room.startsAt)) / 1000;
    const isLastGame = isFlightDay(room) && room.round === room.levels.length - 1;
    const isFinale = room.phase === 'running' && (isLastGame || (level.course !== null && secondsLeft < 26));

    let focus: Vec3;
    if (isFlying) {
      crew.moveInRound({ room, level, state, courseTime, serverNow: getServerNow() });
      updateOwnPilot(seconds, courseTime);
      showCountdown(courseTime);
      focus = updateCamera(room, seconds, courseTime);
      if (courseTime > 0) {
        if (courseTime > heardUntil) playPlace({ level, state, from: heardUntil, to: courseTime, focus, sound, shakeBy: (strength) => director.shakeBy(strength) });
        heardUntil = Math.max(heardUntil, courseTime);
      }
      if (now - lastFactsAt > SHOW_FACTS_EVERY) {
        lastFactsAt = now;
        showFacts(room, courseTime, secondsLeft);
      }
      ui.showShove(body, courseTime);
    } else {
      const isLobby = room.phase === 'lobby';
      focus = isLobby ? crew.lineUp(room) : crew.lineUpWinners(room, world.place, calmState);
      director.showGroup(focus, !isLobby);
      if (room.nextAt !== null) ui.showBreak(room, (room.nextAt - getServerNow()) / 1000);
    }
    ui.showTitle(room, isFlying && courseTime < TITLE_ENDS);
    crew.draw(room.pilots, director.camera, seconds, time, beat, !isFlying);
    const moment: Moment = {
      courseTime, seconds, time, beat, effects, focus, eye: director.camera.position, ownId: pilotId,
      state: isFlying ? state : calmState,
      excitement: isFinale || room.phase === 'results' ? 1 : 0.6,
      poses: crew.getDrawnPoses(),
    };
    world.update(moment);
    effects.update(seconds);
    sound.updateMusic(!isFlying ? 'lounge' : isFinale ? 'finale' : 'run', songSeconds);
    picture.render(world.scene, director.camera, seconds);
  }

  function showFacts(view: RoomView, courseTime: number, secondsLeft: number): void {
    const flying = view.pilots.filter((pilot) => pilot.isIn);
    const standings = flying.map((pilot) => ({ view: pilot, distance: pilot.finishedAfter === null ? -(crew.getPose(pilot.id)?.position.z ?? 0) : 1000 }));
    const call = level.id === 'signal' && courseTime > 0 ? getCall(courseTime) : null;
    const watchable = isWatching() ? findWatchable(view) : [];
    ui.showRun(view, {
      secondsLeft, courseTime, standings,
      place: body && level.course && courseTime > 0 ? (rankPilots(true, standings).get(pilotId) ?? null) : null,
      ownDistance: body ? -body.position.z : null,
      puffWait: isRiding() ? getPuffWait(courseTime) : null,
      sign: call && courseTime > call.calledAt && courseTime < call.backAt ? getField(call, state).called : null,
      watching: isWatching() ? { name: chooseWatched(view) === pilotId ? null : (findView(watchedId)?.name ?? null), hasMore: watchable.length > 1 } : null,
      canStartOver: !isAnybodyPlaying(view) && (findView(pilotId)?.isHost ?? false),
    });
    document.body.classList.toggle('riding', isRiding());
  }

  // -------------------------------------------------------------- Start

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
