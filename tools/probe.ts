// Plays with bots only and prints how the rounds go: node tools/probe.ts [plan] [crowd] [seed] [rounds]
import { LEVELS } from '../src/shared/levels/index.ts';
import type { Plan } from '../src/shared/protocol.ts';
import { TIMES } from '../src/shared/room.ts';
import { createStage } from '../tests/support.ts';

const plan = (process.argv[2] ?? 'day') as Plan;
const crowd = Number(process.argv[3] ?? 100);
const seed = Number(process.argv[4] ?? 1);
const stage = createStage({ plan, crowd }, { seed });
// Somebody has to press start. She stands around and never moves.
const watcher = stage.addPerson('Zuschauerin', true);

for (let round = 0; round < Number(process.argv[5] ?? (plan === 'day' ? 4 : 1)); round++) {
  if (round === 0 || plan !== 'day') stage.send(watcher, { type: 'start' });
  else stage.wait(TIMES.breakSeconds + 0.1);
  const { level: levelId } = stage.room.createView();
  const level = LEVELS[levelId];
  const falls = new Map<string, number>();
  const places = new Map<number, string>();
  const wasFalling = new Set<number>();
  const distances: number[] = [];
  let slowest = 0;
  const cpuBefore = process.cpuUsage().user;
  for (let tick = 0; tick < (TIMES.countdownSeconds + 200) * 20 && stage.room.getPhase() !== 'results'; tick++) {
    const before = performance.now();
    stage.wait(0.05);
    slowest = Math.max(slowest, performance.now() - before);
    for (const { message } of stage.messages) {
      if (message.type !== 'motions') continue;
      for (const [id, x, , z, , , , , action, isGrounded] of message.motions) {
        if (action === 4 && !wasFalling.has(id)) {
          const where = places.get(id) ?? '?';
          falls.set(where, (falls.get(where) ?? 0) + 1);
          wasFalling.add(id);
        } else if (action !== 4) {
          wasFalling.delete(id);
          if (isGrounded) places.set(id, level.course ? `${Math.round(-z / 5) * 5}` : `${Math.round(Math.hypot(x, z))}`);
        }
      }
      if (level.course && tick % 200 === 0) distances.push(Math.round(message.motions.reduce((sum, motion) => sum - motion[3], 0) / Math.max(1, message.motions.length)));
    }
    stage.messages.length = 0;
  }
  const view = stage.room.createView();
  const seconds = (view.endsAt - view.startsAt) / 1000;
  const cpu = (process.cpuUsage().user - cpuBefore) / 1e6;
  const marks = view.pilots.flatMap((pilot) => pilot.finishedAfter ?? pilot.outAfter ?? []).sort((first, second) => first - second);
  const quarters = [0, 0.25, 0.5, 0.75, 1].map((share) => marks[Math.round(share * (marks.length - 1))]?.toFixed(0) ?? '-');
  console.log(`${levelId}: ${seconds.toFixed(0)} s, ${view.groupSize} pilots, reserve ${view.reserve}, in ${view.pilots.filter((pilot) => pilot.isIn).length}, ${level.goal === 'arrive' || level.goal === 'rings' ? 'arrived' : 'out'} ${marks.length} after ${quarters.join('/')} s, load ${(cpu / (seconds + TIMES.countdownSeconds) * 100).toFixed(0)} %, slowest tick ${slowest.toFixed(0)} ms`);
  const scores = view.pilots.filter((pilot) => pilot.place < view.groupSize).map((pilot) => pilot.score).sort((first, second) => first - second);
  if (scores.some((score) => score > 0)) console.log(`  scores: ${scores.join(' ')}`);
  if (falls.size > 0) console.log(`  average way every ten seconds: ${distances.join(' ')}\n  falls: ${[...falls].sort((first, second) => Number(first[0]) - Number(second[0])).map(([where, count]) => `${where}: ${count}`).join(', ')}`);
}
