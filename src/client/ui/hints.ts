/** Long enough to read a line while running. */
const READ_SECONDS = 5;
/** Whoever still stands at the same place after that may need it once more. */
const REPEAT_SECONDS = 20;

/** Hints stand in front of the way, so each of them goes away as soon as it has been read. */
export class HintReader {
  private round = '';
  private readonly shownSince = new Map<string, number>();

  /** The same hint while there is time to read it, and nothing afterwards. */
  read(hint: string, round: string, courseTime: number): string {
    if (round !== this.round) {
      this.round = round;
      this.shownSince.clear();
    }
    if (!hint) return '';
    const since = this.shownSince.get(hint);
    if (since === undefined || courseTime - since > REPEAT_SECONDS) this.shownSince.set(hint, courseTime);
    return courseTime - this.shownSince.get(hint)! < READ_SECONDS ? hint : '';
  }
}
