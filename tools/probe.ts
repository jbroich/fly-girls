// Plays with bots only and prints how the rounds go: node tools/probe.ts [plan] [crowd] [seed] [rounds]
import { FLIGHT_DAY } from '../src/shared/levels/index.ts';
import { ARM_NAMES, findArm } from '../src/shared/levels/evening.ts';
import type { Plan, PilotView } from '../src/shared/protocol.ts';
import { TIMES } from '../src/shared/room.ts';
import { createStage } from '../tests/support.ts';

const plan = (process.argv[2] ?? 'day') as Plan;
const crowd = Number(process.argv[3] ?? 16);
const seed = Number(process.argv[4] ?? 1);
const stage = createStage({ plan, crowd }, { seed });
// Somebody has to press start. She stands around and never moves.
const watcher = stage.addPerson('Zuschauerin', true);
const falls = new Map<string, number>();
const describePlace = (level: string, x: number, z: number): string => {
  if (level === 'morning') return `${Math.round(-z / 5) * 5}`;
  const { arm, way } = findArm({ x, z });
  return level === 'evening' && arm >= 0 ? `${ARM_NAMES[arm]} ${Math.round(way)}` : `${Math.round(Math.hypot(x, z))}`;
};
const format = (seconds: number | null): string => (seconds === null ? '-' : seconds.toFixed(1));

for (let round = 0; round < Number(process.argv[5] ?? (plan === 'day' ? FLIGHT_DAY.length : 1)); round++) {
  stage.send(watcher, { type: 'start' });
  const place = new Map<number, string>();
  const wasFalling = new Set<number>();
  let parcelChanges = 0;
  let holders = '';
  const started = stage.room.createView();
  stage.messages.length = 0;
  for (let second = 0; second < TIMES.countdownSeconds + 200 && stage.room.getPhase() !== 'results'; second += 0.05) {
    stage.wait(0.05);
    for (const { message } of stage.messages) {
      if (message.type === 'motions') {
        for (const [id, x, y, z, , , , , action] of message.motions) {
          if (action === 4 && !wasFalling.has(id)) {
            const where = place.get(id) ?? '?';
            falls.set(where, (falls.get(where) ?? 0) + 1);
            wasFalling.add(id);
          } else if (action !== 4) {
            wasFalling.delete(id);
            if (y > -0.7) place.set(id, describePlace(started.level, x, z));
          }
        }
      }
      if (message.type === 'state' && message.change.parcels) {
        const now = message.change.parcels.map((parcel) => parcel.holder).join();
        if (now !== holders) parcelChanges++;
        holders = now;
      }
    }
    stage.messages.length = 0;
  }
  const view = stage.room.createView();
  console.log(`\n${view.level}: ${((view.endsAt - view.startsAt) / 1000).toFixed(0)} s, falls ${JSON.stringify([...falls].sort((a, b) => a[0].localeCompare(b[0], 'de', { numeric: true })))}, parcel changes ${parcelChanges}`);
  falls.clear();
  const sorted = [...view.pilots].sort((a, b) => a.rank - b.rank);
  console.log(sorted.map((pilot: PilotView) => `${pilot.rank}. ${pilot.name}${pilot.isChampion ? ' ★' : ''} ${view.level === 'morning' ? format(pilot.finishedAfter) : view.level === 'evening' ? pilot.score : format(pilot.outAfter)} (+${pilot.gained} = ${pilot.feathers})`).join('\n'));
}
