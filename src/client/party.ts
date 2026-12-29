/*
 * The party tune of Fly Girls, written for this game and played by oscillators.
 * It only plans notes on an audio context, so it can also be rendered to a file for checking.
 *
 * During a run, its position follows the course time: the build-up belongs to the countdown,
 * the drop comes with the start signal, and everybody in the group hears the same bar.
 */

export type Scene = 'lounge' | 'run' | 'finale';

export const BEATS_PER_MINUTE = 134;
/** A step is a sixteenth note. */
export const STEP_SECONDS = 60 / BEATS_PER_MINUTE / 4;
const BAR = 16;

/** Half tones above D. Four chords in D minor and F major, two rounds make a verse. */
const CHORDS = [
  { bass: -4, notes: [-4, 0, 3, 7] },
  { bass: -2, notes: [-2, 2, 5, 10] },
  { bass: 0, notes: [0, 3, 7, 12] },
  { bass: 3, notes: [-2, 3, 7, 10] },
] as const;

type Note = readonly [step: number, pitch: number, length: number];
/** The hook of the brass: call in the first four bars, answer in the second four. */
const HOOK: readonly (readonly Note[])[] = [
  [[0, 7, 2], [3, 7, 2], [6, 10, 2], [8, 12, 3], [12, 10, 1], [14, 7, 2]],
  [[0, 5, 2], [3, 5, 2], [6, 7, 2], [8, 10, 3], [12, 14, 2], [14, 12, 2]],
  [[0, 12, 2], [3, 15, 2], [6, 12, 2], [10, 10, 1], [11, 7, 1], [12, 10, 4]],
  [[0, 3, 2], [3, 7, 2], [6, 10, 2], [8, 7, 2], [12, 5, 2], [14, 3, 2]],
  [[0, 12, 5], [6, 14, 2], [8, 15, 5], [14, 14, 2]],
  [[0, 14, 5], [6, 12, 2], [8, 10, 4], [13, 7, 1], [14, 10, 2]],
  [[0, 12, 1], [2, 12, 1], [4, 12, 1], [7, 15, 2], [10, 17, 2], [12, 15, 4]],
  [[0, 19, 3], [4, 17, 3], [8, 15, 2], [10, 14, 2], [12, 12, 4]],
];
const STABS = [0, 3, 6, 10, 12];
const BASS = [2, 3, 6, 7, 10, 11, 14, 15];
const COWBELL = [0, 3, 6, 8, 11, 14];

/** What plays in a stretch of eight bars. */
interface Part {
  drums: boolean;
  hook: 'none' | 'pluck' | 'brass' | 'high';
  stabs: boolean;
  shouts: boolean;
  /** Snare roll and noise that lead to the next part. */
  build: boolean;
}
const RUN_PARTS: readonly Part[] = [
  { drums: true, hook: 'brass', stabs: true, shouts: true, build: false },
  { drums: true, hook: 'pluck', stabs: true, shouts: true, build: false },
  { drums: true, hook: 'high', stabs: true, shouts: true, build: false },
  { drums: false, hook: 'pluck', stabs: false, shouts: false, build: true },
];
const COUNTDOWN_PART: Part = { drums: false, hook: 'none', stabs: false, shouts: false, build: true };
const LOUNGE_PARTS: readonly Part[] = [
  { drums: true, hook: 'pluck', stabs: false, shouts: false, build: false },
  { drums: true, hook: 'pluck', stabs: true, shouts: false, build: false },
];

function getFrequency(pitch: number): number {
  return 146.83 * 2 ** (pitch / 12);
}

export class PartyTune {
  private readonly context: BaseAudioContext;
  /** Everything that makes room for the kick, the typical pumping. */
  private readonly pump: GainNode;
  private readonly drums: GainNode;
  private readonly room: GainNode;
  private readonly echo: GainNode;
  private readonly noise: AudioBuffer;

  constructor(context: BaseAudioContext, output: AudioNode, noise: AudioBuffer) {
    this.context = context;
    this.noise = noise;
    const glue = context.createDynamicsCompressor();
    glue.threshold.value = -16;
    glue.ratio.value = 4;
    glue.attack.value = 0.004;
    glue.release.value = 0.12;
    const master = context.createGain();
    master.gain.value = 0.62;
    // More belly and more sparkle, as on a dance floor.
    const belly = context.createBiquadFilter();
    belly.type = 'lowshelf';
    belly.frequency.value = 110;
    belly.gain.value = 4;
    const sparkle = context.createBiquadFilter();
    sparkle.type = 'highshelf';
    sparkle.frequency.value = 3000;
    sparkle.gain.value = 5;
    glue.connect(belly).connect(sparkle).connect(master).connect(output);
    this.pump = context.createGain();
    this.pump.connect(glue);
    this.drums = context.createGain();
    this.drums.connect(glue);

    this.room = context.createGain();
    this.room.gain.value = 0.3;
    const reverb = context.createConvolver();
    reverb.buffer = this.createRoomSound(1.1);
    this.room.connect(reverb).connect(this.pump);

    this.echo = context.createGain();
    this.echo.gain.value = 0.3;
    const delay = context.createDelay(1);
    delay.delayTime.value = STEP_SECONDS * 3;
    const feedback = context.createGain();
    feedback.gain.value = 0.35;
    this.echo.connect(delay).connect(this.pump);
    delay.connect(feedback).connect(delay);
  }

  private createRoomSound(seconds: number): AudioBuffer {
    const length = Math.round(this.context.sampleRate * seconds);
    const buffer = this.context.createBuffer(2, length, this.context.sampleRate);
    for (let channel = 0; channel < 2; channel++) {
      const samples = buffer.getChannelData(channel);
      for (let index = 0; index < length; index++) samples[index] = (Math.random() * 2 - 1) * (1 - index / length) ** 3.2 * 0.5;
    }
    return buffer;
  }

  /** Plans everything that starts with this step. Negative steps are the countdown. */
  playStep(step: number, at: number, scene: Scene): void {
    const inBar = ((step % BAR) + BAR) % BAR;
    const bar = Math.floor(step / BAR);
    const barOfPart = ((bar % 8) + 8) % 8;
    const parts = scene === 'lounge' ? LOUNGE_PARTS : RUN_PARTS;
    // Whoever is late gets no quiet part, the last call stays loud until the end.
    const partIndex = Math.floor(bar / 8) % (scene === 'finale' ? 3 : parts.length);
    const part = step < 0 ? COUNTDOWN_PART : parts[partIndex]!;
    const chord = CHORDS[((bar % 4) + 4) % 4]!;
    const lift = scene === 'finale' ? 2 : 0;
    const energy = scene === 'lounge' ? 0.6 : 1;
    const isLastBar = barOfPart === 7;

    if (step === 0 || (step > 0 && step % (BAR * 8) === 0 && part.drums && scene !== 'lounge')) this.playCrash(at);
    if (part.drums) this.playDrums(inBar, at, energy, scene === 'finale', isLastBar);
    if (part.build) this.playBuild(step < 0 ? 4 + bar + (step >= -64 ? 4 : 0) : barOfPart, inBar, at, step < 0);

    if (BASS.includes(inBar) && (part.drums || barOfPart < 4)) {
      const octave = inBar % 4 === 3 ? 12 : 0;
      this.playBass(getFrequency(chord.bass - 12 + octave + lift), at, STEP_SECONDS * 0.9, 0.3 * energy);
    }
    if (part.stabs && STABS.includes(inBar)) this.playStab(chord.notes, lift, at, inBar === 12 ? 2.6 : 1.3, energy);
    if (part.build) {
      const pitch = chord.notes[(inBar * 3) % 4]! + 12 + (inBar % 8 > 4 ? 12 : 0);
      this.playPluck(getFrequency(pitch + lift), at, 0.13);
    }
    if (part.hook !== 'none') {
      for (const [start, pitch, length] of HOOK[barOfPart]!) {
        if (start !== inBar) continue;
        if (part.hook === 'pluck') {
          this.playPluck(getFrequency(pitch + 12 + lift), at, 0.24);
          this.playPluck(getFrequency(pitch + 24 + lift), at, 0.2);
        }
        else this.playBrass(getFrequency(pitch + 12 + lift), at, length * STEP_SECONDS, 0.2);
        if (part.hook === 'high') this.playPluck(getFrequency(pitch + 24 + lift), at, 0.18);
      }
    }
    if (part.shouts && (inBar === 4 || inBar === 12) && barOfPart % 2 === 1) this.playShout(at, inBar === 12 ? 1.12 : 1);
  }

  // -------------------------------------------------------------- Drums

  private playDrums(inBar: number, at: number, energy: number, isFinale: boolean, isLastBar: boolean): void {
    if (inBar % 4 === 0) this.playKick(at, energy);
    if (isFinale && inBar === 14) this.playKick(at, 0.7);
    if (inBar === 4 || inBar === 12) this.playClap(at, 1.05 * energy);
    if (inBar % 4 === 2) this.playNoise(at, 'highpass', 7500, 0.13, 0.62 * energy, this.drums);
    else if (inBar % 2 === 1 || isFinale) this.playNoise(at, 'highpass', 9500, 0.035, (inBar % 4 === 3 ? 0.4 : 0.24) * energy, this.drums);
    if (energy === 1 && COWBELL.includes(inBar)) this.playCowbell(at, inBar === 0 ? 0.12 : 0.085);
    // A run over the toms leads into the next verse.
    if (isLastBar && inBar >= 10) this.playTom(at, 260 - (inBar - 10) * 26, 0.5 * energy);
  }

  private playKick(at: number, strength: number): void {
    const oscillator = this.context.createOscillator();
    oscillator.frequency.setValueAtTime(190, at);
    oscillator.frequency.exponentialRampToValueAtTime(52, at + 0.07);
    oscillator.frequency.exponentialRampToValueAtTime(42, at + 0.26);
    this.shape(oscillator, at, 0.002, 0.3, 1.2 * strength, this.drums);
    this.playNoise(at, 'highpass', 2500, 0.012, 0.3 * strength, this.drums);
    const { gain } = this.pump;
    gain.setValueAtTime(1 - 0.72 * strength, at);
    gain.linearRampToValueAtTime(1, at + STEP_SECONDS * 2.6);
  }

  private playClap(at: number, volume: number): void {
    for (const [delay, share] of [[0, 0.5], [0.011, 0.6], [0.023, 1]] as const) {
      this.playNoise(at + delay, 'bandpass', 1500, share === 1 ? 0.15 : 0.02, volume * share, this.drums, 1.1);
    }
    this.playNoise(at + 0.023, 'bandpass', 1900, 0.12, volume * 0.5, this.room, 0.9);
  }

  private playTom(at: number, frequency: number, volume: number): void {
    const oscillator = this.context.createOscillator();
    oscillator.frequency.setValueAtTime(frequency, at);
    oscillator.frequency.exponentialRampToValueAtTime(frequency * 0.55, at + 0.18);
    this.shape(oscillator, at, 0.003, 0.19, volume, this.drums);
  }

  private playCowbell(at: number, volume: number): void {
    for (const frequency of [587, 880]) {
      const oscillator = this.context.createOscillator();
      oscillator.type = 'square';
      oscillator.frequency.value = frequency;
      this.shape(oscillator, at, 0.001, 0.07, volume, this.drums);
    }
  }

  private playCrash(at: number): void {
    this.playNoise(at, 'highpass', 5000, 1.5, 0.36, this.drums);
    this.playNoise(at, 'lowpass', 160, 0.7, 0.9, this.drums);
  }

  /** The snare gets denser and the noise rises, until the last beat before the drop stays silent. */
  private playBuild(bar: number, inBar: number, at: number, isCountdown: boolean): void {
    if (bar === 4 && inBar === 0) {
      const source = this.createNoise(at, STEP_SECONDS * 62);
      const filter = this.context.createBiquadFilter();
      filter.type = 'bandpass';
      filter.Q.value = 2.2;
      filter.frequency.setValueAtTime(350, at);
      filter.frequency.exponentialRampToValueAtTime(7500, at + STEP_SECONDS * 60);
      const gain = this.context.createGain();
      gain.gain.setValueAtTime(0.02, at);
      gain.gain.exponentialRampToValueAtTime(0.42, at + STEP_SECONDS * 60);
      gain.gain.linearRampToValueAtTime(0, at + STEP_SECONDS * 61);
      source.connect(filter).connect(gain).connect(this.drums);
    }
    if (bar < 4) {
      if (inBar === 4 || inBar === 12) this.playClap(at, 0.3);
      return;
    }
    const isSilence = bar === 7 && inBar >= 13;
    const spacing = [4, 4, 2, 1][bar - 4]!;
    if (!isSilence && inBar % spacing === 0) {
      const progress = (bar - 4 + inBar / BAR) / 4;
      this.playNoise(at, 'bandpass', 1900 + progress * 1400, 0.09, 0.14 + progress * 0.34, this.drums, 0.8);
      this.playTom(at, 190 + progress * 170, 0.12 + progress * 0.2);
    }
    if (bar === 7 && inBar === 12 && !isCountdown) this.playShout(at, 1.25);
  }

  // -------------------------------------------------------------- Instruments

  private playBass(frequency: number, at: number, seconds: number, volume: number): void {
    const filter = this.context.createBiquadFilter();
    filter.type = 'lowpass';
    filter.Q.value = 5;
    filter.frequency.setValueAtTime(1900, at);
    filter.frequency.exponentialRampToValueAtTime(320, at + seconds);
    filter.connect(this.pump);
    for (const [type, factor, share] of [['sawtooth', 1, 0.6], ['square', 0.5, 0.55]] as const) {
      const oscillator = this.context.createOscillator();
      oscillator.type = type;
      oscillator.frequency.value = frequency * factor;
      this.shape(oscillator, at, 0.004, seconds, volume * share, filter);
    }
  }

  private playStab(notes: readonly number[], lift: number, at: number, steps: number, energy: number): void {
    const seconds = steps * STEP_SECONDS;
    const filter = this.context.createBiquadFilter();
    filter.type = 'lowpass';
    filter.Q.value = 1.5;
    filter.frequency.setValueAtTime(8000 * energy, at);
    filter.frequency.exponentialRampToValueAtTime(1600, at + seconds);
    // Leaves the lower end to kick and bass.
    const slim = this.context.createBiquadFilter();
    slim.type = 'highpass';
    slim.frequency.value = 380;
    filter.connect(slim);
    slim.connect(this.pump);
    slim.connect(this.room);
    for (const note of notes.slice(0, 3)) {
      for (const detune of [-11, 11]) {
        const oscillator = this.context.createOscillator();
        oscillator.type = 'sawtooth';
        oscillator.frequency.value = getFrequency(note + 12 + lift);
        oscillator.detune.value = detune;
        this.shape(oscillator, at, 0.004, seconds, 0.13 * energy, filter);
      }
    }
  }

  private playBrass(frequency: number, at: number, seconds: number, volume: number): void {
    const filter = this.context.createBiquadFilter();
    filter.type = 'lowpass';
    filter.Q.value = 2.5;
    filter.frequency.setValueAtTime(900, at);
    filter.frequency.linearRampToValueAtTime(6500, at + 0.035);
    filter.frequency.exponentialRampToValueAtTime(2600, at + seconds);
    filter.connect(this.pump);
    filter.connect(this.echo);
    for (const [type, detune, share] of [['sawtooth', -8, 0.5], ['sawtooth', 9, 0.5], ['square', 0, 0.35]] as const) {
      const oscillator = this.context.createOscillator();
      oscillator.type = type;
      // Players slide up into the note.
      oscillator.frequency.setValueAtTime(frequency * 0.94, at);
      oscillator.frequency.exponentialRampToValueAtTime(frequency, at + 0.03);
      oscillator.detune.value = detune;
      this.shape(oscillator, at, 0.01, seconds * 0.95, volume * share, filter, 0.6);
    }
  }

  private playPluck(frequency: number, at: number, volume: number): void {
    const oscillator = this.context.createOscillator();
    oscillator.type = 'triangle';
    oscillator.frequency.value = frequency;
    const gain = this.shape(oscillator, at, 0.003, 0.2, volume, this.pump);
    gain.connect(this.echo);
  }

  /** A crowd that shouts "Hey": several rough voices through the two resonances of the vowel. */
  private playShout(at: number, height: number): void {
    const voices = this.context.createGain();
    voices.gain.value = 1;
    for (const [from, to, strength] of [[560, 380, 1], [1750, 2250, 0.7], [2700, 2900, 0.35]] as const) {
      const formant = this.context.createBiquadFilter();
      formant.type = 'bandpass';
      formant.Q.value = 5;
      formant.frequency.setValueAtTime(from * height, at);
      formant.frequency.linearRampToValueAtTime(to * height, at + 0.2);
      const gain = this.context.createGain();
      gain.gain.value = strength;
      voices.connect(formant).connect(gain);
      gain.connect(this.drums);
      gain.connect(this.room);
    }
    for (const pitch of [196, 233, 262, 311, 370]) {
      const oscillator = this.context.createOscillator();
      oscillator.type = 'sawtooth';
      const base = pitch * height * (0.97 + Math.random() * 0.06);
      oscillator.frequency.setValueAtTime(base * 0.9, at);
      oscillator.frequency.linearRampToValueAtTime(base * 1.12, at + 0.05);
      oscillator.frequency.linearRampToValueAtTime(base * 0.82, at + 0.24);
      this.shape(oscillator, at + Math.random() * 0.014, 0.012, 0.22, 0.2, voices, 0.7);
    }
    this.playNoise(at, 'bandpass', 2600, 0.05, 0.2, voices, 1);
  }

  // -------------------------------------------------------------- Building blocks

  /** Starts a source with attack and decay. `sustain` is the share of the time that stays loud. */
  private shape(source: OscillatorNode, at: number, attack: number, seconds: number, volume: number, output: AudioNode, sustain = 0): GainNode {
    const gain = this.context.createGain();
    gain.gain.setValueAtTime(0, at);
    gain.gain.linearRampToValueAtTime(volume, at + attack);
    if (sustain > 0) gain.gain.setValueAtTime(volume, at + Math.max(attack, seconds * sustain));
    gain.gain.exponentialRampToValueAtTime(0.0008, at + Math.max(seconds, attack + 0.01));
    source.connect(gain).connect(output);
    source.start(at);
    source.stop(at + seconds + 0.03);
    return gain;
  }

  private createNoise(at: number, seconds: number): AudioBufferSourceNode {
    const source = this.context.createBufferSource();
    source.buffer = this.noise;
    source.loop = true;
    source.start(at, Math.random() * 0.4);
    source.stop(at + seconds);
    return source;
  }

  private playNoise(at: number, type: BiquadFilterType, frequency: number, seconds: number, volume: number, output: AudioNode, quality = 0.7): void {
    const filter = this.context.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = frequency;
    filter.Q.value = quality;
    const gain = this.context.createGain();
    gain.gain.setValueAtTime(volume, at);
    gain.gain.exponentialRampToValueAtTime(0.0008, at + seconds);
    this.createNoise(at, seconds + 0.02).connect(filter).connect(gain).connect(output);
  }
}
