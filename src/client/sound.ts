/* All sounds and the little tune are made here, there are no recordings. */

type Effect = 'jump' | 'land' | 'hit' | 'glide' | 'dive' | 'fall' | 'bounce' | 'respawn' | 'checkpoint' | 'finish' | 'tick' | 'go' | 'click' | 'win' | 'lose';

const STEP_SECONDS = 60 / 126 / 2;
/** Bass note and chord per bar, in half tones above A. */
const BARS = [[0, [0, 4, 7]], [-4, [-4, 0, 3]], [5, [0, 5, 9]], [-5, [-1, 2, 7]], [0, [0, 4, 7]], [2, [2, 5, 9]], [5, [0, 5, 9]], [-5, [-1, 2, 5]]] as const;
/** Steps of an eighth, -99 is a pause. */
const TUNE = [
  12, -99, 16, 12, -99, 19, 16, -99, 15, -99, 12, 15, -99, 12, 8, -99,
  17, -99, 21, 17, -99, 14, 12, -99, 14, 11, -99, 7, 11, -99, 14, -99,
  16, -99, 12, 16, 19, -99, 24, -99, 21, 17, -99, 14, 17, -99, 21, -99,
  17, 21, -99, 24, -99, 21, 17, -99, 14, -99, 11, 14, 17, -99, 11, -99,
];

export class Sound {
  isMuted = false;
  private context: AudioContext | null = null;
  private output!: GainNode;
  private musicOutput!: GainNode;
  private noise!: AudioBuffer;
  private nextStepAt = 0;
  private step = 0;

  /** Browsers only allow sound after a click or key. */
  unlock(): void {
    if (this.context) {
      void this.context.resume();
      return;
    }
    try {
      this.context = new AudioContext();
    } catch {
      return;
    }
    const { context } = this;
    const limiter = context.createDynamicsCompressor();
    limiter.connect(context.destination);
    this.output = context.createGain();
    this.output.connect(limiter);
    this.musicOutput = context.createGain();
    this.musicOutput.gain.value = 0.26;
    this.musicOutput.connect(this.output);
    this.setMuted(this.isMuted);
    this.noise = context.createBuffer(1, context.sampleRate, context.sampleRate);
    const samples = this.noise.getChannelData(0);
    for (let index = 0; index < samples.length; index++) samples[index] = Math.random() * 2 - 1;
  }

  setMuted(isMuted: boolean): void {
    this.isMuted = isMuted;
    if (this.context) this.output.gain.setTargetAtTime(isMuted ? 0 : 0.8, this.context.currentTime, 0.02);
  }

  private playTone(type: OscillatorType, from: number, to: number, seconds: number, volume: number, delay = 0, output = this.output): void {
    const context = this.context!;
    const startAt = context.currentTime + delay;
    const oscillator = context.createOscillator();
    const gain = context.createGain();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(from, startAt);
    oscillator.frequency.exponentialRampToValueAtTime(Math.max(20, to), startAt + seconds);
    gain.gain.setValueAtTime(0, startAt);
    gain.gain.linearRampToValueAtTime(volume, startAt + 0.008);
    gain.gain.exponentialRampToValueAtTime(0.001, startAt + seconds);
    oscillator.connect(gain).connect(output);
    oscillator.start(startAt);
    oscillator.stop(startAt + seconds + 0.02);
  }

  private playNoise(from: number, to: number, seconds: number, volume: number, delay = 0, output = this.output): void {
    const context = this.context!;
    const startAt = context.currentTime + delay;
    const source = context.createBufferSource();
    source.buffer = this.noise;
    source.loop = true;
    const filter = context.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.setValueAtTime(from, startAt);
    filter.frequency.exponentialRampToValueAtTime(to, startAt + seconds);
    const gain = context.createGain();
    gain.gain.setValueAtTime(volume, startAt);
    gain.gain.exponentialRampToValueAtTime(0.001, startAt + seconds);
    source.connect(filter).connect(gain).connect(output);
    source.start(startAt, Math.random() * 0.5);
    source.stop(startAt + seconds);
  }

  play(effect: Effect): void {
    if (!this.context || this.isMuted) return;
    const playNotes = (notes: number[], gap: number, volume: number): void => notes.forEach((note, index) => {
      const frequency = 440 * 2 ** (note / 12);
      this.playTone('triangle', frequency, frequency, 0.32, volume, index * gap);
      this.playTone('sine', frequency * 2, frequency * 2, 0.2, volume * 0.4, index * gap);
    });
    switch (effect) {
      case 'jump': return this.playTone('sine', 300, 640, 0.16, 0.25);
      case 'land': return this.playTone('sine', 170, 70, 0.12, 0.3);
      case 'hit':
        this.playTone('triangle', 220, 60, 0.28, 0.5);
        return this.playNoise(1800, 300, 0.16, 0.35);
      case 'glide': return this.playNoise(500, 1500, 0.5, 0.18);
      case 'dive': return this.playNoise(1600, 350, 0.3, 0.26);
      case 'fall': return this.playTone('sine', 720, 120, 0.7, 0.25);
      case 'bounce': return this.playTone('sine', 200, 950, 0.24, 0.32);
      case 'respawn': return playNotes([0, 5], 0.09, 0.14);
      case 'checkpoint': return playNotes([4, 9, 12], 0.08, 0.2);
      case 'finish': return playNotes([0, 4, 7, 12, 16], 0.1, 0.24);
      case 'tick': return playNotes([0], 0, 0.28);
      case 'go': return playNotes([12, 12], 0.02, 0.3);
      case 'click': return this.playTone('sine', 520, 760, 0.07, 0.16);
      case 'win': return playNotes([0, 4, 7, 12, 7, 12, 16], 0.12, 0.22);
      case 'lose': return playNotes([4, 0, -3, -8], 0.18, 0.2);
    }
  }

  /** Plans the tune a moment ahead, has to be called every frame. */
  updateMusic(isExciting: boolean): void {
    const { context } = this;
    if (!context || context.state !== 'running') return;
    if (this.nextStepAt < context.currentTime) this.nextStepAt = context.currentTime + 0.05;
    while (this.nextStepAt < context.currentTime + 0.2) {
      const delay = this.nextStepAt - context.currentTime;
      const [bass, chord] = BARS[Math.floor(this.step / 8) % BARS.length]!;
      const beat = this.step % 8;
      const getFrequency = (note: number): number => 220 * 2 ** (note / 12);
      if (beat % 4 === 0) this.playTone('triangle', getFrequency(bass - 12), getFrequency(bass - 12), 0.28, 0.6, delay, this.musicOutput);
      if (beat % 4 === 2) for (const note of chord) this.playTone('triangle', getFrequency(note), getFrequency(note), 0.12, 0.17, delay, this.musicOutput);
      if (isExciting) {
        if (beat % 4 === 0) this.playTone('sine', 130, 45, 0.12, 0.8, delay, this.musicOutput);
        this.playNoise(7000, 6000, beat % 2 ? 0.03 : 0.05, 0.16, delay, this.musicOutput);
        if (beat % 4 === 2) this.playNoise(1500, 900, 0.09, 0.4, delay, this.musicOutput);
      }
      const note = TUNE[this.step % TUNE.length]!;
      if (note > -99) this.playTone('sine', getFrequency(note), getFrequency(note), 0.2, isExciting ? 0.34 : 0.22, delay, this.musicOutput);
      this.step++;
      this.nextStepAt += STEP_SECONDS;
    }
  }
}
