import type { RoomView } from '../shared/protocol.ts';
import { CURTAIN_SECONDS } from './ui/break.ts';

/**
 * What the picture shows. One leads to the next without anybody pressing a button: flight, cheer, curtain,
 * and the next flight. After the last round there is a ceremony, and from there the way back to the menu.
 */
export type Scene = 'menu' | 'flight' | 'cheer' | 'curtain' | 'ceremony';

/** After a round everybody dances for a moment, then the curtain closes. */
export const CHEER_SECONDS = 2.5;

/** Knows which scene belongs to the state of the room, and when the picture has to change. */
export class SceneGuide {
  scene: Scene | null = null;
  /** Whether she has gone from the ceremony to the menu. */
  isAtHangar = false;
  private flight = '';

  /** Goes on to what has to be seen now. Returns whether that is something else than before. */
  follow(view: RoomView, secondsSinceEnd: number): boolean {
    const scene = this.find(view, secondsSinceEnd);
    // Whoever only watches may start a new flight day right away. That is a flight as well, but at another place.
    const flight = scene === 'flight' ? `${view.startsAt} ${view.level}` : '';
    if (scene === this.scene && flight === this.flight) return false;
    this.scene = scene;
    this.flight = flight;
    if (scene === 'flight') this.isAtHangar = false;
    return true;
  }

  private find(view: RoomView, secondsSinceEnd: number): Scene {
    if (view.phase === 'lobby') return 'menu';
    if (view.phase === 'countdown' || view.phase === 'running') return 'flight';
    if (view.phase === 'closed') return 'ceremony';
    if (secondsSinceEnd < CHEER_SECONDS + CURTAIN_SECONDS && (this.scene === 'flight' || this.scene === 'cheer')) return 'cheer';
    if (!view.isDayOver) return 'curtain';
    return this.isAtHangar ? 'menu' : 'ceremony';
  }
}
