import { FLIGHT_DAY, LEVELS } from '../shared/levels/index.ts';
import { getMailboxSecondsLeft } from '../shared/levels/evening.ts';
import { FINISH_DISTANCE, SECTIONS } from '../shared/levels/morning.ts';
import { COLOR_COUNT, HAIR_COUNT, MAX_PILOTS, SKIN_COUNT } from '../shared/protocol.ts';
import type { ClientMessage, PilotLook, PilotView, Plan, RoomView } from '../shared/protocol.ts';
import { JACKETS } from './palette.ts';

function find<Type extends HTMLElement>(selector: string): Type {
  return document.querySelector<Type>(selector)!;
}

export function formatSeconds(seconds: number): string {
  const whole = Math.max(0, Math.ceil(seconds));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}

/** Names come from other people, so they only ever get into the page as text. */
function createEntry(pilot: PilotView, name: string, facts: string[], classes: string[]): HTMLLIElement {
  const entry = document.createElement('li');
  entry.className = classes.filter(Boolean).join(' ');
  const dot = document.createElement('i');
  dot.style.setProperty('--jacket', JACKETS[pilot.look.color]!);
  const title = document.createElement('span');
  title.textContent = name;
  entry.append(dot, title, ...facts.map((fact, index) => {
    const element = document.createElement('em');
    element.textContent = fact;
    if (index === 2) element.className = 'total';
    return element;
  }));
  return entry;
}

const formatDecimal = (amount: number): string => amount.toFixed(1).replace('.', ',');

/** What a pilot has achieved in the round that is over. */
function describeRound(room: RoomView, pilot: PilotView): string {
  if (pilot.rank === 0) return 'nicht dabei';
  switch (room.level) {
    case 'morning': return pilot.finishedAfter === null ? 'unterwegs' : `${formatDecimal(pilot.finishedAfter)} s`;
    case 'evening': return pilot.score === 1 ? '1 Punkt' : `${pilot.score} Punkte`;
    case 'storm': return pilot.outAfter === null ? 'oben' : `${formatDecimal(pilot.outAfter)} s`;
  }
}

/** Results that are those of a whole flight day and not only of one round. */
export function isDayResult(room: RoomView): boolean {
  return room.isDayOver && room.rounds > 1;
}

/** The best first. After a flight day the feathers count, otherwise the round. */
export function sortByResult(room: RoomView): PilotView[] {
  const last = (rank: number): number => rank || 1000;
  return [...room.pilots].sort((first, second) => (isDayResult(room) ? second.feathers - first.feathers : 0) || last(first.rank) - last(second.rank));
}

export interface UiActions {
  send(message: ClientMessage): void;
  changeProfile(name: string, look: PilotLook): void;
  click(): void;
  toggleMute(): boolean;
}

/** What the display shows during a round. */
export interface RunFacts {
  secondsLeft: number;
  courseTime: number;
  distances: ReadonlyMap<number, number>;
  ranks: ReadonlyMap<number, number>;
  isCarrying: boolean;
  /** Seconds until the next puff from the cloud, `null` for whoever still flies along. */
  puffWait: number | null;
}

export class Ui {
  private room: RoomView | null = null;
  private pilotId = 0;
  private readonly actions: UiActions;
  private readonly dots = new Map<number, HTMLElement>();
  private readonly planButtons = [...document.querySelectorAll<HTMLButtonElement>('#plans button')];
  private nameTimer = 0;
  private shownTitle = '';

  constructor(actions: UiActions, isTouch: boolean) {
    this.actions = actions;
    const press = (selector: string, react: () => void): void => {
      find(selector).addEventListener('click', () => {
        actions.click();
        react();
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
    for (const checkpoint of LEVELS.morning.checkpoints.slice(1)) {
      const mark = document.createElement('b');
      mark.style.left = `${(checkpoint.distance / FINISH_DISTANCE) * 100}%`;
      find('#track').append(mark);
    }
  }

  private getOwn(): PilotView | undefined {
    return this.room?.pilots.find((pilot) => pilot.id === this.pilotId);
  }

  private countPeople(): number {
    return this.room?.pilots.filter((pilot) => !pilot.isBot).length ?? 1;
  }

  /** The next number of pilots in steps of two. Below the number of people, it changes nothing. */
  private getCrowd(direction: 1 | -1): number {
    const crowd = Math.max(this.countPeople(), this.room?.settings.crowd ?? 0);
    return Math.min(MAX_PILOTS, Math.max(this.countPeople(), direction > 0 ? crowd + 2 - (crowd % 2) : crowd - 2 + (crowd % 2)));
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
    if (isRunning || !own) return;

    const isResult = room.phase === 'results' || isOver;
    // Between two days, everything can be changed. During a day only the next round is near.
    const isBreak = isResult && !room.isDayOver;
    const nameInput = find<HTMLInputElement>('#name');
    if (document.activeElement !== nameInput) nameInput.value = own.name;
    find('#name-field').hidden = room.hasHub;
    find('#claim').textContent = isResult ? '' : 'Drei Runden über den Wolken, jede gegen jede';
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

    find('#start').textContent = isBreak ? 'Weiter' : isResult ? 'Nochmal' : 'Abheben';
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
    this.showOutcome(room, isResult);
    this.showCrew(room, isResult);
  }

  private showOutcome(room: RoomView, isResult: boolean): void {
    const outcome = find('#outcome');
    outcome.hidden = !isResult;
    if (!isResult) return;
    const title = document.createElement('h2');
    const text = document.createElement('p');
    const best = sortByResult(room)[0];
    const winner = best?.id === this.pilotId ? 'Du gewinnst' : `${best?.name ?? 'Niemand'} gewinnt`;
    title.textContent = isDayResult(room) ? `${winner} den Flugtag!` : `${winner}!`;
    const name = LEVELS[room.level].name;
    if (isDayResult(room)) text.textContent = 'Goldene Flügel für den ersten Platz. Rechts stehen die Federn aus dem Finale und aus allen Runden.';
    else if (room.rounds > 1) text.textContent = `${name}, Runde ${room.round + 1} von ${room.rounds}. Rechts stehen die Federn aus dieser Runde und zusammen.`;
    else text.textContent = name;
    outcome.replaceChildren(title, text);
  }

  private showCrew(room: RoomView, isResult: boolean): void {
    const list = find('#crew');
    list.classList.toggle('ranking', isResult);
    const isDay = isDayResult(room);
    const pilots = isResult ? sortByResult(room) : room.pilots.filter((pilot) => !pilot.isBot);
    // Among bots only, a list of one name says nothing.
    list.hidden = !isResult && pilots.length < 2;
    list.replaceChildren(...pilots.map((pilot) => {
      const place = isDay ? 1 + room.pilots.filter((other) => other.feathers > pilot.feathers).length : pilot.rank;
      const name = isResult ? `${place || '–'}. ${pilot.name}` : pilot.name + (pilot.isHost ? ' (Leitung)' : '');
      const facts = isResult ? [describeRound(room, pilot), ...(room.rounds > 1 ? [`+${pilot.gained}`, String(pilot.feathers)] : [])] : [];
      return createEntry(pilot, name, facts, [pilot.isOnline ? '' : 'away', pilot.id === this.pilotId ? 'own' : '']);
    }));
    if (isResult) {
      const own = list.querySelector<HTMLElement>('.own');
      if (own) list.scrollTop = own.offsetTop - list.offsetTop - list.clientHeight / 2;
    }
  }

  /** Called every frame between two rounds. */
  showBreak(room: RoomView, secondsLeft: number): void {
    const next = LEVELS[FLIGHT_DAY[room.round + 1] ?? 'morning'];
    const text = `${next.name} startet in ${Math.max(0, Math.ceil(secondsLeft))} s`;
    if (find('#next').textContent !== text) find('#next').textContent = text;
  }

  /** The name of the level while the camera flies over it. */
  showTitle(room: RoomView, isVisible: boolean): void {
    const title = isVisible ? `${room.round} ${room.level}` : '';
    if (title === this.shownTitle) return;
    this.shownTitle = title;
    find('#title').hidden = !isVisible;
    const level = LEVELS[room.level];
    const isFinal = room.rounds > 1 && room.round === room.rounds - 1;
    find('#title-round').hidden = room.rounds === 1;
    find('#title-round').textContent = isFinal ? 'Finale, Federn zählen doppelt' : `Runde ${room.round + 1} von ${room.rounds}`;
    find('#title h2').textContent = level.name;
    find('#title-task').textContent = level.task;
  }

  /** Called every frame of a round. */
  showRun(room: RoomView, facts: RunFacts): void {
    const { secondsLeft, courseTime, distances, ranks } = facts;
    const own = this.getOwn();
    const flying = room.pilots.filter((pilot) => pilot.isOnline || pilot.finishedAfter !== null);
    find('#timer').textContent = formatSeconds(secondsLeft);
    find('#timer').classList.toggle('short', secondsLeft < 16);
    // The storm ends with the last pilot, not with the clock.
    find('#timer').hidden = room.level === 'storm';
    const isStillFlying = room.level === 'storm' && own?.outAfter === null;
    const isUndecided = room.level === 'evening' && flying.every((pilot) => pilot.score === 0);
    find('#place').textContent = courseTime < 0 || isStillFlying || isUndecided ? '' : `Platz ${ranks.get(this.pilotId) ?? '–'} von ${flying.length}`;
    find('#extra').textContent = this.describeExtra(room, flying, own);
    find('#hint').textContent = courseTime > 0 ? this.describeHint(room, facts, own) : '';
    document.body.classList.toggle('riding', facts.puffWait !== null);
    find('#jump').textContent = facts.puffWait === null ? 'Sprung' : 'Pusten';

    find('#track').hidden = room.level !== 'morning';
    if (room.level !== 'morning') return;
    for (const pilot of room.pilots) {
      let dot = this.dots.get(pilot.id);
      if (!dot) {
        dot = document.createElement('i');
        this.dots.set(pilot.id, dot);
        find('#track').append(dot);
      }
      dot.style.setProperty('--jacket', JACKETS[pilot.look.color]!);
      dot.classList.toggle('own', pilot.id === this.pilotId);
      dot.style.left = `${Math.min(100, Math.max(0, ((distances.get(pilot.id) ?? 0) / FINISH_DISTANCE) * 100))}%`;
    }
    for (const [id, dot] of this.dots) {
      if (room.pilots.some((pilot) => pilot.id === id)) continue;
      dot.remove();
      this.dots.delete(id);
    }
  }

  private describeExtra(room: RoomView, flying: readonly PilotView[], own: PilotView | undefined): string {
    switch (room.level) {
      case 'morning': {
        const arrived = flying.filter((pilot) => pilot.finishedAfter !== null).length;
        return arrived ? `${arrived} im Ziel` : '';
      }
      case 'evening': return own?.score === 1 ? '1 Punkt' : `${own?.score ?? 0} Punkte`;
      case 'storm': {
        const remaining = flying.filter((pilot) => pilot.outAfter === null).length;
        return `Noch ${remaining} oben${own?.outAfter === null && own.spares > 0 ? ', du hast einen Fallschirm' : ''}`;
      }
    }
  }

  private describeHint(room: RoomView, { distances, courseTime, isCarrying, puffWait }: RunFacts, own: PilotView | undefined): string {
    if (own?.finishedAfter !== null && room.level === 'morning') return '';
    if (room.level === 'morning') {
      const distance = distances.get(this.pilotId) ?? 0;
      return SECTIONS.find((candidate) => distance > candidate.from - 6 && distance < candidate.from + 9)?.hint ?? '';
    }
    if (room.level === 'evening') {
      const left = Math.ceil(getMailboxSecondsLeft(courseTime));
      if (isCarrying) return left <= 4 ? `Der Briefkasten schließt in ${left} s` : 'Zum grünen Licht damit';
      return courseTime < 12 ? 'Schnapp dir ein Paket oder schubs eine, die eins trägt' : '';
    }
    if (puffWait !== null) return puffWait > 0 ? `Luft holen, noch ${Math.ceil(puffWait)} s` : 'Puste die anderen vom Floß';
    return courseTime < 8 ? 'Runter von den Matten, die aufleuchten' : '';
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
