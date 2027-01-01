/*
 * The game takes the whole screen by itself. Browsers only allow that while somebody presses something,
 * so it happens with the first tap, click or key, whatever that one is for.
 */

/** What a browser has to offer for it. On an iPhone, only videos may fill the screen. */
export interface Display {
  isAvailable: boolean;
  isFull(): boolean;
  enter(): Promise<void>;
  leave(): Promise<void>;
}

export class FullScreen {
  private readonly display: Display;
  private readonly saveChoice: (isWindowed: boolean) => void;
  /** What she has chosen with the button. Holds until she chooses something else. */
  private isWindowed: boolean;
  /** She has left with Escape or a gesture, so the next click must not bring her right back. */
  private hasLeft = false;
  private isEntering = false;
  private wasFull = false;

  constructor(display: Display, isWindowed: boolean, saveChoice: (isWindowed: boolean) => void) {
    this.display = display;
    this.isWindowed = isWindowed;
    this.saveChoice = saveChoice;
  }

  get isAvailable(): boolean {
    return this.display.isAvailable;
  }

  /** Has to be called while the browser still knows that somebody has pressed something. */
  enterByItself(): void {
    if (this.isWindowed || this.hasLeft) return;
    void this.enter();
  }

  async toggle(): Promise<void> {
    const isLeaving = this.display.isFull();
    this.isWindowed = isLeaving;
    this.hasLeft = false;
    this.saveChoice(isLeaving);
    if (isLeaving) await this.display.leave().catch(() => {});
    else await this.enter();
  }

  /** A new flight day, or back from another tab: whoever has left with Escape only did so for a moment. */
  forgetLeaving(): void {
    this.hasLeft = false;
  }

  /** Called whenever the browser has gone into full screen or out of it. */
  noticeChange(): void {
    const isFull = this.display.isFull();
    if (this.wasFull && !isFull) this.hasLeft = true;
    this.wasFull = isFull;
  }

  private async enter(): Promise<void> {
    if (!this.display.isAvailable || this.isEntering || this.display.isFull()) return;
    this.isEntering = true;
    // Some browsers refuse one kind of event and accept the next one, so a refusal changes nothing.
    await this.display.enter().catch(() => {});
    this.isEntering = false;
  }
}

/** The whole page, because everything around the picture has to come along. */
export function createDisplay(page: Document): Display {
  return {
    isAvailable: page.fullscreenEnabled === true,
    isFull: () => page.fullscreenElement !== null,
    enter: () => page.documentElement.requestFullscreen({ navigationUI: 'hide' }),
    leave: () => page.exitFullscreen(),
  };
}

/** Shortcuts of the browser and keys that only move the focus are not meant for the game. */
export function isMeantForGame({ key, repeat, ctrlKey, altKey, metaKey, shiftKey }: Pick<KeyboardEvent, 'key' | 'repeat' | 'ctrlKey' | 'altKey' | 'metaKey' | 'shiftKey'>): boolean {
  if (repeat || ctrlKey || altKey || metaKey || shiftKey) return false;
  return key === 'Enter' || key.startsWith('Arrow') || key.length === 1;
}
