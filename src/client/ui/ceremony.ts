import type { ClientMessage, PilotView, RoomView } from '../../shared/protocol.ts';
import { countStarted, isFlightDay, sortByResult } from '../results.ts';
import { createEntry, find, onPress, setText } from './page.ts';

/* After the last round: who has won, how it went for the own pilot, and how it goes on. */

export interface CeremonyActions {
  send(message: ClientMessage): void;
  click(): void;
  openHangar(): void;
}

export class Ceremony {
  constructor({ send, click, openHangar }: CeremonyActions) {
    const press = (selector: string, react: () => void): void => onPress(selector, () => {
      click();
      react();
    });
    press('#again', () => send({ type: 'start' }));
    press('#finish', () => send({ type: 'close' }));
    press('#to-hangar', openHangar);
  }

  show(room: RoomView, pilotId: number, isVisible: boolean): void {
    find('#ceremony').hidden = !isVisible;
    const own = room.pilots.find((pilot) => pilot.id === pilotId);
    if (!isVisible || !own) return;
    const isClosed = room.phase === 'closed';
    const isDay = isFlightDay(room);
    const winners = room.pilots.filter((pilot) => pilot.rank === 1);
    const isWinner = room.isDayOver && own.rank === 1;
    setText('#honor', !room.isDayOver ? 'Feierabend' : isDay ? 'Siegerehrung' : 'Übungsflug');
    setText('#winner', !room.isDayOver ? 'Danke fürs Mitfliegen!' : isWinner && winners.length === 1 ? 'Du gewinnst!'
      : winners.length === 1 ? `${winners[0]!.name} gewinnt!` : `${winners.length} haben es geschafft!`);
    setText('#own-result', describeOwnResult(room, own));
    find('#own-result').className = own.isIn || isWinner ? 'happy' : '';
    this.showRanking(room, pilotId);

    const { isHost } = own;
    find('#again').hidden = !isHost || isClosed;
    find('#to-hangar').hidden = isClosed;
    find('#finish').hidden = !isHost || !room.hasHub || isClosed;
    find('#ceremony-waiting').hidden = isHost || isClosed;
    setText('#ceremony-waiting', `${room.pilots.find((pilot) => pilot.isHost)?.name ?? 'Die Leitung'} startet den nächsten Flug`);
    const returnLink = find<HTMLAnchorElement>('#return');
    returnLink.hidden = !isClosed || !room.returnUrl;
    if (room.returnUrl) returnLink.href = room.returnUrl;
  }

  /** Only if several people play. The first three stand on the steps anyway. */
  private showRanking(room: RoomView, pilotId: number): void {
    const people = sortByResult(room).filter((pilot) => !pilot.isBot);
    const list = find('#ranking');
    list.hidden = people.length < 2;
    list.replaceChildren(...people.map((pilot) => createEntry(
      pilot, [pilot.rank === 0 ? 'schaut zu' : `Platz ${pilot.rank}`, `${pilot.points} P.`], [pilot.isOnline ? '' : 'away', pilot.id === pilotId ? 'own' : ''],
    )));
  }
}

function describeOwnResult(room: RoomView, own: PilotView): string {
  if (own.rank === 0) return 'Beim nächsten Flug bist du dabei';
  const started = countStarted(room);
  if (own.rank === 1 && isFlightDay(room)) return `Die Beste von ${started}`;
  const seconds = own.finishedAfter ?? own.outAfter;
  const time = isFlightDay(room) || seconds === null ? '' : ` nach ${seconds.toFixed(1).replace('.', ',')} s`;
  if (own.isIn && !isFlightDay(room) && seconds === null) return 'Du hast bis zum Schluss durchgehalten!';
  return `Du: Platz ${own.rank} von ${started}${time}`;
}
