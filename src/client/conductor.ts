/*
 * Decides which piece of music belongs to a moment and where in it to be. A round follows its course time:
 * the quiet bars belong to the countdown, bass and drums come in with the start signal, and everybody in
 * the group hears the same bar.
 */

export type PieceName = 'main' | 'race' | 'finale';

/** All recordings start on a bar. Places in them are counted in bars. */
export interface Piece {
  beatsPerMinute: number;
  /** From the end of the loop, the music goes on at its start. */
  loopStart: number;
  loopEnd: number;
  /** Where bass and drums come in after a quiet stretch. */
  drops: readonly number[];
}
export const PIECES: Record<PieceName, Piece> = {
  main: { beatsPerMinute: 134.001, loopStart: 4, loopEnd: 36, drops: [4] },
  // The last drop is where the loop closes.
  race: { beatsPerMinute: 134.272, loopStart: 4, loopEnd: 44, drops: [4, 32, 44] },
  finale: { beatsPerMinute: 136.126, loopStart: 4, loopEnd: 38, drops: [4] },
};
const BEATS_PER_BAR = 4;
/** The main theme only continues where a new phrase starts. */
const BARS_PER_PHRASE = 4;

export interface Cue {
  name: PieceName;
  /** Seconds since the start of the recording, as if it was endless. */
  position: number;
}

export function getBarSeconds(name: PieceName): number {
  return (BEATS_PER_BAR * 60) / PIECES[name].beatsPerMinute;
}

/** Counts the beats of the music, for everything that moves with it. */
export function getBeat({ name, position }: Cue): number {
  return (position / getBarSeconds(name)) * BEATS_PER_BAR;
}

/** Where a position of the endless piece is in the recording, in seconds. */
export function getPlaceInRecording({ name, position }: Cue): number {
  const { loopStart, loopEnd } = PIECES[name];
  const barSeconds = getBarSeconds(name);
  const over = position - loopEnd * barSeconds;
  return over < 0 ? position : loopStart * barSeconds + (over % ((loopEnd - loopStart) * barSeconds));
}

export interface MusicMoment {
  isFlying: boolean;
  /** Counts the rounds of a flight day from 0. */
  round: number;
  /** Whether the last one wins, which is what the finale is for. */
  isLastOneWinning: boolean;
  /** The last seconds of a race against the clock. */
  isHurried: boolean;
  courseTime: number;
  /** Seconds of the own clock. */
  time: number;
}

export class Conductor {
  /** Position of the main theme at time 0 of the own clock, null while a round runs. */
  private mainOffset: number | null = null;
  private mainPosition = 0;
  /** The course time at which the finale took over in a race. */
  private hurriedFrom: number | null = null;

  findCue({ isFlying, round, isLastOneWinning, isHurried, courseTime, time }: MusicMoment): Cue {
    if (!isFlying) {
      this.hurriedFrom = null;
      if (this.mainOffset === null) {
        const phraseSeconds = BARS_PER_PHRASE * getBarSeconds('main');
        // Goes on after a round instead of always starting with the same bars.
        this.mainOffset = Math.ceil(this.mainPosition / phraseSeconds) * phraseSeconds - time;
      }
      this.mainPosition = time + this.mainOffset;
      return { name: 'main', position: this.mainPosition };
    }
    this.mainOffset = null;

    if (isLastOneWinning) return this.followCourse('finale', 0, courseTime);
    if (!isHurried) this.hurriedFrom = null;
    // The change waits for the next beat.
    else this.hurriedFrom ??= Math.ceil(courseTime / getBeatSeconds('race')) * getBeatSeconds('race');
    if (this.hurriedFrom !== null && courseTime >= this.hurriedFrom) return this.followCourse('finale', 0, courseTime - this.hurriedFrom);
    return this.followCourse('race', round, courseTime);
  }

  /** With the start signal at time 0, a drop begins. */
  private followCourse(name: PieceName, round: number, courseTime: number): Cue {
    const { drops } = PIECES[name];
    return { name, position: Math.max(0, drops[round % drops.length]! * getBarSeconds(name) + courseTime) };
  }
}

function getBeatSeconds(name: PieceName): number {
  return getBarSeconds(name) / BEATS_PER_BAR;
}
