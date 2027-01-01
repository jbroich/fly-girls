import { clamp } from '../../shared/math.ts';
import { COLOR_COUNT, HAIR_COUNT, MAX_PILOTS, PLANS, SKIN_COUNT } from '../../shared/protocol.ts';
import type { ClientMessage, PilotLook, PilotView, RoomView } from '../../shared/protocol.ts';
import { JACKETS, SKINS } from '../palette.ts';
import { EMBLEMS } from './emblems.ts';
import { createEntry, find, onPress, setText } from './page.ts';

/* The hangar: the own pilot in the middle, around her everything that can be chosen before a flight. */

/** So long an own change counts more than what the room says, because its answer to an earlier click may still be on its way. */
const OWN_CHANGE_MILLISECONDS = 500;
/** Steps for the number of pilots. */
const CROWDS = [1, 2, 4, 6, 8, 12, 16, 24, 36, 50, 75, MAX_PILOTS];

export interface MenuActions {
  send(message: ClientMessage): void;
  changeProfile(name: string, look: PilotLook): void;
  click(): void;
  toggleMute(): boolean;
  toggleFullScreen(): void;
}

export class Menu {
  private room: RoomView | null = null;
  private pilotId = 0;
  private readonly actions: MenuActions;
  private nameTimer = 0;
  private changedAt = -Infinity;

  constructor(actions: MenuActions, isTouch: boolean) {
    this.actions = actions;
    const press = (selector: string, react: () => void): void => onPress(selector, () => {
      actions.click();
      react();
    });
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
    press('#earlier-game', () => this.switchPlan(-1));
    press('#later-game', () => this.switchPlan(1));
    press('#fewer', () => this.changeSettings({ crowd: this.getCrowd(-1) }));
    press('#more', () => this.changeSettings({ crowd: this.getCrowd(1) }));
    press('#start', () => actions.send({ type: 'start' }));
    press('#close', () => actions.send({ type: 'close' }));
    onPress('#mute', () => this.showMuted(actions.toggleMute()));
    press('#fullscreen', () => actions.toggleFullScreen());
    const nameInput = find<HTMLInputElement>('#name');
    nameInput.addEventListener('input', () => {
      clearTimeout(this.nameTimer);
      this.nameTimer = window.setTimeout(() => this.changeLook({}), 350);
    });
    nameInput.addEventListener('keydown', (event) => event.key === 'Enter' && nameInput.blur());
    this.explainKeys(isTouch);
  }

  /** The keys look like keys, so nobody has to read a sentence. */
  private explainKeys(isTouch: boolean): void {
    const keys: [string, string][] = isTouch
      ? [['links', 'laufen'], ['Sprung halten', 'gleiten']]
      : [['WASD', 'laufen'], ['Leertaste', 'springen, halten zum Gleiten'], ['E', 'schubsen'], ['Umschalt', 'hechten']];
    find('#keys').replaceChildren(...keys.map(([key, meaning]) => {
      const entry = document.createElement('span');
      const cap = document.createElement('kbd');
      cap.textContent = key;
      entry.append(cap, meaning);
      return entry;
    }));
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

  private switchPlan(direction: 1 | -1): void {
    const index = PLANS.indexOf(this.room?.settings.plan ?? 'day');
    this.changeSettings({ plan: PLANS[(index + direction + PLANS.length) % PLANS.length]! });
  }

  private changeLook(change: Partial<PilotLook>): void {
    const own = this.getOwn();
    if (own) this.actions.changeProfile(find<HTMLInputElement>('#name').value, { ...own.look, ...change });
  }

  private changeSettings(change: Partial<RoomView['settings']>): void {
    if (!this.room) return;
    // Known right away, so that the next of several quick clicks goes on from here.
    this.changedAt = performance.now();
    this.room = { ...this.room, settings: { ...this.room.settings, ...change } };
    this.actions.send({ type: 'settings', settings: this.room.settings });
  }

  showMuted(isMuted: boolean): void {
    find('#mute').ariaPressed = String(isMuted);
  }

  showFullScreen(isFull: boolean): void {
    find('#fullscreen').ariaPressed = String(isFull);
  }

  show(next: RoomView, pilotId: number, isVisible: boolean): void {
    const isAhead = this.room !== null && performance.now() - this.changedAt < OWN_CHANGE_MILLISECONDS;
    const room = isAhead ? { ...next, settings: this.room!.settings } : next;
    this.room = room;
    this.pilotId = pilotId;
    find('#menu').hidden = !isVisible;
    const own = this.getOwn();
    if (!isVisible || !own) return;
    const { isHost, look } = own;
    const nameInput = find<HTMLInputElement>('#name');
    if (document.activeElement !== nameInput) nameInput.value = own.name;
    // With a hub, the name comes from there.
    nameInput.readOnly = room.hasHub;
    [...find('#colors').children].forEach((button, color) => (button.ariaPressed = String(color === look.color)));
    find('#skin').style.setProperty('--skin', SKINS[look.skin]!);

    const { name, text, color, svg } = EMBLEMS[room.settings.plan];
    if (find('#ticket-name').textContent !== name) {
      find('#ticket-emblem').innerHTML = svg;
      find('#ticket-card').style.setProperty('--card', color);
      // The same animation again for every new card
      const card = find('#ticket-card');
      card.replaceWith(card);
    }
    setText('#ticket-kind', room.settings.plan === 'day' ? 'Das große Turnier' : 'Ein Spiel zum Üben');
    setText('#ticket-name', name);
    setText('#ticket-text', text);
    for (const selector of ['#earlier-game', '#later-game']) find(selector).hidden = !isHost;

    const crowd = clamp(Math.max(this.countPeople(), room.settings.crowd), 1, MAX_PILOTS);
    const bots = room.pilots.filter((pilot) => pilot.isBot).length;
    setText('#crowd', String(crowd));
    setText('#crowd-label', bots ? `am Start, ${bots} ${bots === 1 ? 'Bot' : 'Bots'}` : 'am Start');
    for (const selector of ['#fewer', '#more']) find(selector).hidden = !isHost;
    find<HTMLButtonElement>('#more').disabled = crowd >= MAX_PILOTS;
    find<HTMLButtonElement>('#fewer').disabled = crowd <= this.countPeople();
    find('#start').hidden = !isHost;
    find('#close').hidden = !isHost || !room.hasHub || room.phase !== 'results';
    find('#waiting').hidden = isHost;
    setText('#waiting', `${room.pilots.find((pilot) => pilot.isHost)?.name ?? 'Die Leitung'} startet den Flug`);
    this.showPeople(room);
  }

  /** Only people. Nobody reads a list of a hundred bots. */
  private showPeople(room: RoomView): void {
    const people = room.pilots.filter((pilot) => !pilot.isBot);
    const list = find('#people');
    list.hidden = people.length < 2;
    list.replaceChildren(...people.map((pilot) => createEntry(pilot, pilot.isHost ? ['★'] : [], [pilot.isOnline ? '' : 'away', pilot.id === this.pilotId ? 'own' : ''])));
  }
}
