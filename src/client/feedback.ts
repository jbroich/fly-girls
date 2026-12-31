import type { Body, BodyEvent } from '../shared/body.ts';
import { clamp } from '../shared/math.ts';
import type { Vec3 } from '../shared/math.ts';
import type { Director } from './camera.ts';
import type { Effects } from './effects.ts';
import type { Input } from './input.ts';
import type { PilotPose } from './pilot.ts';
import type { Sound } from './sound.ts';
import type { Word, Words } from './words.ts';

/*
 * Everything that tells a player what has just happened to her: what she sees, hears and feels in her hands.
 * What happens to others is only shown, and heard the less the further away it is.
 */

/** Whoever staggers so soon after an own shove, and so close by, has been hit by it. */
const SHOVE_SHOWS_WITHIN = 0.9;
const SHOVE_REACH = 3.6;
const HEARD_WITHIN = 16;
/** With a hundred pilots somebody is hit all the time. */
const PAUSE_BETWEEN_OTHERS = 90;

interface Tools {
  effects: Effects;
  words: Words;
  sound: Sound;
  director: Director;
  input: Input;
  /** Lets the edge of the picture light up. */
  flash(strength: number): void;
}

function getDistance(first: Vec3, second: Vec3): number {
  return Math.hypot(first.x - second.x, first.y - second.y, first.z - second.z);
}

export class Feedback {
  private readonly tools: Tools;
  private otherHeardAt = 0;

  constructor(tools: Tools) {
    this.tools = tools;
  }

  /** Something has happened to the own pilot. */
  feel(event: BodyEvent, body: Body): void {
    const { effects, words, sound, director, input, flash } = this.tools;
    const { position, facing } = body;
    if (event !== 'out') sound.play(event);
    switch (event) {
      case 'hit':
        effects.addImpact(position, 26);
        words.say('ouch', position, 1.15);
        director.shakeBy(0.62);
        flash(0.85);
        return input.rumble(1, 190);
      case 'shoved':
        effects.addImpact(position);
        words.say('oof', position);
        director.shakeBy(0.42);
        flash(0.5);
        return input.rumble(0.7, 110);
      case 'shove':
        effects.addShove(position, facing);
        return input.rumble(0.25, 25);
      case 'spring':
        effects.addDust(position, 14, 1.4);
        words.say('boing', position, 0.8);
        return input.rumble(0.5, 60);
      case 'bounce':
        effects.addDust(position, 6);
        return input.rumble(0.35, 35);
      case 'bump':
        director.shakeBy(0.14);
        return input.rumble(0.3, 25);
      case 'land': return effects.addDust(position, 9);
      case 'jump': return effects.addDust(position, 4);
      case 'fall': return input.rumble(0.6, 160);
      default:
    }
  }

  /** Another pilot does something new. `body` is the own one, if she is still flying. */
  notice({ action, position, facing }: PilotPose, body: Body | null, focus: Vec3): void {
    const { effects, words, sound, director, input } = this.tools;
    if (action === 'shove') return effects.addShove(position, facing);
    if (action !== 'tumble' && action !== 'stagger') return;
    effects.addImpact(position);
    if (body && hasDoneThat(body, action, position)) {
      effects.addImpact(position, 22);
      words.say(action === 'tumble' ? 'pow' : 'smack', position, 1.1);
      sound.play('smack');
      director.shakeBy(0.24);
      return input.rumble(0.55, 45);
    }
    const now = performance.now();
    const distance = getDistance(position, focus);
    if (distance > HEARD_WITHIN || now - this.otherHeardAt < PAUSE_BETWEEN_OTHERS) return;
    this.otherHeardAt = now;
    sound.play(action === 'tumble' ? 'hit' : 'shoved', { loudness: 0.42 * (1 - distance / HEARD_WITHIN) });
    if (action === 'tumble' && distance < 10) words.say('bonk', position, 0.62);
  }

  /** She has more than before. The more she has, the higher it sounds. */
  gain(worth: number, total: number, position: Vec3): void {
    const { effects, words, sound, input } = this.tools;
    words.say(worth > 1 ? 'two' : 'one', position, 0.9);
    effects.addConfetti(position, 40);
    sound.play('ring', { higher: clamp(total - 1, 0, 9) * 2 });
    input.rumble(0.4, 40);
  }

  say(word: Word, position: Vec3): void {
    this.tools.words.say(word, position);
  }
}

/** The room does not say who has hit whom, but it is easy to tell. */
function hasDoneThat(body: Body, action: PilotPose['action'], position: Vec3): boolean {
  const distance = getDistance(body.position, position);
  if (action === 'stagger') return body.secondsSinceShove < SHOVE_SHOWS_WITHIN && distance < SHOVE_REACH;
  return body.action === 'dive' && distance < 2.2;
}
