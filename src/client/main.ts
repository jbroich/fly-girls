import '@fontsource-variable/unbounded/wght.css';
import '@fontsource-variable/figtree/wght.css';
import { STEP, canShove, createBody, getShoveWait, stepBody } from '../shared/body.ts';
import type { Body } from '../shared/body.ts';
import { applyChange } from '../shared/change.ts';
import { createMotion } from '../shared/flock.ts';
import type { Goal, Level, LevelState } from '../shared/level.ts';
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
import { Conductor, getBeat } from './conductor.ts';
import { Crew, isStillFlying } from './crew.ts';
import { Effects } from './effects.ts';
import { Feedback } from './feedback.ts';
import { FullScreen, createDisplay, isMeantForGame } from './fullscreen.ts';
import { Input } from './input.ts';
import { openPractice, openServer } from './link.ts';
import type { Link } from './link.ts';
import { playPlace } from './noises.ts';
import { Picture } from './picture.ts';
import { isAnybodyPlaying, isFlightDay } from './results.ts';
import { Sound } from './sound.ts';
import './style.css';
import { Break, CURTAIN_SECONDS } from './ui/break.ts';
import { Ceremony } from './ui/ceremony.ts';
import { Hud } from './ui/hud.ts';
import { Menu } from './ui/menu.ts';
import type { Moment } from './world/place.ts';
import { World } from './world/world.ts';
import { Words } from './words.ts';

declare const __SOLO__: boolean;

const SEND_EVERY = 50;
/** Numbers in the display do not need to change with every frame. */
const SHOW_FACTS_EVERY = 100;
/** Whoever has arrived or fallen off first sees that, and only then the others. */
const OWN_END_SECONDS = 2.2;
/** So long the camera stays with somebody who has arrived or fallen off. */
const OTHER_END_SECONDS = 1.3;
/** After a round everybody dances for a moment, then the curtain closes. */
const CHEER_SECONDS = 2.5;
/** The last seconds of a clock that somebody runs against, when the music gets faster. */
const HURRY_SECONDS: Record<Goal, number> = { arrive: 25, rings: 20, scarf: 15, stay: 0, alarm: 0, last: 0 };
/** What the end means for whoever did not make it, but has not fallen either. */
const MISSED: Record<Goal, string> = { arrive: 'Zu spät!', rings: 'Zu wenig Ringe!', scarf: 'Kein Schal!', stay: 'Raus!', alarm: 'Raus!', last: 'Raus!' };
/** This part of every frame may go into preparing the next level, and at least so many milliseconds. */
const WARM_UP = { share: 0.35, least: 7 };
/** From here on a fall is over, and the camera stays above. */
const FALL_VIEW = 6;
const LAST_TICKS = 5;
const PROFILE_KEY = 'fly-girls-profile';

interface Profile {
  name: string;
  look: PilotLook | null;
  isMuted: boolean;
  /** Whether she has turned full screen off. */
  isWindowed: boolean;
}

function loadProfile(): Profile {
  try {
    const saved = JSON.parse(localStorage.getItem(PROFILE_KEY) ?? '{}') as Partial<Profile>;
    return { name: saved.name ?? '', look: saved.look ?? null, isMuted: saved.isMuted ?? false, isWindowed: saved.isWindowed ?? false };
  } catch {
    return { name: '', look: null, isMuted: false, isWindowed: false };
  }
}

const profile = loadProfile();

/**
 * What the picture shows. One leads to the next without anybody pressing a button: flight, cheer, curtain,
 * and the next flight. After the last round there is a ceremony, and from there the way back to the menu.
 */
type Scene = 'menu' | 'flight' | 'cheer' | 'curtain' | 'ceremony';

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
  const conductor = new Conductor();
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
  let scene: Scene | null = null;
  let sceneStartedAt = 0;
  /** Whether she has gone from the ceremony to the menu. */
  let isAtHangar = false;
  let lastSecondsLeft = Infinity;
  /** What is left to do until the next level can be shown without stuttering. */
  let warmUp: Generator<void> | null = null;
  let warmUpTimer = 0;

  const getServerNow = (): number => performance.now() + clockOffset;
  const isInRound = (): boolean => room?.phase === 'countdown' || room?.phase === 'running';
  /** Between the rounds the time is far before any start signal. */
  const getCourseTime = (): number => {
    if (room && isInRound()) return (getServerNow() - room.startsAt) / 1000;
    // While everybody cheers, the place comes to rest.
    if (room && scene === 'cheer') return (room.endsAt - room.startsAt) / 1000 + 0.4 * (1 - Math.exp(-3 * getSecondsSinceEnd(room)));
    return performance.now() / 1000 - 10_000;
  };
  const getSecondsSinceEnd = (view: RoomView): number => Math.max(0, (getServerNow() - view.endsAt) / 1000);

  function findScene(view: RoomView): Scene {
    if (view.phase === 'lobby') return 'menu';
    if (isInRound()) return 'flight';
    if (view.phase === 'closed') return 'ceremony';
    if (getSecondsSinceEnd(view) < CHEER_SECONDS + CURTAIN_SECONDS && (scene === 'flight' || scene === 'cheer')) return 'cheer';
    if (!view.isDayOver) return 'curtain';
    return isAtHangar ? 'menu' : 'ceremony';
  }
  const findView = (id: number): PilotView | undefined => room?.pilots.find((view) => view.id === id);

  const fullScreen = new FullScreen(createDisplay(document), profile.isWindowed, (isWindowed) => {
    profile.isWindowed = isWindowed;
    saveProfile();
  });
  const send = (message: ClientMessage): void => {
    if (message.type === 'start') fullScreen.forgetLeaving();
    link?.send(message);
  };
  const click = (): void => {
    sound.unlock();
    sound.play('click');
  };
  const menu = new Menu({
    send,
    changeProfile(name, look) {
      profile.name = name;
      profile.look = look;
      saveProfile();
      send({ type: 'profile', name, look });
    },
    click,
    toggleMute() {
      sound.unlock();
      sound.setMuted(!sound.isMuted);
      profile.isMuted = sound.isMuted;
      saveProfile();
      return sound.isMuted;
    },
    toggleFullScreen: () => void fullScreen.toggle(),
  }, input.isTouch);
  const hud = new Hud({
    switchPilot,
    startOver() {
      click();
      send({ type: 'start' });
    },
  }, input.isTouch);
  const words = new Words(world.scene);
  const feedback = new Feedback({ effects, words, sound, director, input, flash: (strength) => hud.flash(strength) });
  crew.onAction = (pose) => feedback.notice(pose, body, crew.getPose(watchedId || pilotId)?.position ?? pose.position);
  const curtain = new Break();
  const ceremony = new Ceremony({ send, click, openHangar: () => (isAtHangar = true) });
  input.onSwitch = switchPilot;
  menu.showMuted(sound.isMuted);
  for (const name of ['pointerdown', 'keydown'] as const) addEventListener(name, () => sound.unlock());
  connectFullScreen();
  // Like at an arcade machine: one key and off it goes.
  addEventListener('keydown', ({ key, repeat }) => {
    if (key !== 'Enter' || repeat || document.activeElement !== document.body) return;
    const selector = scene === 'menu' ? '#start' : scene === 'ceremony' ? '#again' : null;
    const button = selector && document.querySelector<HTMLButtonElement>(selector);
    if (button && !button.hidden) button.click();
  });

  /** Everything somebody presses may bring the game into full screen, except for what is in the way of it. */
  function connectFullScreen(): void {
    const isOwnMatter = ({ target }: Event): boolean => target instanceof HTMLInputElement || (target instanceof Element && target.closest('#fullscreen, a') !== null);
    // A finger only counts when it is lifted again.
    for (const name of ['pointerup', 'click'] as const) addEventListener(name, (event) => isOwnMatter(event) || fullScreen.enterByItself());
    addEventListener('keydown', (event) => {
      if (!isOwnMatter(event) && isMeantForGame(event)) fullScreen.enterByItself();
    });
    document.addEventListener('fullscreenchange', () => {
      fullScreen.noticeChange();
      menu.showFullScreen(document.fullscreenElement !== null);
    });
    document.addEventListener('visibilitychange', () => document.hidden || fullScreen.forgetLeaving());
  }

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

  let bigTimer = 0;
  function showForAMoment(text: string, milliseconds = 1600, line?: string): void {
    hud.showBig(text, line);
    clearTimeout(bigTimer);
    bigTimer = window.setTimeout(() => hud.showBig(''), milliseconds);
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
      if (view && !isOwn && !view.isBot) hud.showToast(level.goal === 'rings' ? `${view.name} hat alle Ringe` : `${view.name} ist im Ziel`);
      if (!isOwn) return;
      sound.play('finish');
      showForAMoment(rank === 1 ? 'Erste!' : 'Geschafft!');
    } else {
      // Whoever falls in the last moment still gets further if the others have fallen before her.
      const isThrough = room !== null && rank <= room.reserve;
      if (view && !isOwn && !view.isBot && !isThrough) hud.showToast(`${view.name} ist raus`);
      if (level.goal === 'alarm' && position) {
        effects.addImpact(position, isOwn ? 40 : 18);
        effects.addDust(position, 10, 1.6);
        feedback.say('ringing', position);
      }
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
    room = next;
    level = LEVELS[next.phase === 'lobby' ? 'morning' : next.level];
    if (isNewRound) {
      state = level.createState(next.seed, next.groupSize);
      lastSecondsLeft = Infinity;
      puffedAt = -100;
      heardUntil = 0;
      ownStoppedAt = watchedStoppedAt = 0;
      watchedId = 0;
    }
    crew.show(next.pilots, pilotId);
    const own = findView(pilotId);
    if (isRound && isNewRound) {
      crew.startRound(next.pilots, level, state);
      input.isArena = level.course === null;
      input.yaw = own ? level.getFacing(own.place, state) : 0;
      input.pitch = level.viewPitch;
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
    if (!isRound) body = null;
    if (own && ownBefore && !isNewRound && next.phase === 'running') showScore(own, ownBefore.score);
    if (next.phase === 'results' && previous?.phase === 'running' && own) showEnd(next, own, ownBefore?.isIn ?? false);
    input.setActive(isRound, isRound && isWatching());
    updateScene(next);
    showPage(next);
    if (scene === 'menu' && previous?.firstLevel !== next.firstLevel) prepareNextLevel(next);
  }

  /** A ring more, or a scarf or an alarm clock that has changed its owner. */
  function showScore(own: PilotView, before: number): void {
    if (own.score === before) return;
    const position = crew.getPose(pilotId)?.position;
    if (level.goal === 'alarm') return showClock(own, position);
    if (own.score < before) {
      sound.play('robbed');
      director.shakeBy(0.35);
      return showForAMoment('Schal weg!', 900);
    }
    if (level.goal === 'scarf') {
      if (position) effects.addConfetti(position, 40);
      sound.play('scarf');
      return showForAMoment('Schal!', 900);
    }
    if (position) feedback.gain(own.score - before, own.score, position);
  }

  function showClock({ score, outAfter }: PilotView, position: Vec3 | undefined): void {
    // When it rings, that is news enough.
    if (outAfter !== null || !position) return;
    if (score === 0) {
      feedback.say('away', position);
      effects.addConfetti(position, 40);
      sound.play('scarf');
      return showForAMoment('Weg damit!', 900);
    }
    feedback.say('hot', position);
    sound.play('robbed');
    director.shakeBy(0.4);
    hud.flash(0.7);
    input.rumble(0.8, 160);
    showForAMoment('Wecker!', 1300);
  }

  /** What the end of a round means for the own pilot, right where she is. */
  function showEnd(view: RoomView, own: PilotView, hasFlown: boolean): void {
    const remaining = view.pilots.filter((pilot) => pilot.isIn).length;
    const line = view.isDayOver ? '' : `${remaining} fliegen weiter`;
    // Whoever has fallen or arrived already knows it.
    const isNews = own.finishedAfter === null && own.outAfter === null;
    if (!hasFlown) return showForAMoment('Ende!', CHEER_SECONDS * 1000, line);
    sound.play(own.isIn ? 'win' : 'lose');
    const hasWon = view.isDayOver && (isFlightDay(view) || level.goal === 'last') && own.rank === 1;
    showForAMoment(hasWon ? 'Sieg!' : !isNews ? 'Ende!' : own.isIn ? 'Weiter!' : MISSED[level.goal], CHEER_SECONDS * 1000, line);
    const position = crew.getPose(pilotId)?.position;
    if (own.isIn && position) effects.addConfetti({ ...position, y: position.y + 1 }, 160);
  }

  // -------------------------------------------------------------- Scenes

  function showPage(view: RoomView): void {
    hud.show(pilotId, scene === 'flight');
    menu.show(view, pilotId, scene === 'menu');
    ceremony.show(view, pilotId, scene === 'ceremony');
    // During a flight, the place beside the clock is needed for other things.
    document.querySelector<HTMLElement>('#fullscreen')!.hidden = !fullScreen.isAvailable || (scene !== 'menu' && scene !== 'ceremony');
  }

  function updateScene(view: RoomView): void {
    const next = findScene(view);
    if (next === scene) return;
    const previous = scene;
    scene = next;
    sceneStartedAt = performance.now();
    if (next !== 'cheer') hud.showBig('');
    world.showSteps(next === 'ceremony');
    switch (next) {
      case 'flight':
        isAtHangar = false;
        world.show(level.id);
        if (previous) curtain.open();
        break;
      case 'cheer':
        break;
      case 'curtain':
        closeCurtain();
        curtain.showBoard(view, pilotId);
        break;
      default: {
        const shown = next === 'menu' ? LEVELS.morning : level;
        calmState = shown.createState(view.seed, view.groupSize);
        world.show(shown.id);
        if (previous) curtain.open();
      }
    }
    showPage(view);
    prepareNextLevel(view);
  }

  function closeCurtain(): void {
    if (curtain.close()) sound.play('puff');
  }

  /** Builds what comes next while nobody has to react, because it takes a moment. */
  function prepareNextLevel({ levels, round, firstLevel }: RoomView): void {
    const next = scene === 'curtain' ? (levels[round + 1] ?? firstLevel) : firstLevel;
    if (scene !== 'curtain' && scene !== 'menu' && scene !== 'ceremony') return;
    const preparedFor = scene;
    // First the picture that was just opened or closed has to move without stuttering.
    clearTimeout(warmUpTimer);
    warmUpTimer = window.setTimeout(() => {
      if (scene !== preparedFor) return;
      warmUp = world.warmUp(next, () => picture.renderHidden(world.scene, world.hiddenCamera));
    }, 700);
  }

  /** A little in every frame, so that nothing has to be loaded while the camera flies around the place. */
  function continueWarmUp(seconds: number): void {
    const until = performance.now() + Math.max(WARM_UP.least, seconds * 1000 * WARM_UP.share);
    while (warmUp && performance.now() < until) if (warmUp.next().done) warmUp = null;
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
    body.pace = level.getPace?.(findView(pilotId)?.score ?? 0) ?? 1;
    let before = { ...body.position };
    while (leftOver >= STEP) {
      leftOver -= STEP;
      before = { ...body.position };
      stepBody(level, body, controls, courseTime - leftOver, state, neighbors);
      for (const event of body.events) {
        feedback.feel(event, body);
        if (event === 'spring') world.place.releaseSpring(body.position);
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
      hud.showToast(level.checkpoints[body.checkpointIndex]!.name);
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
    if (isRiding() && courseTime > TITLE_ENDS) director.showRider(pose, seconds);
    else {
      if (!body) input.easeYaw(level.course ? 0 : Math.atan2(pose.position.x, pose.position.z), seconds);
      const following = { isWatching: body === null, lowest: level.getFallHeight(courseTime, 0) + FALL_VIEW };
      if (courseTime < 0) director.showStart(pose, world.place, courseTime, seconds, following);
      else director.follow(pose, world.place, seconds, following);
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
    if (lastCount !== '' || count !== '') hud.showBig(count);
    if (count) sound.play(count === 'Flieg!' ? 'go' : 'tick');
    lastCount = count;
  }

  /** The level changes in the middle of the round. */
  function callOut(from: number, to: number): void {
    const call = level.calls?.find(({ at }) => at > from && at <= to);
    if (!call) return;
    showForAMoment(call.text, 1500, call.line);
    sound.play('siren');
    director.shakeBy(0.3);
    input.rumble(0.5, 220);
  }

  /** The last seconds count down, and a clock to run against calls for a final sprint. */
  function showLastSeconds(secondsLeft: number): void {
    const isCrossing = (seconds: number): boolean => lastSecondsLeft > seconds && secondsLeft <= seconds;
    const own = findView(pilotId);
    if (room?.phase === 'running' && level.goal !== 'last') {
      if (isCrossing(HURRY_SECONDS[level.goal]) && HURRY_SECONDS[level.goal] > 0 && own && isStillFlying(own)) {
        showForAMoment('Endspurt!', 1400);
        sound.play('go');
      }
      for (let tick = 1; tick <= LAST_TICKS; tick++) if (isCrossing(tick)) sound.play('tick');
    }
    lastSecondsLeft = secondsLeft;
  }

  function showShove(courseTime: number, time: number): void {
    hud.showShove(body, courseTime);
    crew.showReadiness(body ? getShoveWait(body, courseTime).share : 1, time);
  }

  /** Everything that is not a flight: where everybody stands and what the camera looks at. */
  function showScene(view: RoomView, seconds: number, courseTime: number): Vec3 {
    const sceneSeconds = (performance.now() - sceneStartedAt) / 1000;
    if (scene === 'cheer') {
      const sinceEnd = getSecondsSinceEnd(view);
      crew.celebrate({ room: view, level, state, courseTime, serverNow: getServerNow() }, sinceEnd, director.camera.position);
      if (sinceEnd > CHEER_SECONDS) closeCurtain();
      const own = findView(pilotId);
      // Whoever is out sees the one who has won, or the one she has been watching.
      const other = level.goal === 'last' ? view.pilots.find(({ rank }) => rank === 1) : findView(watchedId);
      const watched = own && own.place < view.groupSize && own.outAfter === null ? own : other;
      const pose = watched?.outAfter === null ? crew.getPose(watched.id) : undefined;
      const { finishDistance, getHeight } = level.course ?? { finishDistance: 0, getHeight: () => 0 };
      const focus = pose?.position ?? { x: 0, y: getHeight(finishDistance), z: -finishDistance };
      director.showCheer(level, focus, sinceEnd, pose !== undefined);
      return focus;
    }
    if (scene === 'curtain') {
      curtain.update(sceneSeconds);
      crew.hideAll();
      director.showPlace(LEVELS[view.levels[view.round + 1] ?? view.firstLevel], -10);
      return { x: 0, y: 0, z: 0 };
    }
    if (scene === 'menu') {
      const focus = crew.lineUp(view);
      director.showMenu(focus);
      return focus;
    }
    const focus = crew.lineUpWinners(view, world.place, calmState);
    director.showWinners(focus, sceneSeconds);
    if (Math.random() < seconds * 1.6) effects.addConfetti({ x: focus.x + (Math.random() - 0.5) * 8, y: focus.y + 3.4, z: focus.z + 0.5 }, 45);
    return focus;
  }

  function renderFrame(): void {
    if (room) updateScene(room);
    const now = performance.now();
    const seconds = Math.min(0.1, (now - lastFrameAt) / 1000);
    lastFrameAt = now;
    const time = now / 1000;
    const courseTime = getCourseTime();

    // A slow device gets a coarser picture instead of a stuttering one.
    // Loading and the change of a scene say nothing about how fast it is.
    if (warmUp || now - sceneStartedAt < 1000) slowSeconds = 0;
    slowSeconds = seconds > 1 / 38 ? slowSeconds + seconds : Math.max(0, slowSeconds - seconds * 2);
    if (slowSeconds > 2) {
      picture.simplify();
      crew.simplify();
      slowSeconds = 0;
    }
    if (!room) return;

    const isFlying = isInRound();
    const secondsLeft = (room.endsAt - Math.max(getServerNow(), room.startsAt)) / 1000;
    const isLastGame = isFlightDay(room) && room.round === room.levels.length - 1;
    const isFinale = room.phase === 'running' && (isLastGame || secondsLeft < HURRY_SECONDS[level.goal] + 1);
    const cue = conductor.findCue({ isFlying, round: room.round, isLastOneWinning: level.goal === 'last', isHurried: isFinale, courseTime, time });
    const beat = getBeat(cue);

    let focus: Vec3;
    if (isFlying) {
      crew.moveInRound({ room, level, state, courseTime, serverNow: getServerNow() });
      updateOwnPilot(seconds, courseTime);
      showCountdown(courseTime);
      focus = updateCamera(room, seconds, courseTime);
      if (courseTime > 0) {
        if (courseTime > heardUntil) callOut(heardUntil, courseTime);
        if (courseTime > heardUntil) playPlace({ level, state, from: heardUntil, to: courseTime, focus, sound, shakeBy: (strength) => director.shakeBy(strength) });
        heardUntil = Math.max(heardUntil, courseTime);
      }
      if (now - lastFactsAt > SHOW_FACTS_EVERY) {
        lastFactsAt = now;
        showFacts(room, courseTime, secondsLeft);
      }
      showLastSeconds(secondsLeft);
      showShove(courseTime, time);
    } else focus = showScene(room, seconds, courseTime);
    hud.showTitle(room, isFlying && courseTime < TITLE_ENDS);
    crew.draw(room.pilots, director.camera, seconds, time, beat, scene === 'menu' ? 'menu' : scene === 'ceremony' ? 'ceremony' : 'flight');
    const moment: Moment = {
      courseTime, seconds, time, beat, effects, focus, eye: director.camera.position, ownId: pilotId,
      state: isFlying || scene === 'cheer' ? state : calmState,
      excitement: isFinale || scene === 'cheer' || scene === 'ceremony' ? 1 : 0.6,
      poses: crew.getDrawnPoses(),
      scores: new Map(room.pilots.map(({ id, score }) => [id, score])),
    };
    continueWarmUp(seconds);
    world.update(moment);
    effects.showDizzy(findDizzy(focus), time);
    effects.update(seconds);
    words.update(seconds, director.camera.position);
    sound.updateMusic(cue);
    picture.render(seconds);
  }

  /** Where the heads of those are who lie on the floor, or are about to. */
  function findDizzy(focus: Vec3): Vec3[] {
    if (!isInRound()) return [];
    return [...crew.getDrawnPoses().values()]
      .filter(({ action, position }) => action === 'tumble' && Math.hypot(position.x - focus.x, position.z - focus.z) < 22)
      .map(({ position: { x, y, z } }) => ({ x, y: y + 1.75, z }));
  }

  function showFacts(view: RoomView, courseTime: number, secondsLeft: number): void {
    const flying = view.pilots.filter((pilot) => pilot.isIn);
    const standings = flying.map((pilot) => ({ view: pilot, distance: pilot.finishedAfter === null ? -(crew.getPose(pilot.id)?.position.z ?? 0) : 1000 }));
    const call = level.id === 'signal' && courseTime > 0 ? getCall(courseTime) : null;
    const watchable = isWatching() ? findWatchable(view) : [];
    hud.showRun(view, {
      secondsLeft, courseTime, standings,
      place: body && level.course && courseTime > 0 ? (rankPilots(level.goal, standings).get(pilotId) ?? null) : null,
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
          hud.hideLoading();
          hud.showNotice('Dein Zugang ist abgelaufen. Die Lobby gibt dir einen neuen.', setup.returnUrl);
          return;
        }
      }
    }
    link = openServer(receive, (status) => {
      if (room?.phase === 'closed') return;
      if (status === 'open') hud.showNotice('');
      if (status === 'lost') hud.showNotice('Verbindung verloren, wir versuchen es gleich wieder …');
      if (status === 'refused') hud.showNotice('Das Spiel ist nicht erreichbar.', setup.returnUrl);
      if (status === 'replaced') hud.showNotice('Du spielst jetzt in einem anderen Fenster weiter.');
    });
  }
  picture.renderer.setAnimationLoop(renderFrame);
  hud.hideLoading();
}

start().catch((error: unknown) => {
  console.error(error);
  const loading = document.querySelector<HTMLElement>('#loading')!;
  loading.style.fontSize = '18px';
  loading.textContent = 'Fly Girls braucht WebGL. Bitte probier es in einem anderen Browser.';
});
