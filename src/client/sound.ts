import type { Cue } from './conductor.ts';
import { MusicPlayer } from './music.ts';

/* All effects are made here, only the music is recorded. */

export type Effect = 'jump' | 'land' | 'hit' | 'glide' | 'dive' | 'fall' | 'bounce' | 'bump' | 'spring' | 'shove' | 'shoved' | 'respawn' | 'checkpoint' | 'finish' | 'tick' | 'go' | 'click' | 'win' | 'lose' | 'out' | 'puff' | 'warn' | 'backfire' | 'thunder' | 'door' | 'stamp' | 'signal' | 'drop' | 'ready' | 'switch' | 'ring' | 'scarf' | 'robbed' | 'punch' | 'smack' | 'siren' | 'crate' | 'pling' | 'splash' | 'tock' | 'alarm' | 'crunch' | 'blower';

export interface Playing {
  /** 1 for what happens to the own pilot, less for everything further away. */
  loudness?: number;
  /** So many half tones higher, for something that is counted. */
  higher?: number;
}

const EFFECT_VOLUME = 0.8;
const MUSIC_VOLUME = 0.5;

export class Sound {
  isMuted = false;
  private context: AudioContext | null = null;
  /** Everything, for muting. */
  private master!: GainNode;
  private output!: GainNode;
  private musicOutput!: GainNode;
  private noise!: AudioBuffer;
  private readonly music = new MusicPlayer();
  /** Applies to the effect that is being played right now. */
  private loudness = 1;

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
    this.master = context.createGain();
    this.master.connect(context.destination);
    // Only for the effects: the music is already mixed and would get quieter with every shove.
    const limiter = context.createDynamicsCompressor();
    limiter.connect(this.master);
    this.output = context.createGain();
    this.output.gain.value = EFFECT_VOLUME;
    this.output.connect(limiter);
    this.musicOutput = context.createGain();
    this.musicOutput.gain.value = MUSIC_VOLUME;
    this.musicOutput.connect(this.master);
    // In a hidden tab, nothing calls for the next piece.
    document.addEventListener('visibilitychange', () => void (document.hidden ? context.suspend() : context.resume()));
    this.setMuted(this.isMuted);
    this.noise = context.createBuffer(1, context.sampleRate, context.sampleRate);
    const samples = this.noise.getChannelData(0);
    for (let index = 0; index < samples.length; index++) samples[index] = Math.random() * 2 - 1;
  }

  setMuted(isMuted: boolean): void {
    this.isMuted = isMuted;
    if (this.context) this.master.gain.setTargetAtTime(isMuted ? 0 : 1, this.context.currentTime, 0.02);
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
    gain.gain.linearRampToValueAtTime(volume * this.loudness, startAt + 0.008);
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
    gain.gain.setValueAtTime(volume * this.loudness, startAt);
    gain.gain.exponentialRampToValueAtTime(0.001, startAt + seconds);
    source.connect(filter).connect(gain).connect(output);
    source.start(startAt, Math.random() * 0.5);
    source.stop(startAt + seconds);
  }

  play(effect: Effect, { loudness = 1, higher = 0 }: Playing = {}): void {
    if (!this.context || this.isMuted) return;
    this.loudness = loudness;
    const playNotes = (notes: number[], gap: number, volume: number): void => notes.forEach((note, index) => {
      // In F major, so that they fit the music.
      const frequency = 349.23 * 2 ** ((note + higher) / 12);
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
      case 'bump':
        this.playTone('sine', 260, 120, 0.13, 0.34);
        return this.playNoise(900, 400, 0.05, 0.2);
      case 'shove': return this.playNoise(700, 2200, 0.14, 0.3);
      case 'shoved':
        this.playTone('triangle', 300, 90, 0.2, 0.42);
        return this.playTone('sine', 620, 240, 0.32, 0.2, 0.05);
      case 'spring':
        this.playTone('triangle', 160, 1250, 0.38, 0.3);
        return this.playTone('sine', 320, 1700, 0.3, 0.18, 0.05);
      case 'respawn': return playNotes([0, 5], 0.09, 0.14);
      case 'checkpoint': return playNotes([4, 7, 12], 0.08, 0.24);
      case 'finish': return playNotes([0, 4, 7, 12, 16], 0.1, 0.24);
      case 'tick': return playNotes([0], 0, 0.28);
      case 'go': return playNotes([12, 12], 0.02, 0.3);
      case 'click': return this.playTone('sine', 520, 760, 0.07, 0.16);
      case 'switch': return this.playTone('sine', 760, 620, 0.06, 0.12);
      case 'ready': return this.playTone('sine', 880, 1180, 0.09, 0.1);
      case 'door':
        this.playNoise(2600, 500, 0.18, 0.45);
        this.playTone('triangle', 190, 70, 0.2, 0.4);
        return this.playTone('sine', 95, 55, 0.25, 0.35, 0.2);
      case 'stamp':
        this.playTone('sine', 130, 34, 0.32, 0.7);
        return this.playNoise(600, 140, 0.14, 0.4);
      case 'signal': return playNotes([12, 19, 12, 19], 0.075, 0.2);
      case 'drop':
        this.playNoise(900, 120, 0.5, 0.4);
        return this.playTone('sine', 300, 60, 0.5, 0.35);
      case 'out': return playNotes([12, 7, 3, -5], 0.13, 0.2);
      case 'puff': return this.playNoise(300, 1300, 0.55, 0.4);
      case 'warn':
        for (const delay of [0, 0.09, 0.15, 0.27, 0.33]) this.playNoise(5200, 2600, 0.035, 0.12, delay);
        return this.playTone('sawtooth', 90, 180, 0.5, 0.05);
      case 'backfire':
        this.playTone('sine', 190, 40, 0.28, 0.55);
        return this.playNoise(1500, 260, 0.34, 0.5);
      case 'thunder':
        this.playNoise(4200, 500, 0.16, 0.6);
        this.playNoise(240, 55, 1.5, 1.1, 0.04);
        return this.playTone('sine', 110, 28, 0.9, 0.5);
      case 'ring': return playNotes([12, 19, 24], 0.05, 0.2);
      case 'scarf':
        this.playNoise(900, 3200, 0.18, 0.25);
        return playNotes([7, 12, 16, 19], 0.05, 0.22);
      case 'robbed':
        this.playNoise(3000, 600, 0.22, 0.3);
        return playNotes([7, 3, -2], 0.09, 0.22);
      case 'punch':
        this.playNoise(500, 1700, 0.12, 0.35);
        return this.playTone('sine', 240, 80, 0.16, 0.4, 0.08);
      case 'smack':
        this.playNoise(2600, 700, 0.09, 0.6);
        this.playTone('square', 330, 90, 0.12, 0.16);
        return playNotes([12, 19], 0.05, 0.16);
      case 'siren':
        for (let turn = 0; turn < 3; turn++) {
          this.playTone('square', 740, 760, 0.13, 0.09, turn * 0.3);
          this.playTone('square', 554, 560, 0.13, 0.09, turn * 0.3 + 0.15);
        }
        return this.playNoise(120, 420, 0.9, 0.5);
      case 'crate':
        this.playTone('sine', 95, 45, 0.24, 0.5);
        return this.playNoise(420, 120, 0.3, 0.35);
      case 'pling':
        this.playTone('square', 988, 1318, 0.07, 0.07);
        this.playTone('square', 1318, 1318, 0.22, 0.08, 0.07);
        return this.playTone('triangle', 196, 98, 0.1, 0.3);
      case 'splash':
        this.playNoise(900, 3800, 0.45, 0.34);
        return this.playNoise(3200, 1400, 0.7, 0.16, 0.12);
      case 'tock': return this.playTone('square', 1180, 900, 0.035, 0.09);
      case 'alarm':
        for (let stroke = 0; stroke < 16; stroke++) this.playTone('square', stroke % 2 ? 1480 : 1760, stroke % 2 ? 1480 : 1760, 0.06, 0.1, stroke * 0.055);
        this.playTone('sine', 150, 38, 0.5, 0.6);
        return this.playNoise(1500, 240, 0.4, 0.4);
      case 'crunch':
        this.playNoise(1900, 500, 0.09, 0.4);
        return this.playNoise(2600, 700, 0.1, 0.34, 0.08);
      case 'blower':
        this.playTone('sawtooth', 392, 440, 0.34, 0.09);
        return this.playTone('square', 196, 220, 0.34, 0.06);
      case 'win': return playNotes([0, 4, 7, 12, 7, 12, 16], 0.12, 0.22);
      case 'lose': return playNotes([4, 2, 0, -5], 0.18, 0.2);
    }
  }

  /** Has to be called every frame. */
  updateMusic(cue: Cue): void {
    // Whoever plays without sound does not have to load the music.
    if (this.isMuted) return;
    this.music.load(cue.name);
    if (this.context?.state === 'running') this.music.follow(cue, this.context, this.musicOutput);
  }
}
