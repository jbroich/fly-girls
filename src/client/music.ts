import finaleUrl from './assets/music/finale.mp3';
import mainUrl from './assets/music/main.mp3';
import raceUrl from './assets/music/race.mp3';
import { PIECES, getBarSeconds, getPlaceInRecording } from './conductor.ts';
import type { Cue, PieceName } from './conductor.ts';

const URLS: Record<PieceName, string> = { main: mainUrl, race: raceUrl, finale: finaleUrl };
const SAMPLE_RATE = 48_000;
/**
 * The recordings go on a little after the end of their loop, with what comes after its start. So the jump
 * back may be later than the bar, and it stays inaudible if a browser decodes the file with an offset.
 */
const JUMP_DELAY = 0.15;
/** Below this, nobody hears that the music is not where it should be. */
const ALLOWED_DRIFT = 0.1;
const FADE_IN_SECONDS = 0.02;
const FADE_OUT_SECONDS = 0.4;
const RETRY_AFTER = 10_000;

interface Playing {
  name: PieceName;
  source: AudioBufferSourceNode;
  gain: GainNode;
  /** Position in the piece minus the time of the audio context. */
  offset: number;
}

/** Loads the recordings and plays the one that the conductor asks for. */
export class MusicPlayer {
  /** Null while a recording is on its way. */
  private readonly recordings = new Map<PieceName, AudioBuffer | null>();
  private playing: Playing | null = null;

  /** Starts with what is needed now, the others follow one after the other. */
  load(name: PieceName): void {
    if (this.recordings.has(name)) return;
    this.recordings.set(name, null);
    void this.fetchRecording(name).then((recording) => {
      this.recordings.set(name, recording);
      const next = (Object.keys(URLS) as PieceName[]).find((other) => !this.recordings.has(other));
      if (next) this.load(next);
    }, () => {
      // The game also works without music.
      setTimeout(() => this.recordings.delete(name), RETRY_AFTER);
    });
  }

  private async fetchRecording(name: PieceName): Promise<AudioBuffer> {
    const response = await fetch(URLS[name]);
    if (!response.ok) throw new Error(`The music is missing: ${response.status}`);
    // This context never plays, so it also decodes before the first click.
    return new OfflineAudioContext(2, 1, SAMPLE_RATE).decodeAudioData(await response.arrayBuffer());
  }

  /** Has to be called every frame. Only does something if another piece or place is due. */
  follow(cue: Cue, context: AudioContext, output: AudioNode): void {
    const offset = cue.position - context.currentTime;
    if (this.playing?.name === cue.name && Math.abs(this.playing.offset - offset) < ALLOWED_DRIFT) return;
    this.fadeOut(context);
    const recording = this.recordings.get(cue.name);
    if (!recording) return;

    const { loopStart, loopEnd } = PIECES[cue.name];
    const source = context.createBufferSource();
    source.buffer = recording;
    source.loop = true;
    source.loopStart = loopStart * getBarSeconds(cue.name) + JUMP_DELAY;
    source.loopEnd = loopEnd * getBarSeconds(cue.name) + JUMP_DELAY;
    const gain = context.createGain();
    gain.gain.setValueAtTime(0, context.currentTime);
    gain.gain.linearRampToValueAtTime(1, context.currentTime + FADE_IN_SECONDS);
    source.connect(gain).connect(output);
    source.start(context.currentTime, getPlaceInRecording(cue));
    this.playing = { name: cue.name, source, gain, offset };
  }

  private fadeOut(context: AudioContext): void {
    if (!this.playing) return;
    const { source, gain } = this.playing;
    gain.gain.cancelScheduledValues(context.currentTime);
    gain.gain.setTargetAtTime(0, context.currentTime, FADE_OUT_SECONDS / 4);
    source.stop(context.currentTime + FADE_OUT_SECONDS);
    this.playing = null;
  }
}
