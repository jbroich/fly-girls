import { CHECKPOINTS, COURSE_NAME, FINISH_DISTANCE, SECTIONS } from '../shared/course.ts';
import { COLOR_COUNT, HAIR_COUNT, MAX_PILOTS, SKIN_COUNT } from '../shared/protocol.ts';
import type { ClientMessage, PilotLook, PilotView, RoomView } from '../shared/protocol.ts';
import { JACKETS } from './palette.ts';

function find<Type extends HTMLElement>(selector: string): Type {
  return document.querySelector<Type>(selector)!;
}

export function formatSeconds(seconds: number): string {
  const whole = Math.max(0, Math.ceil(seconds));
  return `${Math.floor(whole / 60)}:${String(whole % 60).padStart(2, '0')}`;
}

/** Names come from other people, so they only ever get into the page as text. */
function createEntry(pilot: PilotView, texts: string[], classes: string[]): HTMLLIElement {
  const entry = document.createElement('li');
  entry.className = classes.filter(Boolean).join(' ');
  const dot = document.createElement('i');
  dot.style.setProperty('--jacket', JACKETS[pilot.look.color]!);
  entry.append(dot, ...texts.map((text, index) => {
    const element = document.createElement(index === 0 ? 'span' : 'em');
    element.textContent = text;
    return element;
  }));
  return entry;
}

export interface UiActions {
  send(message: ClientMessage): void;
  changeProfile(name: string, look: PilotLook): void;
  click(): void;
  toggleMute(): boolean;
}

export class Ui {
  private room: RoomView | null = null;
  private pilotId = 0;
  private readonly actions: UiActions;
  private readonly dots = new Map<number, HTMLElement>();
  private nameTimer = 0;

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
    press('#hair', () => this.changeLook({ hair: ((this.getOwn()?.look.hair ?? 0) + 1) % HAIR_COUNT }));
    press('#skin', () => this.changeLook({ skin: ((this.getOwn()?.look.skin ?? 0) + 1) % SKIN_COUNT }));
    press('#squad-mode', () => this.changeSettings({ mode: 'squad' }));
    press('#race-mode', () => this.changeSettings({ mode: 'race' }));
    press('#fewer', () => this.changeSettings({ bots: Math.max(0, (this.room?.settings.bots ?? 0) - 1) }));
    press('#more', () => this.changeSettings({ bots: Math.min(MAX_PILOTS - 1, (this.room?.settings.bots ?? 0) + 1) }));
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
    for (const checkpoint of CHECKPOINTS.slice(1)) {
      const mark = document.createElement('b');
      mark.style.left = `${(checkpoint.distance / FINISH_DISTANCE) * 100}%`;
      find('#track').append(mark);
    }
  }

  private getOwn(): PilotView | undefined {
    return this.room?.pilots.find((pilot) => pilot.id === this.pilotId);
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
    this.room = room;
    this.pilotId = pilotId;
    const own = this.getOwn();
    const isRunning = room.phase === 'countdown' || room.phase === 'running';
    const isHost = own?.isHost ?? false;
    const isOver = room.phase === 'closed';
    find('#panel').hidden = isRunning;
    find('#hud').hidden = !isRunning;
    if (isRunning || !own) return;

    const nameInput = find<HTMLInputElement>('#name');
    if (document.activeElement !== nameInput) nameInput.value = own.name;
    find('#name-field').hidden = room.hasHub;
    find('#claim').textContent = room.phase === 'lobby' ? `Level „${COURSE_NAME}“: ein Hindernisflug über den Wolken` : '';
    [...find('#colors').children].forEach((button, color) => (button.ariaPressed = String(color === own.look.color)));
    const isResult = room.phase === 'results' || isOver;
    find('#wardrobe').hidden = isResult;
    find('#rules').hidden = isResult;
    find('#squad-mode').ariaPressed = String(room.settings.mode === 'squad');
    find('#race-mode').ariaPressed = String(room.settings.mode === 'race');
    find('#bots').textContent = String(room.settings.bots);
    const people = room.pilots.filter((pilot) => !pilot.isBot).length;
    find('#bots-label').textContent = `Bots (${room.pilots.length} von ${MAX_PILOTS} am Start)`;
    for (const button of document.querySelectorAll<HTMLButtonElement>('#rules button')) button.disabled = !isHost;
    find<HTMLButtonElement>('#more').disabled = !isHost || room.settings.bots >= MAX_PILOTS - people;
    find<HTMLButtonElement>('#fewer').disabled = !isHost || room.settings.bots === 0;

    find('#start').textContent = isResult ? 'Nochmal' : 'Abheben';
    find('#start').hidden = !isHost || isOver;
    find('#close').hidden = !isHost || !room.hasHub || room.phase !== 'results';
    const host = room.pilots.find((pilot) => pilot.isHost);
    find('#waiting').hidden = isHost || isOver;
    find('#waiting').textContent = `${host?.name ?? 'Die Leitung'} startet den Flug.`;
    const returnLink = find<HTMLAnchorElement>('#return');
    returnLink.hidden = !isOver || !room.returnUrl;
    if (room.returnUrl) returnLink.href = room.returnUrl;
    find('#keys').hidden = isResult;
    this.showOutcome(room, isResult);
    this.showCrew(room, isResult);
  }

  private showOutcome(room: RoomView, isResult: boolean): void {
    const outcome = find('#outcome');
    outcome.hidden = !isResult;
    if (!isResult) return;
    const arrived = room.pilots.filter((pilot) => pilot.finishedAfter !== null).length;
    const flying = room.pilots.filter((pilot) => pilot.isOnline || pilot.finishedAfter !== null).length;
    const title = document.createElement('h2');
    const text = document.createElement('p');
    if (room.settings.mode === 'squad') {
      title.textContent = arrived === flying ? 'Volle Staffel!' : arrived >= room.goal ? 'Level bestanden!' : 'Knapp verfehlt';
      text.textContent = `${arrived} von ${flying} sind angekommen, nötig waren ${room.goal}.`;
    } else {
      const winner = room.pilots.filter((pilot) => pilot.finishedAfter !== null).sort((first, second) => first.finishedAfter! - second.finishedAfter!)[0];
      title.textContent = winner ? `${winner.name} gewinnt!` : 'Niemand im Ziel';
      text.textContent = `${arrived} von ${flying} sind angekommen.`;
    }
    outcome.replaceChildren(title, text);
  }

  private showCrew(room: RoomView, isResult: boolean): void {
    const list = find('#crew');
    list.classList.toggle('ranking', isResult);
    const pilots = isResult
      ? [...room.pilots].sort((first, second) => (first.finishedAfter ?? 1000 - first.checkpointIndex) - (second.finishedAfter ?? 1000 - second.checkpointIndex))
      : room.pilots;
    list.replaceChildren(...pilots.map((pilot, index) => createEntry(
      pilot,
      isResult
        ? [`${index + 1}. ${pilot.name}`, pilot.finishedAfter === null ? 'unterwegs' : `${pilot.finishedAfter.toFixed(1).replace('.', ',')} s`, ...(room.settings.mode === 'race' ? [`${pilot.points} P.`] : [])]
        : [pilot.name + (pilot.isHost && !room.pilots.every((other) => other.isBot || other === pilot) ? ' (Leitung)' : '')],
      [pilot.isOnline ? '' : 'away', pilot.id === this.pilotId ? 'own' : ''],
    )));
  }

  /** Called every frame of a run. */
  showRun(room: RoomView, secondsLeft: number, distances: ReadonlyMap<number, number>, ownDistance: number, courseTime: number): void {
    find('#timer').textContent = formatSeconds(secondsLeft);
    find('#timer').classList.toggle('short', secondsLeft < 31);
    const arrived = room.pilots.filter((pilot) => pilot.finishedAfter !== null).length;
    const flying = room.pilots.filter((pilot) => pilot.isOnline || pilot.finishedAfter !== null).length;
    find('#squad').textContent = room.settings.mode === 'squad' ? `${arrived} im Ziel, ${room.goal} nötig` : `${arrived} von ${flying} im Ziel`;
    const section = SECTIONS.find((candidate) => ownDistance > candidate.from - 6 && ownDistance < candidate.from + 9);
    find('#hint').textContent = section && courseTime > 0 ? section.hint : '';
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
