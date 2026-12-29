import type { RoomView } from '../shared/protocol.ts';
import type { Participant, SessionResult } from './hub.ts';

/**
 * In a race, points decide. A squadron wins or loses together, so everybody gets the same placement.
 * `pilotIds` leads from the player of the hub to the pilot, players who never came have none.
 */
export function createResult(participants: readonly Participant[], pilotIds: ReadonlyMap<string, number>, playedIds: ReadonlySet<string>, room: RoomView): SessionResult {
  if (room.runCount === 0) return { outcome: 'ABORTED', reason: 'Kein Durchlauf wurde zu Ende gespielt' };
  const entries = participants.map((participant) => {
    const pilot = room.pilots.find((candidate) => candidate.id === pilotIds.get(participant.playerId));
    return { playerId: participant.playerId, points: pilot?.points ?? 0, hasPlayed: playedIds.has(participant.playerId) };
  });
  return {
    outcome: 'COMPLETED',
    players: entries.map((entry) => ({
      playerId: entry.playerId,
      placement: room.settings.mode === 'squad' ? 1 : 1 + entries.filter((other) => other.points > entry.points).length,
      score: entry.points,
      ...(entry.hasPlayed ? {} : { finished: false }),
    })),
  };
}
