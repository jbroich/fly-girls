import { ACTIONS, STEP, createBody, stepBody } from './body.ts';
import type { Body, Neighbor } from './body.ts';
import { createBot, steerBot } from './bot.ts';
import type { Bot } from './bot.ts';
import { createLevelState } from './level.ts';
import type { Level, LevelId, LevelState } from './level.ts';
import { getPace } from './levels/evening.ts';
import { FLIGHT_DAY, LEVELS } from './levels/index.ts';
import { CUSHIONS, isCushionReady } from './levels/morning.ts';
import { COLOR_COUNT, HAIR_COUNT, MAX_PILOTS, SKIN_COUNT, cleanName } from './protocol.ts';
import type { ClientMessage, Motion, Phase, PilotLook, RoomView, ServerMessage, Settings } from './protocol.ts';
import { countSpares, getFeathers, rankPilots } from './ranking.ts';
import { judgeEvening } from './rules/evening.ts';
import { judgeMorning } from './rules/morning.ts';
import type { Pilot, Round } from './rules/round.ts';
import { blowPuff, judgeStorm, takeOut } from './rules/storm.ts';

/*
 * One group and its flight days. The room knows neither sockets nor the hub, it runs on the server
 * and, for practice with bots, in the browser. Everybody moves her own pilot, the room decides
 * about phases, places, feathers and everything pilots change in a level.
 */

export const TIMES = {
  countdownSeconds: 7,
  /** Between two rounds of a flight day, enough to read the places. */
  breakSeconds: 13,
};
export const DEFAULT_SETTINGS: Settings = { plan: 'day', crowd: 16 };
const BOT_NAMES = [
  'Aurelia', 'Birte', 'Cleo', 'Dalia', 'Elfi', 'Fenja', 'Gitta', 'Hedi', 'Ilvy', 'Juna', 'Kaja', 'Lotti',
  'Maren', 'Nele', 'Oda', 'Pippa', 'Ronja', 'Smilla', 'Tilda', 'Ulla', 'Vroni', 'Wanda', 'Xenia', 'Zora',
];
const JUDGES: Record<LevelId, (round: Round) => void> = { morning: judgeMorning, evening: judgeEvening, storm: judgeStorm };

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

export class Room {
  private readonly options: RoomOptions;
  private pilots: Pilot[] = [];
  private phase: Phase = 'lobby';
  private settings: Settings;
  private levels: readonly LevelId[] = FLIGHT_DAY;
  private roundIndex = 0;
  private isDayOver = true;
  private level: Level = LEVELS.morning;
  private state: LevelState = createLevelState();
  private startsAt = 0;
  private endsAt = 0;
  private nextAt: number | null = null;
  private runCount = 0;
  private nextPilotId = 1;
  private simulatedUntil = 0;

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
    if (this.pilots.length >= MAX_PILOTS) this.pilots.splice(this.pilots.findLastIndex((pilot) => pilot.bot), 1);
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
    if (this.phase === 'countdown' || this.phase === 'running') {
      const { parcels, tilt, puffs, cushionTouches } = this.state;
      this.options.send(pilotId, { type: 'state', change: { parcels, tilt, puffs, cushionTouches } });
    }
    this.announceRoom();
  }

  disconnectPilot(pilotId: number): void {
    const pilot = this.findPilot(pilotId);
    if (!pilot) return;
    pilot.view.isOnline = false;
    pilot.offlineSince = this.options.now();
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
    const pick = (count: number): number => Math.min(count - 1, Math.floor(this.options.random() * count));
    // With more pilots than colors, the rarest colors come next.
    const countColor = (color: number): number => this.pilots.filter((pilot) => pilot.view.look.color === color).length;
    const colors = Array.from({ length: COLOR_COUNT }, (_, color) => color);
    const fewest = Math.min(...colors.map(countColor));
    const freeColors = colors.filter((color) => countColor(color) === fewest);
    const look: PilotLook = { color: freeColors[brain ? pick(freeColors.length) : 0]!, hair: pick(HAIR_COUNT), skin: pick(SKIN_COUNT) };
    const usedPlaces = new Set(this.pilots.map((pilot) => pilot.view.place));
    let place = 0;
    while (usedPlaces.has(place)) place++;
    const isRunning = this.phase === 'countdown' || this.phase === 'running';
    const id = this.nextPilotId++;
    this.pilots.push({
      view: {
        id, name, look, isHost, isBot: brain !== null, isOnline, place, checkpointIndex: 0, finishedAfter: null,
        // Whoever comes too late for a level where a fall is the end watches from a cloud.
        outAfter: this.phase === 'running' && this.level.isKnockout ? 0 : null,
        score: 0, spares: 0, rank: 0, gained: 0, feathers: 0, points: 0, isChampion: false,
      },
      motion: this.createStartMotion(place),
      motionAt: isRunning ? Math.max(this.startsAt, this.options.now()) : this.options.now(),
      handsFreeAt: 0,
      puffedAt: 0,
      offlineSince: -Infinity,
      bot: brain ? { brain, body: createBody(this.level, this.state, place) } : null,
    });
    return id;
  }

  private createStartMotion(place: number): Motion {
    const spawn = this.level.getSpawn(0, place, this.state);
    return [spawn.x, spawn.y, spawn.z, 0, 0, 0, this.level.getFacing(place, this.state), 0, 1];
  }

  private fillWithBots(): void {
    // During a flight day, nobody new joins and nobody who has feathers leaves.
    if (this.phase === 'countdown' || this.phase === 'running' || !this.isDayOver) return;
    const people = this.pilots.filter((pilot) => !pilot.bot).length;
    const wanted = Math.max(0, this.settings.crowd - people);
    let bots = this.pilots.length - people;
    while (bots > wanted) {
      this.pilots.splice(this.pilots.findLastIndex((pilot) => pilot.bot), 1);
      bots--;
    }
    while (bots < wanted) {
      const usedNames = new Set(this.pilots.map((pilot) => pilot.view.name));
      const freeNames = BOT_NAMES.filter((candidate) => !usedNames.has(candidate));
      const name = freeNames[Math.floor(this.options.random() * freeNames.length)] ?? 'Pilotin';
      this.createPilot(name, false, true, createBot(this.options.random));
      bots++;
    }
  }

  // -------------------------------------------------------------- Messages

  receive(pilotId: number, message: ClientMessage): void {
    const pilot = this.findPilot(pilotId);
    if (!pilot || pilot.bot) return;
    const isBetweenDays = this.phase === 'lobby' || (this.phase === 'results' && this.isDayOver);
    switch (message.type) {
      case 'motion':
        if (this.phase === 'running' || this.phase === 'results') this.acceptMotion(pilot, message.motion);
        break;
      case 'cushion':
        if (this.phase === 'running' && this.level.id === 'morning') this.touchCushion(message.index, pilot);
        break;
      case 'puff':
        if (this.phase === 'running' && this.level.isKnockout) blowPuff(pilot, this.createRound());
        break;
      case 'profile':
        if (this.phase !== 'lobby' && this.phase !== 'results') break;
        pilot.view.look = message.look;
        // The hub decides about names.
        if (!this.options.hasHub && message.name) pilot.view.name = message.name;
        this.announceRoom();
        break;
      case 'settings':
        if (!isBetweenDays || !this.isActingHost(pilotId)) break;
        this.settings = message.settings;
        this.fillWithBots();
        this.announceRoom();
        break;
      case 'start':
        if ((this.phase === 'lobby' || this.phase === 'results') && this.isActingHost(pilotId)) this.startNextRound();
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
    const action = ACTIONS[motion[7]];
    // Nobody gets forward faster than a dive. In the race, coming back after a fall is free, because it only costs way.
    const moved = this.level.id === 'morning' ? pilot.motion[2] - motion[2] : Math.hypot(motion[0] - pilot.motion[0], motion[2] - pilot.motion[2]);
    const isComingBack = this.level.id !== 'morning' && (action === 'respawn' || action === 'ride');
    if ((moved > 14 * seconds + 3 && !isComingBack) || Math.abs(motion[0]) > 200) return;
    const wasComingBack = ACTIONS[pilot.motion[7]] === 'respawn';
    pilot.motion = motion;
    pilot.motionAt = now;
    if (this.phase !== 'running') return;
    if (action === 'respawn' && !wasComingBack) this.noteFall(pilot);
    else if (action === 'ride' && this.level.isKnockout) takeOut(pilot, this.createRound());
  }

  private noteFall(pilot: Pilot): void {
    if (!this.level.isKnockout) return;
    if (pilot.view.spares <= 0) return takeOut(pilot, this.createRound());
    pilot.view.spares--;
    this.announce({ type: 'news', about: 'spare', pilotId: pilot.view.id, worth: pilot.view.spares });
    this.announceRoom();
  }

  private touchCushion(index: number, pilot: Pilot): void {
    const cushion = CUSHIONS[index];
    const courseTime = this.getCourseTime();
    if (!cushion || !isCushionReady(this.state, index, courseTime)) return;
    if (Math.hypot(pilot.motion[0] - cushion.x, pilot.motion[2] + cushion.distance) > 5) return;
    this.state.cushionTouches[index] = courseTime;
    this.announce({ type: 'cushion', index, courseTime });
  }

  // -------------------------------------------------------------- Rounds

  getCourseTime(): number {
    return (this.options.now() - this.startsAt) / 1000;
  }

  getPhase(): Phase {
    return this.phase;
  }

  private createRound(): Round {
    return {
      level: this.level,
      state: this.state,
      courseTime: this.getCourseTime(),
      now: this.options.now(),
      pilots: this.pilots,
      random: this.options.random,
      announce: (message) => this.announce(message),
      announceRoom: () => this.announceRoom(),
      endWithin: (seconds) => (this.endsAt = Math.min(this.endsAt, this.options.now() + seconds * 1000)),
    };
  }

  private startNextRound(): void {
    if (this.isDayOver) {
      this.fillWithBots();
      this.levels = this.settings.plan === 'day' ? FLIGHT_DAY : [this.settings.plan];
      this.roundIndex = 0;
      for (const { view } of this.pilots) view.feathers = 0;
    } else this.roundIndex++;
    this.isDayOver = false;
    this.phase = 'countdown';
    this.nextAt = null;
    this.level = LEVELS[this.levels[this.roundIndex]!];
    const flying = this.pilots.filter(({ view }) => view.isOnline);
    this.state = this.level.createState(1 + Math.floor(this.options.random() * 1e6), Math.max(1, flying.length));
    this.startsAt = this.options.now() + TIMES.countdownSeconds * 1000;
    this.endsAt = this.startsAt + this.level.seconds * 1000;
    this.simulatedUntil = -TIMES.countdownSeconds;

    const leaders = this.isFinal() ? [...flying].sort((first, second) => second.view.feathers - first.view.feathers).slice(0, countSpares(flying.length)) : [];
    // Pilots who are not there must not leave gaps on the grid.
    const grid = [...shuffle(flying, this.options.random), ...this.pilots.filter(({ view }) => !view.isOnline)];
    grid.forEach((pilot, place) => {
      const spares = leaders.includes(pilot) ? 1 : 0;
      Object.assign(pilot.view, { place, checkpointIndex: 0, finishedAfter: null, outAfter: null, score: 0, spares, rank: 0, gained: 0 });
      pilot.motion = this.createStartMotion(place);
      pilot.motionAt = this.startsAt;
      pilot.handsFreeAt = 0;
      if (pilot.bot) pilot.bot = { brain: createBot(this.options.random), body: createBody(this.level, this.state, place, spares) };
    });
    this.announceRoom();
  }

  private isFinal(): boolean {
    return this.levels.length > 1 && this.roundIndex === this.levels.length - 1;
  }

  /** Has to be called regularly, about twenty times per second. */
  update(): void {
    if (this.phase === 'countdown' && this.getCourseTime() >= 0) {
      this.phase = 'running';
      this.announceRoom();
    }
    if (this.phase === 'countdown' || this.phase === 'running') this.moveBots();
    if (this.phase === 'running') {
      JUDGES[this.level.id](this.createRound());
      if (this.options.now() >= this.endsAt) this.finishRound();
    }
    // Without anybody there, the next round waits.
    if (this.phase === 'results' && this.nextAt !== null && this.options.now() >= this.nextAt && this.countOnline() > 0) this.startNextRound();
    if (this.phase !== 'lobby' && this.phase !== 'closed') {
      this.announce({
        type: 'motions',
        now: this.options.now(),
        motions: this.pilots.filter(({ view }) => view.isOnline && view.outAfter === null).map((pilot) => [pilot.view.id, ...pilot.motion]),
      });
    }
  }

  private moveBots(): void {
    const { level, state } = this;
    const courseTime = this.getCourseTime();
    // After a hiccup, bots skip the time instead of blocking the room to catch up.
    this.simulatedUntil = Math.max(this.simulatedUntil, courseTime - 0.5);
    const everyone = this.pilots.filter(({ view }) => view.isOnline && view.outAfter === null).map((pilot): { pilot: Pilot; neighbor: Neighbor } => ({
      pilot, neighbor: pilot.bot ? createNeighbor(pilot.view.id, pilot.bot.body) : readNeighbor(pilot.view.id, pilot.motion),
    }));
    while (this.simulatedUntil + STEP <= courseTime) {
      this.simulatedUntil += STEP;
      for (const entry of everyone) {
        const { pilot } = entry;
        if (!pilot.bot || pilot.bot.body.isOut) continue;
        const { brain, body } = pilot.bot;
        const pilotId = pilot.view.id;
        const neighbors = everyone.filter((other) => other !== entry).map((other) => other.neighbor);
        const controls = this.simulatedUntil < 0
          ? { moveX: 0, moveZ: 0, jump: false, dive: false, shove: false }
          : steerBot({ level, state, bot: brain, body, pilotId, place: pilot.view.place, courseTime: this.simulatedUntil, neighbors });
        body.pace = getPace(state, pilotId);
        stepBody(level, body, controls, this.simulatedUntil, state, neighbors);
        entry.neighbor = createNeighbor(pilotId, body);
        for (const index of body.touchedCushions) {
          this.announce({ type: 'cushion', index, courseTime: state.cushionTouches[index]! });
        }
        pilot.motion = createMotion(body);
        if (body.events.includes('out')) takeOut(pilot, this.createRound());
        else if (body.events.includes('fall')) this.noteFall(pilot);
      }
    }
  }

  private finishRound(): void {
    this.phase = 'results';
    this.runCount++;
    const taking = this.pilots.filter(({ view }) => view.isOnline || view.finishedAfter !== null || view.score > 0);
    const ranks = rankPilots(this.level.id, taking.map(({ view, motion }) => ({ view, distance: -motion[2] })));
    for (const { view } of this.pilots) {
      view.rank = ranks.get(view.id) ?? 0;
      view.gained = getFeathers(view.rank, this.isFinal());
      view.feathers += view.gained;
      view.points += view.gained;
    }
    this.isDayOver = this.roundIndex >= this.levels.length - 1;
    this.nextAt = this.isDayOver ? null : this.options.now() + TIMES.breakSeconds * 1000;
    if (this.isDayOver) {
      const most = Math.max(...this.pilots.map(({ view }) => view.feathers));
      const best = this.pilots.filter(({ view }) => view.feathers === most).sort((first, second) => first.view.rank - second.view.rank)[0];
      for (const pilot of this.pilots) pilot.view.isChampion = pilot === best && this.levels.length > 1;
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
      level: this.level.id,
      round: this.roundIndex,
      rounds: this.levels.length,
      isDayOver: this.isDayOver,
      seed: this.state.seed,
      groupSize: this.state.groupSize,
      pilots: this.pilots.map((pilot) => ({ ...pilot.view, isHost: this.isActingHost(pilot.view.id) })),
      startsAt: this.startsAt,
      endsAt: this.endsAt,
      nextAt: this.nextAt,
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

function shuffle<Item>(items: readonly Item[], random: () => number): Item[] {
  return items.map((item) => ({ item, order: random() })).sort((first, second) => first.order - second.order).map(({ item }) => item);
}

function createNeighbor(id: number, body: Body): Neighbor {
  return { id, position: body.position, velocity: body.velocity, facing: body.facing, action: body.isOut ? 'ride' : body.action };
}

export function readNeighbor(id: number, [x, y, z, velocityX, velocityY, velocityZ, facing, action]: Motion): Neighbor {
  return { id, position: { x, y, z }, velocity: { x: velocityX, y: velocityY, z: velocityZ }, facing, action: ACTIONS[action] ?? 'move' };
}

export function createMotion(body: Body): Motion {
  const round = (amount: number): number => Math.round(amount * 1000) / 1000;
  const { position, velocity } = body;
  return [
    round(position.x), round(position.y), round(position.z),
    round(velocity.x), round(velocity.y), round(velocity.z),
    round(body.facing), ACTIONS.indexOf(body.isOut ? 'ride' : body.action), body.isGrounded ? 1 : 0,
  ];
}
