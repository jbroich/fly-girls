import { LEVELS } from '../../shared/levels/index.ts';
import { mix, smoothStep } from '../../shared/math.ts';
import type { PilotView, RoomView } from '../../shared/protocol.ts';
import { countStarted, sortByResult } from '../results.ts';
import { EMBLEMS } from './emblems.ts';
import { createHead, find, setText } from './page.ts';

/* The curtain of clouds between two scenes, and on it who is still there and what comes next. */

/** So long the curtain takes to close or to open. */
export const CURTAIN_SECONDS = 0.55;
/** The number on the curtain counts from everybody who flew to everybody who is left. */
const COUNTING = { from: 0.35, to: 1.7 };

type CurtainState = 'open' | 'closing' | 'opening';

export class Break {
  private state: CurtainState = 'open';
  private shownRound = -1;
  private before = 0;
  private after = 0;

  /** Returns whether it was still open. */
  close(): boolean {
    if (this.state === 'closing') return false;
    this.setState('closing');
    return true;
  }

  /** Also works if it was not closed before: then the change happens behind a curtain that is just opening. `isAgain` opens it once more. */
  open(isAgain = false): void {
    if (this.state === 'opening' && !isAgain) return;
    this.setState('open');
    // Without measuring in between, the browser would not notice that it starts from the beginning.
    void find('#curtain').offsetWidth;
    this.setState('opening');
    find('#break').hidden = true;
    this.shownRound = -1;
  }

  private setState(state: CurtainState): void {
    this.state = state;
    find('#curtain').className = state;
  }

  showBoard(room: RoomView, pilotId: number): void {
    if (this.shownRound === room.runCount) return;
    this.shownRound = room.runCount;
    find('#break').hidden = false;
    const flown = sortByResult(room).filter((pilot) => pilot.place < room.groupSize);
    this.before = flown.length;
    this.after = flown.filter((pilot) => pilot.isIn).length;
    // In the order of the start grid, so that those who leave tear holes everywhere.
    const heads = [...flown].sort((first, second) => first.place - second.place);
    const board = find('#board');
    board.ariaLabel = `${this.after} von ${this.before} sind noch dabei`;
    board.style.setProperty('--columns', String(Math.min(20, Math.max(6, Math.ceil(Math.sqrt(heads.length * 2.6))))));
    board.replaceChildren(...heads.map((pilot, index) => {
      const head = createHead(pilot, [pilot.isIn ? '' : 'out', pilot.id === pilotId ? 'own' : '']);
      head.style.setProperty('--delay', `${COUNTING.from + ((index * 37) % 100) / 100 * (COUNTING.to - COUNTING.from)}s`);
      return head;
    }));
    this.showFate(room, room.pilots.find((pilot) => pilot.id === pilotId));
    const nextId = room.levels[room.round + 1] ?? 'morning';
    setText('#next-round', room.round + 2 === room.levels.length ? 'Finale' : `Runde ${room.round + 2} von ${room.levels.length}`);
    setText('#next-name', LEVELS[nextId].name);
    find('#next-emblem').innerHTML = EMBLEMS[nextId].svg;
    find('#next').style.setProperty('--card', EMBLEMS[nextId].color);
  }

  private showFate(room: RoomView, own: PilotView | undefined): void {
    const isOut = own !== undefined && !own.isIn && own.rank > 0;
    setText('#break-fate', own?.isIn ? 'Du bist weiter!' : isOut ? `Raus auf Platz ${own.rank} von ${countStarted(room)}` : 'Du schaust zu');
    find('#break-fate').className = own?.isIn ? 'happy' : '';
  }

  /** Called every frame while the curtain is closed. */
  update(seconds: number): void {
    setText('#remaining-count', String(Math.round(mix(this.before, this.after, smoothStep(COUNTING.from, COUNTING.to, seconds)))));
  }
}
