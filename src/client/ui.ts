import { FIRST_SHOVE, SHOVE_COOLDOWN } from '../shared/body.ts';
import type { Body } from '../shared/body.ts';
import { LEVELS } from '../shared/levels/index.ts';
import { SIGNS } from '../shared/levels/signal.ts';
import { clamp } from '../shared/math.ts';
import { COLOR_COUNT, HAIR_COUNT, MAX_PILOTS, SKIN_COUNT } from '../shared/protocol.ts';
import type { ClientMessage, PilotLook, PilotView, Plan, RoomView } from '../shared/protocol.ts';
import type { Standing } from '../shared/ranking.ts';
import { JACKETS } from './palette.ts';
import { countStarted, isAnybodyPlaying, isFlightDay, sortByResult } from './results.ts';
import { drawSign } from './textures.ts';

/** Steps for the number of pilots. */
const CROWDS = [1, 2, 4, 6, 8, 12, 16, 24, 36, 50, 75, MAX_PILOTS];
const SIGN_PIXELS = 160;

function find<Type extends HTMLElement>(selector: string): Type {
  return document.querySelector<Type>(selector)!;
}

/** Only touches the page if something is different, because most of it stays the same for many frames. */
function setText(selector: string, text: string): void {
  const element = find(selector);
  if (element.textContent !== text) element.textContent = text;
}

function formatSeconds(seconds: number): string {
  const whole = Math.max(0, Math.ceil(seconds));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}

const formatDecimal = (amount: number): string => amount.toFixed(1).replace('.', ',');

/** Names come from other people, so they only ever get into the page as text. */
function createEntry(pilot: PilotView, name: string, facts: string[], classes: string[]): HTMLLIElement {
  const entry = document.createElement('li');
  entry.className = classes.filter(Boolean).join(' ');
  const dot = document.createElement('i');
  dot.style.setProperty('--jacket', JACKETS[pilot.look.color]!);
  const title = document.createElement('span');
  title.textContent = name;
  entry.append(dot, title, ...facts.map((fact) => {
    const element = document.createElement('em');
    element.textContent = fact;
    return element;
  }));
  return entry;
}

export interface UiActions {
  send(message: ClientMessage): void;
  changeProfile(name: string, look: PilotLook): void;
  click(): void;
  toggleMute(): boolean;
  /** Watches the next or the previous pilot. */
  switchPilot(direction: 1 | -1): void;
}

/** What the display shows during a round. */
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

export class Ui {
  private room: RoomView | null = null;
  private pilotId = 0;
  private readonly actions: UiActions;
  private readonly planButtons = [...document.querySelectorAll<HTMLButtonElement>('#plans button')];
  private readonly isTouch: boolean;
  private nameTimer = 0;
  private shownTitle = '';
  private shownSign: number | null = null;
  private shownShove = -1;

  constructor(actions: UiActions, isTouch: boolean) {
    this.actions = actions;
    this.isTouch = isTouch;
    const press = (selector: string, react: () => void): void => {
      find(selector).addEventListener('click', (event) => {
        actions.click();
        react();
        // Otherwise the space bar would press it again during the flight.
        if (find('#panel').hidden) (event.currentTarget as HTMLElement).blur();
      });
    };
    JACKETS.slice(0, COLOR_COUNT).forEach((jacket, color) => {
      const button = document.createElement('button');
      button.style.setProperty('--jacket', jacket);
      button.ariaLabel = `Farbe ${color + 1}`;
      button.addEventListener('click', () => {
        actions.click();
        this.changeLook({ color });
      });
      find('#colors').append(button);
    });
    for (const button of this.planButtons) {
      button.addEventListener('click', () => {
        actions.click();
        this.changeSettings({ plan: button.dataset.plan as Plan });
      });
    }
    press('#hair', () => this.changeLook({ hair: ((this.getOwn()?.look.hair ?? 0) + 1) % HAIR_COUNT }));
    press('#skin', () => this.changeLook({ skin: ((this.getOwn()?.look.skin ?? 0) + 1) % SKIN_COUNT }));
    press('#fewer', () => this.changeSettings({ crowd: this.getCrowd(-1) }));
    press('#more', () => this.changeSettings({ crowd: this.getCrowd(1) }));
    press('#start', () => actions.send({ type: 'start' }));
    press('#close', () => actions.send({ type: 'close' }));
    press('#start-over', () => actions.send({ type: 'start' }));
    find('#previous').addEventListener('click', () => actions.switchPilot(-1));
    find('#following').addEventListener('click', () => actions.switchPilot(1));
    find('#mute').addEventListener('click', (event) => {
      const isMuted = actions.toggleMute();
      this.showMuted(isMuted);
      (event.currentTarget as HTMLElement).blur();
    });
    find<HTMLInputElement>('#name').addEventListener('input', () => {
      clearTimeout(this.nameTimer);
      this.nameTimer = window.setTimeout(() => this.changeLook({}), 350);
    });
    find<HTMLInputElement>('#name').addEventListener('keydown', (event) => {
      if (event.key === 'Enter') (event.currentTarget as HTMLElement).blur();
    });
    find('#keys').textContent = isTouch
      ? 'Links laufen, rechts springen, hechten und schubsen. In der Luft halten zum Gleiten.'
      : 'WASD laufen, Leertaste springen (halten: gleiten), E oder Mausklick schubsen, Umschalt hechten, Maus umsehen.';
  }

  private getOwn(): PilotView | undefined {
    return this.room?.pilots.find((pilot) => pilot.id === this.pilotId);
  }

  private countPeople(): number {
    return this.room?.pilots.filter((pilot) => !pilot.isBot).length ?? 1;
  }

  /** The next number of pilots. Below the number of people, it changes nothing. */
  private getCrowd(direction: 1 | -1): number {
    const people = this.countPeople();
    const crowd = Math.max(people, this.room?.settings.crowd ?? 0);
    const next = direction > 0 ? CROWDS.find((step) => step > crowd) : CROWDS.findLast((step) => step < crowd);
    return Math.max(people, next ?? crowd);
  }

  private changeLook(change: Partial<PilotLook>): void {
    const own = this.getOwn();
    if (own) this.actions.changeProfile(find<HTMLInputElement>('#name').value, { ...own.look, ...change });
  }

  private changeSettings(change: Partial<RoomView['settings']>): void {
    if (this.room) this.actions.send({ type: 'settings', settings: { ...this.room.settings, ...change } });
  }

  showMuted(isMuted: boolean): void {
    find('#mute').textContent = isMuted ? 'Ton aus' : 'Ton an';
    find('#mute').ariaPressed = String(isMuted);
  }

  // -------------------------------------------------------------- Between the rounds

  showRoom(room: RoomView, pilotId: number): void {
    if (room.phase !== this.room?.phase) find('#panel').scrollTop = 0;
    this.room = room;
    this.pilotId = pilotId;
    const own = this.getOwn();
    const isRunning = room.phase === 'countdown' || room.phase === 'running';
    const isHost = own?.isHost ?? false;
    const isOver = room.phase === 'closed';
    find('#panel').hidden = isRunning;
    find('#hud').hidden = !isRunning;
    if (!isRunning) find('#watching').hidden = true;
    if (isRunning || !own) return;

    const isResult = room.phase === 'results' || isOver;
    // Between two days, everything can be changed. During a day only the next round is near.
    const isBreak = isResult && !room.isDayOver;
    const nameInput = find<HTMLInputElement>('#name');
    if (document.activeElement !== nameInput) nameInput.value = own.name;
    find('#name-field').hidden = room.hasHub;
    find('#claim').textContent = isResult ? '' : `${MAX_PILOTS} heben ab, eine gewinnt`;
    [...find('#colors').children].forEach((button, color) => (button.ariaPressed = String(color === own.look.color)));
    find('#wardrobe').hidden = isResult;
    find('#rules').hidden = isBreak || isOver;
    for (const button of this.planButtons) button.ariaPressed = String(button.dataset.plan === room.settings.plan);
    const crowd = Math.max(this.countPeople(), room.settings.crowd);
    find('#crowd').textContent = String(crowd);
    const bots = room.pilots.filter((pilot) => pilot.isBot).length;
    find('#crowd-label').textContent = `Am Start${bots ? `, davon ${bots} ${bots === 1 ? 'Bot' : 'Bots'}` : ''}`;
    for (const button of document.querySelectorAll<HTMLButtonElement>('#rules button')) button.disabled = !isHost;
    find<HTMLButtonElement>('#more').disabled = !isHost || crowd >= MAX_PILOTS;
    find<HTMLButtonElement>('#fewer').disabled = !isHost || crowd <= this.countPeople();

    const isStartingOver = isBreak && !isAnybodyPlaying(room);
    find('#start').textContent = isStartingOver ? 'Neuer Flugtag' : isBreak ? 'Weiter' : isResult ? 'Nochmal' : 'Abheben';
    find('#start').hidden = !isHost || isOver;
    find('#close').hidden = !isHost || !room.hasHub || room.phase !== 'results';
    const host = room.pilots.find((pilot) => pilot.isHost);
    find('#waiting').hidden = isHost || isOver || isBreak;
    find('#waiting').textContent = `${host?.name ?? 'Die Leitung'} startet den Flug.`;
    const returnLink = find<HTMLAnchorElement>('#return');
    returnLink.hidden = !isOver || !room.returnUrl;
    if (room.returnUrl) returnLink.href = room.returnUrl;
    find('#keys').hidden = isResult;
    find('#next').hidden = !isBreak || isOver;
    this.showOutcome(room, own, isResult);
    this.showBoard(room, isResult);
    this.showPeople(room, isResult);
  }

  /** First what the round means for the own pilot, everything else afterwards. */
  private showOutcome(room: RoomView, own: PilotView, isResult: boolean): void {
    find('#outcome').hidden = !isResult;
    if (!isResult) return;
    const { name } = LEVELS[room.level];
    const started = countStarted(room);
    const best = sortByResult(room)[0];
    const hasPlayed = own.isIn || own.rank > 0;
    const place = `Platz ${own.rank} von ${started}`;
    let title: string;
    let text: string;
    if (!room.isDayOver) {
      const remaining = room.pilots.filter((pilot) => pilot.isIn).length;
      title = own.isIn ? 'Du bist weiter!' : hasPlayed ? 'Du bist raus!' : `Noch ${remaining} dabei`;
      text = own.isIn ? `${place}. ${remaining} fliegen noch mit.` : hasPlayed ? `${place}. ${remaining} fliegen weiter, schau ihnen zu.` : 'Beim nächsten Flugtag fliegst du mit.';
    } else if (isFlightDay(room)) {
      title = own.isIn ? 'Du gewinnst den Flugtag!' : `${best?.name ?? 'Niemand'} gewinnt den Flugtag!`;
      text = own.isIn ? `${started} sind gestartet, du bist als Letzte oben.` : hasPlayed ? `Du landest auf ${place}.` : 'Beim nächsten Flugtag fliegst du mit.';
    } else {
      title = own.rank === 1 ? 'Du gewinnst!' : `${best?.name ?? 'Niemand'} gewinnt!`;
      const time = own.finishedAfter ?? own.outAfter;
      text = hasPlayed ? `${name}: ${place}${time === null ? '' : ` nach ${formatDecimal(time)} s`}.` : name;
    }
    setText('#outcome h2', title);
    setText('#outcome p', text);
  }

  /** Everybody as a dot, those who have left are faded. So a glance shows how many remain. */
  private showBoard(room: RoomView, isResult: boolean): void {
    const board = find('#board');
    board.hidden = !isResult || countStarted(room) < 3;
    if (board.hidden) return;
    board.ariaLabel = `${room.pilots.filter((pilot) => pilot.isIn).length} von ${countStarted(room)} sind noch dabei`;
    board.replaceChildren(...sortByResult(room).filter((pilot) => pilot.isIn || pilot.rank > 0).map((pilot) => {
      const dot = document.createElement('i');
      dot.style.setProperty('--jacket', JACKETS[pilot.look.color]!);
      dot.className = [pilot.isIn ? '' : 'out', pilot.id === this.pilotId ? 'own' : ''].filter(Boolean).join(' ');
      return dot;
    }));
  }

  /** Only people, and after a flight day the first three as well. Nobody reads a list of a hundred bots. */
  private showPeople(room: RoomView, isResult: boolean): void {
    const list = find('#people');
    list.classList.toggle('ranking', isResult);
    const isEnd = isResult && room.isDayOver;
    const pilots = (isResult ? sortByResult(room) : room.pilots).filter((pilot, index) => !pilot.isBot || (isEnd && index < 3 && pilot.rank > 0));
    list.hidden = pilots.length < 2;
    list.replaceChildren(...pilots.map((pilot) => {
      const name = isResult ? pilot.name : pilot.name + (pilot.isHost ? ' (Leitung)' : '');
      const fact = pilot.rank === 0 ? 'schaut zu' : isResult && !room.isDayOver && pilot.isIn ? 'weiter' : `Platz ${pilot.rank}`;
      return createEntry(pilot, name, isResult ? [fact, ...(isEnd ? [`${pilot.points} P.`] : [])] : [], [pilot.isOnline ? '' : 'away', pilot.id === this.pilotId ? 'own' : '']);
    }));
  }

  /** Called every frame between two rounds. */
  showBreak(room: RoomView, secondsLeft: number): void {
    const next = LEVELS[room.levels[room.round + 1] ?? 'morning'];
    setText('#next', `${room.round + 2 === room.levels.length ? 'Finale' : 'Als Nächstes'}: ${next.name} in ${Math.max(0, Math.ceil(secondsLeft))} s`);
  }

  // -------------------------------------------------------------- During a round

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
    find('#title-quota').textContent = room.quota === 1 ? `${room.groupSize} fliegen, eine gewinnt` : `${room.groupSize} fliegen, ${room.quota} kommen weiter`;
  }

  /** Called several times per second. */
  showRun(room: RoomView, facts: RunFacts): void {
    const { secondsLeft, courseTime, standings, place, puffWait } = facts;
    const isRace = LEVELS[room.level].course !== null;
    setText('#timer', formatSeconds(secondsLeft));
    find('#timer').classList.toggle('short', secondsLeft < 16);
    // Without a finish, the round ends with the last pilots and not with the clock.
    find('#timer').hidden = !isRace;
    setText('#place', place === null ? '' : `Platz ${place}`);
    const arrived = standings.filter(({ view }) => view.finishedAfter !== null).length;
    const remaining = standings.filter(({ view }) => view.outAfter === null).length;
    setText('#extra', isRace ? `${arrived}/${room.quota} im Ziel` : `Noch ${remaining}`);
    setText('#goal', isRace ? '' : room.quota === 1 ? 'eine gewinnt' : `${room.quota} kommen weiter`);
    setText('#hint', courseTime > 0 ? this.describeHint(room, facts) : '');
    setText('#jump', puffWait === null ? 'Sprung' : 'Pusten');
    this.showSign(facts.sign);
    this.showWatching(room, facts);
    find('#track').hidden = !isRace;
    if (isRace) this.drawTrack(room, standings);
  }

  private describeHint(room: RoomView, { courseTime, ownDistance, puffWait, sign, watching }: RunFacts): string {
    if (puffWait !== null) return puffWait > 0 ? `Luft holen, noch ${Math.ceil(puffWait)} s` : 'Puste die anderen vom Floß';
    if (watching) return '';
    const level = LEVELS[room.level];
    if (level.course) {
      const distance = ownDistance ?? -100;
      return level.course.sections.find((section) => distance > section.from - 6 && distance < section.from + 9)?.hint ?? '';
    }
    if (sign !== null) return `Schnell auf ${SIGNS[sign]!.name}!`;
    return courseTime < 9 ? level.hint : '';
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
    const own = this.getOwn();
    const isShown = watching !== null && own !== undefined && courseTime > -3;
    find('#watching').hidden = !isShown;
    if (!isShown) return;
    const isThrough = own.isIn && own.rank > 0 && own.rank <= room.quota;
    setText('#fate', own.rank === 0 ? 'Beim nächsten Flugtag fliegst du mit' : `${isThrough ? 'Geschafft!' : 'Raus auf'} Platz ${own.rank}`);
    find('#fate').classList.toggle('happy', isThrough);
    setText('#watched', watching.name ? `Du siehst ${watching.name}` : '');
    find('#watched').hidden = watching.name === null;
    for (const selector of ['#previous', '#following']) find(selector).hidden = watching.name === null || !watching.hasMore;
    find('#start-over').hidden = !canStartOver;
    setText('#start-over', isFlightDay(room) ? 'Neuer Flugtag' : 'Nochmal');
  }

  /** How long until the arms can push again. Called every frame. */
  showShove(body: Body | null, courseTime: number): void {
    const wait = body ? Math.max(SHOVE_COOLDOWN - body.secondsSinceShove, FIRST_SHOVE - courseTime) : 0;
    const share = body ? Math.round((1 - clamp(wait / SHOVE_COOLDOWN, 0, 1)) * 50) / 50 : -1;
    if (share === this.shownShove) return;
    this.shownShove = share;
    find('#shove-meter').hidden = share < 0 || this.isTouch;
    for (const selector of ['#shove', '#shove-meter']) {
      const element = find(selector);
      element.style.setProperty('--ready', String(Math.max(0, share)));
      element.classList.toggle('waiting', share < 1);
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
    const middle = clientHeight / 2;
    const margin = 16;
    const { finishDistance } = LEVELS[room.level].course!;
    const getX = (distance: number): number => margin + clamp(distance / finishDistance, 0, 1) * (clientWidth - margin * 2);
    context.fillStyle = '#0f5c6e';
    context.beginPath();
    context.roundRect(0, middle - 11, clientWidth, 22, 11);
    context.fill();
    context.fillStyle = '#ffffff55';
    for (const { distance } of LEVELS[room.level].checkpoints.slice(1)) context.fillRect(getX(distance) - 1.5, middle - 5, 3, 10);
    // People in front of bots, the own pilot in front of everybody
    const getLayer = ({ view }: Standing): number => (view.id === this.pilotId ? 2 : view.isBot ? 0 : 1);
    for (const standing of [...standings].sort((first, second) => getLayer(first) - getLayer(second))) {
      const layer = getLayer(standing);
      const { view, distance } = standing;
      context.beginPath();
      context.arc(getX(distance), middle + (layer === 0 ? ((view.id * 7) % 9) - 4 : 0), [4.2, 8, 11][layer]!, 0, Math.PI * 2);
      context.fillStyle = JACKETS[view.look.color]!;
      context.fill();
      context.lineWidth = [1, 2, 4][layer]!;
      context.strokeStyle = layer === 2 ? '#ffc22e' : '#fff3dc';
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

  showBig(text: string): void {
    const span = document.createElement('span');
    span.textContent = text;
    find('#big').replaceChildren(...(text ? [span] : []));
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
