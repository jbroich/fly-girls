import { ACTIONS, STEP, createBody, hasReached, stepBody } from './body.ts';
import type { Body } from './body.ts';
import { createBot, steerBot } from './bot.ts';
import type { Bot } from './bot.ts';
import {
  CHECKPOINTS, CUSHIONS, FALL_HEIGHT, FINISH_DISTANCE, RAMP_HEIGHT,
  createCourseState, findPlate, getBridgeProgress, getBridgeRate, getSpawn, isCushionReady,
} from './course.ts';
import type { CourseState } from './course.ts';
import { COLOR_COUNT, HAIR_COUNT, MAX_PILOTS, SKIN_COUNT, cleanName } from './protocol.ts';
import type { ClientMessage, Motion, Phase, PilotLook, PilotView, RoomView, ServerMessage, Settings } from './protocol.ts';

/*
 * One group and its runs. The room knows neither sockets nor the hub, it runs on the server
 * and, for practice with bots, in the browser. Everybody moves her own pilot, the room decides
 * about phases, checkpoints, arrivals and everything pilots change on the course.
 */

export const TIMES = {
  countdownSeconds: 7,
  runSeconds: 180,
  /** What remains for the others once enough have arrived. */
  lastCallSeconds: 40,
};
export const SQUAD_SHARE = 0.6;
const RACE_POINTS = [12, 10, 8, 7, 6, 5, 4, 3, 2, 1, 1, 1];
const BOT_NAMES = ['Aurelia', 'Birte', 'Cleo', 'Dalia', 'Elfi', 'Fenja', 'Gitta', 'Hedi', 'Ilvy', 'Juna', 'Kaja', 'Lotti'];

export interface RoomOptions {
  now(): number;
  random(): number;
  send(pilotId: number, message: ServerMessage): void;
  /** Called once when the host ends the evening. */
  onClose?(): void;
  hasHub: boolean;
  returnUrl: string | null;
  settings: Settings;
}

interface Pilot {
  view: PilotView;
  motion: Motion;
  motionAt: number;
  finishedRank: number;
  bot: { brain: Bot; body: Body } | null;
}

export class Room {
  private readonly options: RoomOptions;
  private pilots: Pilot[] = [];
  private phase: Phase = 'lobby';
  private settings: Settings;
  private course: CourseState = createCourseState();
  private startsAt = 0;
  private endsAt = 0;
  private runCount = 0;
  private nextPilotId = 1;
  private simulatedUntil = 0;
  private isLastCall = false;

  constructor(options: RoomOptions) {
    this.options = options;
    this.settings = { ...options.settings };
    this.fillWithBots();
  }

  // -------------------------------------------------------------- People

  /** Returns the ID of the pilot, or `null` if there is no space. */
  addPilot(name: string, isHost: boolean, isOnline = true): number | null {
    const people = this.pilots.filter((pilot) => !pilot.bot);
    if (people.length >= MAX_PILOTS) return null;
    if (this.pilots.length >= MAX_PILOTS) this.pilots.splice(this.pilots.findIndex((pilot) => pilot.bot), 1);
    const pilotId = this.createPilot(cleanName(name) || 'Pilotin', isHost, isOnline, null);
    this.fillWithBots();
    this.announceRoom();
    return pilotId;
  }

  connectPilot(pilotId: number): void {
    const pilot = this.findPilot(pilotId);
    if (!pilot) return;
    pilot.view.isOnline = true;
    this.options.send(pilotId, { type: 'welcome', pilotId, now: this.options.now(), room: this.createView() });
    this.options.send(pilotId, { type: 'bridge', bridge: this.course.bridge });
    this.course.cushionTouches.forEach((courseTime, index) => {
      if (this.getCourseTime() - courseTime < 5) this.options.send(pilotId, { type: 'cushion', index, courseTime });
    });
    this.announceRoom();
  }

  disconnectPilot(pilotId: number): void {
    const pilot = this.findPilot(pilotId);
    if (!pilot) return;
    pilot.view.isOnline = false;
    this.announceRoom();
  }

  removePilot(pilotId: number): void {
    this.pilots = this.pilots.filter((pilot) => pilot.view.id !== pilotId);
    this.fillWithBots();
    this.announceRoom();
  }

  countOnline(): number {
    return this.pilots.filter((pilot) => !pilot.bot && pilot.view.isOnline).length;
  }

  private findPilot(pilotId: number): Pilot | undefined {
    return this.pilots.find((pilot) => pilot.view.id === pilotId);
  }

  /** If the host is not there, the first person who is takes over. */
  private isActingHost(pilotId: number): boolean {
    const people = this.pilots.filter((pilot) => !pilot.bot && pilot.view.isOnline);
    const actingHost = people.find((pilot) => pilot.view.isHost) ?? people[0];
    return actingHost?.view.id === pilotId;
  }

  private createPilot(name: string, isHost: boolean, isOnline: boolean, brain: Bot | null): number {
    const usedColors = new Set(this.pilots.map((pilot) => pilot.view.look.color));
    const freeColors = Array.from({ length: COLOR_COUNT }, (_, color) => color).filter((color) => !usedColors.has(color));
    const pick = (count: number): number => Math.min(count - 1, Math.floor(this.options.random() * count));
    const look: PilotLook = {
      color: freeColors[brain ? pick(freeColors.length) : 0] ?? pick(COLOR_COUNT),
      hair: pick(HAIR_COUNT),
      skin: pick(SKIN_COUNT),
    };
    const usedPlaces = new Set(this.pilots.map((pilot) => pilot.view.place));
    let place = 0;
    while (usedPlaces.has(place)) place++;
    const id = this.nextPilotId++;
    this.pilots.push({
      view: { id, name, look, isHost, isBot: brain !== null, isOnline, place, checkpointIndex: 0, finishedAfter: null, falls: 0, points: 0 },
      motion: createStartMotion(place),
      motionAt: this.options.now(),
      finishedRank: 0,
      bot: brain ? { brain, body: createBody(place) } : null,
    });
    return id;
  }

  private fillWithBots(): void {
    if (this.phase === 'countdown' || this.phase === 'running') return;
    const people = this.pilots.filter((pilot) => !pilot.bot).length;
    const wanted = Math.min(this.settings.bots, MAX_PILOTS - people);
    let bots = this.pilots.length - people;
    while (bots > wanted) {
      this.pilots.splice(this.pilots.findLastIndex((pilot) => pilot.bot), 1);
      bots--;
    }
    while (bots < wanted) {
      const usedNames = new Set(this.pilots.map((pilot) => pilot.view.name));
      const name = BOT_NAMES.find((candidate) => !usedNames.has(candidate)) ?? 'Pilotin';
      this.createPilot(name, false, true, createBot(this.options.random));
      bots++;
    }
  }

  // -------------------------------------------------------------- Messages

  receive(pilotId: number, message: ClientMessage): void {
    const pilot = this.findPilot(pilotId);
    if (!pilot || pilot.bot) return;
    switch (message.type) {
      case 'motion':
        if (this.phase === 'running' || this.phase === 'results') this.acceptMotion(pilot, message.motion);
        break;
      case 'cushion':
        if (this.phase === 'running') this.touchCushion(message.index, pilot);
        break;
      case 'profile':
        if (this.phase !== 'lobby' && this.phase !== 'results') break;
        pilot.view.look = message.look;
        // The hub decides about names.
        if (!this.options.hasHub && message.name) pilot.view.name = message.name;
        this.announceRoom();
        break;
      case 'settings':
        if ((this.phase !== 'lobby' && this.phase !== 'results') || !this.isActingHost(pilotId)) break;
        this.settings = message.settings;
        this.fillWithBots();
        this.announceRoom();
        break;
      case 'start':
        if ((this.phase === 'lobby' || this.phase === 'results') && this.isActingHost(pilotId)) this.startRun();
        break;
      case 'close':
        if (this.phase === 'results' && this.options.hasHub && this.isActingHost(pilotId)) this.close();
        break;
      case 'ping':
        this.options.send(pilotId, { type: 'pong', sentAt: message.sentAt, now: this.options.now() });
        break;
    }
  }

  private acceptMotion(pilot: Pilot, motion: Motion): void {
    const now = this.options.now();
    const seconds = Math.min(2, (now - pilot.motionAt) / 1000);
    const progress = pilot.motion[2] - motion[2];
    // Nobody gets forward faster than a dive. Backwards is free, that is how pilots come back after a fall.
    if (progress > 12 * seconds + 3 || Math.abs(motion[0]) > 200) return;
    pilot.motion = motion;
    pilot.motionAt = now;
    this.checkProgress(pilot);
  }

  private touchCushion(index: number, pilot: Pilot | null): void {
    const cushion = CUSHIONS[index];
    const courseTime = this.getCourseTime();
    if (!cushion || !isCushionReady(this.course, index, courseTime)) return;
    if (pilot && Math.hypot(pilot.motion[0] - cushion.x, pilot.motion[2] + cushion.distance) > 5) return;
    this.course.cushionTouches[index] = courseTime;
    this.announce({ type: 'cushion', index, courseTime });
  }

  // -------------------------------------------------------------- Run

  getCourseTime(): number {
    return (this.options.now() - this.startsAt) / 1000;
  }

  getPhase(): Phase {
    return this.phase;
  }

  private startRun(): void {
    this.phase = 'lobby';
    this.fillWithBots();
    this.phase = 'countdown';
    this.course = createCourseState();
    this.isLastCall = false;
    this.startsAt = this.options.now() + TIMES.countdownSeconds * 1000;
    this.endsAt = this.startsAt + TIMES.runSeconds * 1000;
    this.simulatedUntil = -TIMES.countdownSeconds;
    this.pilots.forEach((pilot, place) => {
      Object.assign(pilot.view, { place, checkpointIndex: 0, finishedAfter: null, falls: 0 });
      pilot.finishedRank = 0;
      pilot.motion = createStartMotion(place);
      pilot.motionAt = this.startsAt;
      if (pilot.bot) pilot.bot = { brain: createBot(this.options.random), body: createBody(place) };
    });
    this.announceRoom();
    this.announce({ type: 'bridge', bridge: this.course.bridge });
  }

  /** The pilots who count: people who are there, and bots. */
  private getActivePilots(): Pilot[] {
    return this.pilots.filter((pilot) => pilot.view.isOnline || pilot.view.finishedAfter !== null);
  }

  private getGoal(): number {
    return Math.max(1, Math.ceil(this.getActivePilots().length * SQUAD_SHARE));
  }

  private checkProgress(pilot: Pilot): void {
    if (this.phase !== 'running') return;
    const { view, motion } = pilot;
    const position = { x: motion[0], y: motion[1], z: motion[2] };
    if (motion[1] < FALL_HEIGHT + 1.5) pilot.motionAt = this.options.now();
    const isGrounded = motion[8] === 1;
    const next = CHECKPOINTS[view.checkpointIndex + 1];
    if (next && isGrounded && hasReached(position, next.distance, next.height)) {
      view.checkpointIndex++;
      this.announceRoom();
    }
    const isAtFinish = -position.z >= FINISH_DISTANCE && position.y > RAMP_HEIGHT - 0.8;
    if (view.finishedAfter === null && !next && isAtFinish) {
      view.finishedAfter = this.getCourseTime();
      pilot.finishedRank = this.pilots.filter((other) => other.view.finishedAfter !== null).length;
      this.announce({ type: 'finish', pilotId: view.id, rank: pilot.finishedRank });
      this.callLastPilots();
      this.announceRoom();
    }
  }

  private callLastPilots(): void {
    const finished = this.pilots.filter((pilot) => pilot.view.finishedAfter !== null).length;
    if (this.isLastCall || finished < this.getGoal()) return;
    this.isLastCall = true;
    this.endsAt = Math.min(this.endsAt, this.options.now() + TIMES.lastCallSeconds * 1000);
  }

  /** Has to be called regularly, about twenty times per second. */
  update(): void {
    if (this.phase === 'countdown' && this.getCourseTime() >= 0) {
      this.phase = 'running';
      this.announceRoom();
    }
    if (this.phase === 'countdown' || this.phase === 'running') {
      this.updateBridge();
      this.moveBots();
      const active = this.getActivePilots();
      const isEveryoneThere = active.length > 0 && active.every((pilot) => pilot.view.finishedAfter !== null);
      if (this.phase === 'running' && (isEveryoneThere || this.options.now() >= this.endsAt)) this.finishRun();
    }
    if (this.phase !== 'lobby' && this.phase !== 'closed') {
      this.announce({
        type: 'motions',
        now: this.options.now(),
        motions: this.pilots.filter((pilot) => pilot.view.isOnline).map((pilot) => [pilot.view.id, ...pilot.motion]),
      });
    }
  }

  private updateBridge(): void {
    const courseTime = this.getCourseTime();
    const occupied = new Set<number>();
    for (const pilot of this.getActivePilots()) {
      const plate = findPlate({ x: pilot.motion[0], y: pilot.motion[1], z: pilot.motion[2] });
      if (plate >= 0) occupied.add(plate);
    }
    const progress = getBridgeProgress(this.course.bridge, courseTime);
    const rate = progress >= 1 ? 0 : getBridgeRate(occupied.size, this.getActivePilots().length);
    if (rate === this.course.bridge.rate) return;
    this.course.bridge = { progress, rate, since: courseTime };
    this.announce({ type: 'bridge', bridge: this.course.bridge });
  }

  private moveBots(): void {
    const courseTime = this.getCourseTime();
    // After a hiccup, bots skip the time instead of blocking the room to catch up.
    this.simulatedUntil = Math.max(this.simulatedUntil, courseTime - 0.5);
    const everyone = this.pilots.map((pilot) => ({
      pilot,
      position: pilot.bot?.body.position ?? { x: pilot.motion[0], y: pilot.motion[1], z: pilot.motion[2] },
      velocity: pilot.bot?.body.velocity ?? { x: pilot.motion[3], y: pilot.motion[4], z: pilot.motion[5] },
      facing: pilot.bot?.body.facing ?? pilot.motion[6],
      action: pilot.bot?.body.action ?? ACTIONS[pilot.motion[7]] ?? 'move',
    }));
    while (this.simulatedUntil + STEP <= courseTime) {
      this.simulatedUntil += STEP;
      for (const pilot of this.pilots) {
        if (!pilot.bot) continue;
        const { brain, body } = pilot.bot;
        const neighbors = everyone.filter((other) => other.pilot !== pilot);
        const controls = this.simulatedUntil < 0
          ? { moveX: 0, moveZ: 0, jump: false, dive: false, shove: false }
          : steerBot(brain, body, pilot.view.place, this.simulatedUntil, this.course, this.settings.mode === 'race' ? neighbors : []);
        stepBody(body, controls, this.simulatedUntil, this.course, neighbors);
        for (const entry of everyone) {
          if (entry.pilot !== pilot) continue;
          entry.position = body.position;
          entry.action = body.action;
          entry.facing = body.facing;
        }
        if (body.events.includes('fall')) pilot.view.falls++;
        for (const index of body.touchedCushions) {
          this.announce({ type: 'cushion', index, courseTime: this.course.cushionTouches[index]! });
        }
        pilot.motion = createMotion(body);
        this.checkProgress(pilot);
      }
    }
  }

  private finishRun(): void {
    this.phase = 'results';
    this.runCount++;
    const finished = this.pilots.filter((pilot) => pilot.view.finishedAfter !== null);
    const hasSquadPassed = finished.length >= this.getGoal();
    for (const pilot of this.pilots) {
      if (this.settings.mode === 'race') pilot.view.points += pilot.finishedRank > 0 ? (RACE_POINTS[pilot.finishedRank - 1] ?? 1) : 0;
      else if (hasSquadPassed) pilot.view.points += finished.length === this.getActivePilots().length ? 15 : 10;
    }
    this.announceRoom();
  }

  private close(): void {
    this.phase = 'closed';
    this.announceRoom();
    this.options.onClose?.();
  }

  closeByServer(): void {
    if (this.phase !== 'closed') this.close();
  }

  // -------------------------------------------------------------- Views

  createView(): RoomView {
    return {
      phase: this.phase,
      settings: this.settings,
      pilots: this.pilots.map((pilot) => ({ ...pilot.view, isHost: this.isActingHost(pilot.view.id) })),
      startsAt: this.startsAt,
      endsAt: this.endsAt,
      goal: this.getGoal(),
      runCount: this.runCount,
      hasHub: this.options.hasHub,
      returnUrl: this.options.returnUrl,
    };
  }

  private announceRoom(): void {
    this.announce({ type: 'room', room: this.createView() });
  }

  private announce(message: ServerMessage): void {
    for (const pilot of this.pilots) {
      if (!pilot.bot && pilot.view.isOnline) this.options.send(pilot.view.id, message);
    }
  }
}

function createStartMotion(place: number): Motion {
  const spawn = getSpawn(0, place);
  return [spawn.x, spawn.y, spawn.z, 0, 0, 0, 0, 0, 1];
}

export function createMotion(body: Body): Motion {
  const round = (amount: number): number => Math.round(amount * 1000) / 1000;
  const { position, velocity } = body;
  return [
    round(position.x), round(position.y), round(position.z),
    round(velocity.x), round(velocity.y), round(velocity.z),
    round(body.facing), ACTIONS.indexOf(body.action), body.isGrounded ? 1 : 0,
  ];
}
