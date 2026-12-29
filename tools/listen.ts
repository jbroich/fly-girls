// Renders the music faster than real time, to measure it or to save it: await window.render('run', -7, 60)
import { PartyTune, STEP_SECONDS } from '../src/client/party.ts';
import type { Scene } from '../src/client/party.ts';

async function render(scene: Scene, from: number, to: number): Promise<number[][]> {
  const context = new OfflineAudioContext(2, Math.ceil((to - from) * 32_000), 32_000);
  const noise = context.createBuffer(1, context.sampleRate, context.sampleRate);
  const samples = noise.getChannelData(0);
  for (let index = 0; index < samples.length; index++) samples[index] = Math.random() * 2 - 1;
  const tune = new PartyTune(context, context.destination, noise);
  for (let step = Math.ceil(from / STEP_SECONDS); step * STEP_SECONDS < to; step++) tune.playStep(step, step * STEP_SECONDS - from, scene);
  const result = await context.startRendering();
  return [0, 1].map((channel) => Array.from(result.getChannelData(channel), (sample) => Math.round(Math.max(-1, Math.min(1, sample)) * 32_767)));
}
Object.assign(window, { render });
