import { getShoveWait } from '../../shared/body.ts';
import type { Body } from '../../shared/body.ts';
import { getWave } from '../../shared/levels/alarm.ts';
import { LEVELS } from '../../shared/levels/index.ts';
import { RING_GOAL } from '../../shared/levels/rings.ts';
import { SIGNS } from '../../shared/levels/signal.ts';
import { clamp } from '../../shared/math.ts';
import type { RoomView } from '../../shared/protocol.ts';
import type { Standing } from '../../shared/ranking.ts';
import { JACKETS } from '../palette.ts';
import { isFlightDay } from '../results.ts';
import { drawSign } from '../textures.ts';
import { HintReader } from './hints.ts';
import { find, onPress, setText } from './page.ts';

/* What the display shows during a round. */

const SIGN_PIXELS = 160;
/** The line of the way is drawn for this height, on a phone everything about it is smaller. */
const TRACK_HEIGHT = 34;
/** From here on the clock is the most important thing in the picture. */
const HURRY_SECONDS = 10.5;

function formatSeconds(seconds: number): string {
  const whole = Math.max(0, Math.ceil(seconds));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}

export interface HudActions {
  /** Watches the next or the previous pilot. */
  switchPilot(direction: 1 | -1): void;
  startOver(): void;
}

export interface RunFacts {
  secondsLeft: number;
  courseTime: number;
  /** Everybody who started, and how far she is. */
  standings: readonly Standing[];
  /** Own place in a race. */
  place: number | null;
  ownDistance: number | null;
  /** Seconds until the next puff from the cloud, `null` for whoever does not sit on one. */
  puffWait: number | null;
  /** The sign that everybody has to find right now. */
  sign: number | null;
  /** For whoever does not fly anymore: whom she watches, `null` while she still sees herself. */
  watching: { name: string | null; hasMore: boolean } | null;
  /** Whether the host may start again, because only bots are left. */
  canStartOver: boolean;
}

export class Hud {
  private pilotId = 0;
  private readonly isTouch: boolean;
  private shownTitle = '';
  private shownSign: number | null = null;
  private shownShove = '';
  private readonly hintReader = new HintReader();

  constructor({ switchPilot, startOver }: HudActions, isTouch: boolean) {
    this.isTouch = isTouch;
    onPress('#previous', () => switchPilot(-1));
    onPress('#following', () => switchPilot(1));
    onPress('#start-over', startOver);
  }

  show(pilotId: number, isVisible: boolean): void {
    this.pilotId = pilotId;
    find('#hud').hidden = !isVisible;
    if (isVisible) return;
    find('#watching').hidden = find('#shove-meter').hidden = true;
    this.shownShove = '';
  }

  /** The name of the level while the camera flies over it. */
  showTitle(room: RoomView, isVisible: boolean): void {
    const title = isVisible ? `${room.round} ${room.level}` : '';
    if (title === this.shownTitle) return;
    this.shownTitle = title;
    find('#title').hidden = !isVisible;
    const level = LEVELS[room.level];
    const isFinal = isFlightDay(room) && room.round === room.levels.length - 1;
    find('#title-round').hidden = !isFlightDay(room);
    find('#title-round').textContent = isFinal ? 'Finale' : `Runde ${room.round + 1} von ${room.levels.length}`;
    find('#title h2').textContent = level.name;
    find('#title-task').textContent = level.task;
    find('#title-rule').textContent = describeRule(room);
  }

  /** Called several times per second. */
  showRun(room: RoomView, facts: RunFacts): void {
    const { secondsLeft, courseTime, standings, place, puffWait } = facts;
    const { course, goal } = LEVELS[room.level];
    const isRace = course !== null;
    // Where alarm clocks are going around, only the next ringing counts.
    const wave = goal === 'alarm' ? getWave(courseTime) : null;
    const clock = wave ? wave.rings - courseTime : secondsLeft;
    setText('#timer', formatSeconds(clock));
    find('#timer').classList.toggle('short', wave !== null || clock < HURRY_SECONDS);
    // The last game is not over with the clock but with the last but one.
    find('#timer').hidden = goal === 'last' || (goal === 'alarm' && !wave);
    const own = room.pilots.find((pilot) => pilot.id === this.pilotId);
    const isFlying = own !== undefined && own.isIn && own.outAfter === null && own.finishedAfter === null;
    this.showPips(isFlying && goal === 'rings' ? own.score : null);
    const hasThing = isFlying && own.score > 0;
    setText('#place', place !== null ? `Platz ${place}` : isFlying && goal === 'scarf' ? (hasThing ? 'Mit Schal' : 'Kein Schal') : goal === 'alarm' && hasThing ? 'Wecker!' : '');
    find('#place').classList.toggle('golden', goal === 'scarf' && hasThing);
    find('#place').classList.toggle('hot', goal === 'alarm' && hasThing);
    const arrived = standings.filter(({ view }) => view.finishedAfter !== null).length;
    const remaining = standings.filter(({ view }) => view.outAfter === null).length;
    const scarves = standings.filter(({ view }) => view.score > 0).length;
    setText('#extra', isRace || goal === 'rings' ? (arrived > 0 ? `${arrived} ${isRace ? 'im Ziel' : 'durch'}` : '') : goal === 'scarf' ? `${scarves} Schals` : `Noch ${remaining}`);
    setText('#hint', courseTime > 0 ? this.describeHint(room, facts) : '');
    setText('#jump', puffWait === null ? 'Sprung' : 'Pusten');
    this.showSign(facts.sign);
    this.showWatching(room, facts);
    find('#track').hidden = !isRace;
    if (isRace) this.drawTrack(room, standings);
  }

  /** One small ring for every ring she needs. */
  private showPips(count: number | null): void {
    const pips = find('#pips');
    pips.hidden = count === null;
    if (count === null) return;
    pips.setAttribute('aria-label', `${count} von ${RING_GOAL} Ringen`);
    while (pips.children.length < RING_GOAL) pips.append(document.createElement('i'));
    [...pips.children].forEach((pip, index) => pip.classList.toggle('full', index < count));
  }

  /** The edge of the picture lights up when she is hit. */
  flash(strength: number): void {
    find('#hit').animate([{ opacity: strength }, { opacity: 0 }], { duration: 480, easing: 'ease-out' });
  }

  private describeHint(room: RoomView, { courseTime, ownDistance, puffWait, sign, watching }: RunFacts): string {
    if (puffWait !== null) return puffWait > 0 ? `Luft holen, noch ${Math.ceil(puffWait)} s` : 'Puste die anderen vom Floß';
    if (watching) return '';
    const level = LEVELS[room.level];
    const round = String(room.startsAt);
    if (level.course) {
      const distance = ownDistance ?? -100;
      const section = level.course.sections.find(({ from }) => distance > from - 6 && distance < from + 9);
      return this.hintReader.read(section?.hint ?? '', round, courseTime);
    }
    const own = room.pilots.find((pilot) => pilot.id === this.pilotId);
    if (level.goal === 'alarm' && own && own.score > 0) return 'Fang jemanden, dann hast du ihn los';
    if (sign !== null) return `Schnell auf ${SIGNS[sign]!.name}!`;
    return courseTime < 9 ? this.hintReader.read(level.hint, round, courseTime) : '';
  }

  /** The sign that the tower calls, large enough to see it out of the corner of the eye. */
  private showSign(sign: number | null): void {
    if (sign === this.shownSign) return;
    this.shownSign = sign;
    const canvas = find<HTMLCanvasElement>('#sign');
    canvas.hidden = sign === null;
    if (sign === null) return;
    canvas.width = canvas.height = SIGN_PIXELS;
    const context = canvas.getContext('2d')!;
    context.fillStyle = SIGNS[sign]!.color;
    context.fillRect(0, 0, SIGN_PIXELS, SIGN_PIXELS);
    context.translate(SIGN_PIXELS * 0.14, SIGN_PIXELS * 0.14);
    drawSign(context, sign, SIGN_PIXELS * 0.72);
  }

  /** Whoever has arrived or left sees how it went, whom she watches, and how to see somebody else. */
  private showWatching(room: RoomView, { watching, courseTime, canStartOver }: RunFacts): void {
    const own = room.pilots.find((pilot) => pilot.id === this.pilotId);
    const isShown = watching !== null && own !== undefined && courseTime > -3;
    find('#watching').hidden = !isShown;
    if (!isShown) return;
    // Arrived in time, or fallen so late that she is among the best in any case.
    const isThrough = own.isIn && (own.finishedAfter !== null || (own.rank > 0 && own.rank <= room.reserve));
    setText('#fate', own.rank === 0 ? 'Beim nächsten Flug bist du dabei' : `${isThrough ? 'Geschafft!' : 'Raus auf'} Platz ${own.rank}`);
    find('#fate').classList.toggle('happy', isThrough);
    setText('#watched', watching.name ?? '');
    find('#watched').hidden = watching.name === null;
    for (const selector of ['#previous', '#following']) find(selector).hidden = watching.name === null || !watching.hasMore;
    find('#start-over').hidden = !canStartOver;
    setText('#start-over', isFlightDay(room) ? 'Neuer Flugtag' : 'Nochmal!');
  }

  /** How long until the arms can push again, as a ring that fills up and as a number. Called every frame. */
  showShove(body: Body | null, courseTime: number): void {
    const ready = body ? getShoveWait(body, courseTime) : null;
    const wait = ready?.seconds ?? 0;
    const share = ready ? Math.round(ready.share * 100) / 100 : -1;
    const shown = `${share} ${Math.ceil(wait)}`;
    if (shown === this.shownShove) return;
    this.shownShove = shown;
    find('#shove-meter').hidden = share < 0 || this.isTouch;
    for (const selector of ['#shove', '#shove-meter']) {
      const element = find(selector);
      element.style.setProperty('--ready', String(Math.max(0, share)));
      element.classList.toggle('waiting', wait > 0);
      element.querySelector('b')!.textContent = wait > 0 ? String(Math.ceil(wait)) : this.isTouch ? '' : 'E';
    }
  }

  /** The way as a line, with everybody on it. */
  private drawTrack(room: RoomView, standings: readonly Standing[]): void {
    const canvas = find<HTMLCanvasElement>('#track');
    const { clientWidth, clientHeight } = canvas;
    const pixels = Math.min(2, devicePixelRatio);
    if (canvas.width !== Math.round(clientWidth * pixels)) {
      canvas.width = Math.round(clientWidth * pixels);
      canvas.height = Math.round(clientHeight * pixels);
    }
    const context = canvas.getContext('2d')!;
    context.setTransform(pixels, 0, 0, pixels, 0, 0);
    context.clearRect(0, 0, clientWidth, clientHeight);
    const size = clientHeight / TRACK_HEIGHT;
    const middle = clientHeight / 2;
    const margin = 16 * size;
    const { finishDistance } = LEVELS[room.level].course!;
    const getX = (distance: number): number => margin + clamp(distance / finishDistance, 0, 1) * (clientWidth - margin * 2);
    context.fillStyle = '#fff3dc';
    context.strokeStyle = '#16323d';
    context.lineWidth = Math.max(2.5, 4 * size);
    context.beginPath();
    context.roundRect(2, middle - 11 * size, clientWidth - 4, 22 * size, 11 * size);
    context.fill();
    context.stroke();
    context.fillStyle = '#16323d44';
    for (const { distance } of LEVELS[room.level].checkpoints.slice(1)) context.fillRect(getX(distance) - 1.5 * size, middle - 5 * size, 3 * size, 10 * size);
    // People in front of bots, the own pilot in front of everybody
    const getLayer = ({ view }: Standing): number => (view.id === this.pilotId ? 2 : view.isBot ? 0 : 1);
    for (const standing of [...standings].sort((first, second) => getLayer(first) - getLayer(second))) {
      const layer = getLayer(standing);
      const { view, distance } = standing;
      context.beginPath();
      context.arc(getX(distance), middle + (layer === 0 ? ((view.id * 7) % 9) - 4 : 0) * size, [4.2, 8, 12][layer]! * size, 0, Math.PI * 2);
      context.fillStyle = JACKETS[view.look.color]!;
      context.fill();
      context.lineWidth = [1, 2.5, 4][layer]! * size;
      context.strokeStyle = '#16323d';
      context.stroke();
    }
  }

  showToast(text: string): void {
    const toast = document.createElement('p');
    toast.textContent = text;
    find('#toasts').append(toast);
    setTimeout(() => toast.remove(), 2600);
    while (find('#toasts').children.length > 4) find('#toasts').firstElementChild!.remove();
  }

  /** One word across the picture, and maybe a line below it. */
  /** With a line below it, also an empty one, it makes room for the pilot in the middle. */
  showBig(text: string, line?: string): void {
    find('#big').classList.toggle('high', line !== undefined);
    find('#big').replaceChildren(...[['span', text], ['p', line ?? '']].filter(([, content]) => content).map(([tag, content]) => {
      const element = document.createElement(tag!);
      element.textContent = content!;
      return element;
    }));
  }

  showNotice(text: string, returnUrl: string | null = null): void {
    find('#notice').hidden = text === '';
    find('#notice p').textContent = text;
    const link = find<HTMLAnchorElement>('#notice a');
    link.hidden = !returnUrl;
    if (returnUrl) link.href = returnUrl;
  }

  hideLoading(): void {
    find('#loading').classList.add('done');
  }
}

/** What has to be done to get further, in one line. */
function describeRule({ level, groupSize }: RoomView): string {
  const { goal, seconds } = LEVELS[level];
  const clock = `${Math.round(seconds)} Sekunden`;
  switch (goal) {
    case 'arrive': return `Wer es in ${clock} schafft, ist weiter`;
    case 'stay': return `Wer nach ${clock} noch oben ist, ist weiter`;
    case 'scarf': return `Wer nach ${clock} einen Schal trägt, ist weiter`;
    case 'rings': return `Wer in ${clock} ${RING_GOAL} Ringe holt, ist weiter`;
    case 'alarm': return 'Wer beim Klingeln einen Wecker hat, fliegt raus';
    case 'last': return `${groupSize} fliegen, die Letzte gewinnt`;
  }
}
