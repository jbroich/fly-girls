import { ACTIONS, createBody } from './body.ts';
import type { Body } from './body.ts';
import { createBot, getLeastSkill } from './bot.ts';
import type { Bot } from './bot.ts';
import { compareRooms } from './change.ts';
import { createMotion, moveFlock } from './flock.ts';
import type { Bird } from './flock.ts';
import { createLevelState } from './level.ts';
import type { Level, LevelId, LevelState } from './level.ts';
import { LEVELS, planFlightDay } from './levels/index.ts';
import { BOT_NAMES } from './names.ts';
import { COLOR_COUNT, HAIR_COUNT, MAX_PILOTS, SKIN_COUNT, cleanName } from './protocol.ts';
import type { ClientMessage, Motion, Phase, PilotLook, RoomView, ServerMessage, Settings } from './protocol.ts';
import { getReserve, hasMadeIt, rankPilots } from './ranking.ts';
import { judgeRace } from './rules/race.ts';
import { passClocks } from './rules/alarm.ts';
import { collectRings } from './rules/rings.ts';
import type { Pilot, Round } from './rules/round.ts';
import { handOutScarves, passScarves } from './rules/scarf.ts';
import { moveSnakes } from './rules/snake.ts';
import { blowPuff, moveRaft } from './rules/storm.ts';
import { judgeSurvival, takeOut } from './rules/survival.ts';

/*
 * One group and its flight days: everybody starts, and after every round a part of them has to leave.
 * The room knows neither sockets nor the hub, it runs on the server and, for practice with bots, in the
 * browser. Everybody moves her own pilot, the room decides about phases, places and everything pilots
 * change in a level.
 */

export const TIMES = {
  countdownSeconds: 7,
  /** Between two rounds of a flight day: a moment of joy, then the picture changes. */
  breakSeconds: 7.5,
};
export const DEFAULT_SETTINGS: Settings = { plan: 'day', crowd: MAX_PILOTS };

export interface RoomOptions {
  now(): number;
  random(): number;
  /** Everybody gets the same object if a message goes to everybody, so it has to be encoded only once. */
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
  private levels: readonly LevelId[] = ['morning'];
  /** Those of the next flight day. */
  private nextLevels: readonly LevelId[];
  private roundIndex = 0;
  private isDayOver = true;
  /** How many started into the flight day. */
  private daySize = 0;
  private level: Level = LEVELS.morning;
  private state: LevelState = createLevelState();
  private reserve = 1;
  private startsAt = 0;
  private endsAt = 0;
  private nextAt: number | null = null;
  private runCount = 0;
  private nextPilotId = 1;
  private simulatedUntil = 0;
  /** What everybody knows about the room. */
  private sentView: RoomView;

  constructor(options: RoomOptions) {
    this.options = options;
    this.settings = { ...options.settings };
    this.nextLevels = this.planLevels();
    this.fillWithBots();
    this.sentView = this.createView();
  }

  // -------------------------------------------------------------- People

  /** Returns the ID of the pilot, or `null` if there is no space. */
  addPilot(name: string, isHost: boolean, isOnline = true): number | null {
    const people = this.pilots.filter((pilot) => !pilot.bot);
    if (people.length >= MAX_PILOTS) return null;
    if (this.pilots.length >= MAX_PILOTS) {
      // Rather a bot who only watches than one who is still flying.
      const watching = this.pilots.findLastIndex((pilot) => pilot.bot && !pilot.view.isIn);
      this.pilots.splice(watching >= 0 ? watching : this.pilots.findLastIndex((pilot) => pilot.bot), 1);
    }
    const pilotId = this.createPilot(cleanName(name) || 'Pilotin', isHost, isOnline, null);
    this.fillWithBots();
    return pilotId;
  }

  connectPilot(pilotId: number): void {
    const pilot = this.findPilot(pilotId);
    if (!pilot) return;
    // The others learn about her first. She must not get differences to a room that she does not know yet.
    this.announceChanges(pilotId);
    pilot.view.isOnline = true;
    this.announceChanges(pilotId);
    this.options.send(pilotId, { type: 'welcome', pilotId, now: this.options.now(), room: this.sentView, state: this.state });
  }

  disconnectPilot(pilotId: number): void {
    const pilot = this.findPilot(pilotId);
    if (!pilot) return;
    pilot.view.isOnline = false;
    pilot.offlineSince = this.options.now();
  }

  removePilot(pilotId: number): void {
    this.pilots = this.pilots.filter((pilot) => pilot.view.id !== pilotId);
    this.fillWithBots();
  }

  countOnline(): number {
    return this.pilots.filter((pilot) => !pilot.bot && pilot.view.isOnline).length;
  }

  private findPilot(pilotId: number): Pilot | undefined {
    return this.pilots.find((pilot) => pilot.view.id === pilotId);
  }

  /** If the host is not there, the first person who is takes over. */
  private findActingHost(): Pilot | undefined {
    const people = this.pilots.filter((pilot) => !pilot.bot && pilot.view.isOnline);
    return people.find((pilot) => pilot.view.isHost) ?? people[0];
  }

  private createPilot(name: string, isHost: boolean, isOnline: boolean, brain: Bot | null): number {
    const pick = (count: number): number => Math.min(count - 1, Math.floor(this.options.random() * count));
    // With more pilots than colors, the rarest colors come next.
    const counts = Array.from({ length: COLOR_COUNT }, () => 0);
    for (const { view } of this.pilots) counts[view.look.color]!++;
    const freeColors = counts.flatMap((count, color) => (count === Math.min(...counts) ? [color] : []));
    const look: PilotLook = { color: freeColors[brain ? pick(freeColors.length) : 0]!, hair: pick(HAIR_COUNT), skin: pick(SKIN_COUNT) };
    const usedPlaces = new Set(this.pilots.map((pilot) => pilot.view.place));
    let place = 0;
    while (usedPlaces.has(place)) place++;
    const id = this.nextPilotId++;
    this.pilots.push({
      view: {
        // Whoever comes during a flight day watches until the next one.
        id, name, look, isHost, isBot: brain !== null, isOnline, isIn: this.isDayOver, place, checkpointIndex: 0,
        score: 0, finishedAfter: null, outAfter: null, rank: 0, gained: 0, points: 0, isChampion: false,
      },
      motion: this.createStartMotion(place),
      motionAt: this.options.now(),
      puffedAt: 0,
      safeUntil: 0, heldSince: 0,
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
    // During a flight day, nobody new joins.
    if (!this.isDayOver) return;
    const people = this.pilots.filter((pilot) => !pilot.bot).length;
    const wanted = Math.max(0, this.settings.crowd - people);
    let bots = this.pilots.length - people;
    while (bots > wanted) {
      this.pilots.splice(this.pilots.findLastIndex((pilot) => pilot.bot), 1);
      bots--;
    }
    const usedNames = new Set(this.pilots.map((pilot) => pilot.view.name));
    const freeNames = shuffle(BOT_NAMES.filter((candidate) => !usedNames.has(candidate)), this.options.random);
    while (bots < wanted) {
      this.createPilot(freeNames.pop() ?? 'Pilotin', false, true, createBot(this.options.random));
      bots++;
    }
  }

  // -------------------------------------------------------------- Messages

  receive(pilotId: number, message: ClientMessage): void {
    const pilot = this.findPilot(pilotId);
    if (!pilot || pilot.bot) return;
    const isActingHost = this.findActingHost() === pilot;
    switch (message.type) {
      case 'motion':
        if (this.phase === 'running') this.acceptMotion(pilot, message.motion);
        break;
      case 'touch':
        if (this.phase === 'running') this.touch(message.index, pilot);
        break;
      case 'puff':
        if (this.phase === 'running' && this.level.id === 'storm') blowPuff(pilot, this.createRound());
        break;
      case 'profile':
        if (this.phase !== 'lobby' && this.phase !== 'results') break;
        pilot.view.look = message.look;
        // The hub decides about names.
        if (!this.options.hasHub && message.name) pilot.view.name = message.name;
        break;
      case 'settings':
        if (!this.isDayOver || !isActingHost) break;
        this.changeSettings(message.settings);
        this.fillWithBots();
        break;
      case 'start':
        if (isActingHost) this.start();
        break;
      case 'close':
        if (this.phase === 'results' && this.options.hasHub && isActingHost) this.close();
        break;
      case 'ping':
        this.options.send(pilotId, { type: 'pong', sentAt: message.sentAt, now: this.options.now() });
        break;
    }
  }

  private start(): void {
    if (this.phase === 'closed') return;
    // Once only bots are left, nobody has to watch them until the end.
    const isPersonLeft = this.pilots.some(({ bot, view }) => !bot && view.isOnline && view.isIn && view.outAfter === null);
    if (!this.isDayOver && isPersonLeft) return;
    if (!this.isDayOver) for (const { view } of this.flying()) this.givePoints(view);
    this.isDayOver = true;
    this.startNextRound();
  }

  private acceptMotion(pilot: Pilot, motion: Motion): void {
    const { view } = pilot;
    if (!view.isIn || view.finishedAfter !== null || view.outAfter !== null) return;
    const now = this.options.now();
    const seconds = Math.min(2, (now - pilot.motionAt) / 1000);
    const action = ACTIONS[motion[7]];
    const comeback = this.level.getComeback(view.checkpointIndex, view.place, this.getCourseTime(), this.state);
    // Nobody gets forward faster than a catapult. Coming back after a fall is free, because in a race it only costs way.
    const moved = this.level.course ? pilot.motion[2] - motion[2]
      : comeback && action === 'respawn' ? 0
      : Math.hypot(motion[0] - pilot.motion[0], motion[2] - pilot.motion[2]);
    if (moved > 14 * seconds + 3 || Math.abs(motion[0]) > 200) return;
    pilot.motion = motion;
    pilot.motionAt = now;
    if (action === 'ride' && !comeback) takeOut(pilot, this.createRound());
  }

  private touch(index: number, { view, motion }: Pilot): void {
    const touchable = this.level.touchables[index];
    const courseTime = this.getCourseTime();
    if (!touchable || !view.isIn || !touchable.isReady(courseTime, this.state)) return;
    if (Math.hypot(motion[0] - touchable.position.x, motion[2] - touchable.position.z) > 5) return;
    this.state.touches[index] = courseTime;
    this.announce({ type: 'touch', index, courseTime });
  }

  // -------------------------------------------------------------- Rounds

  getCourseTime(): number {
    return (this.options.now() - this.startsAt) / 1000;
  }

  getPhase(): Phase {
    return this.phase;
  }

  /** Everybody who started into this round. */
  private flying(): Pilot[] {
    return this.pilots.filter(({ view }) => view.isIn);
  }

  private createRound(): Round {
    return {
      level: this.level,
      state: this.state,
      courseTime: this.getCourseTime(),
      now: this.options.now(),
      reserve: this.reserve,
      pilots: this.pilots,
      flying: this.flying(),
      random: this.options.random,
      announce: (message) => this.announce(message),
      endWithin: (seconds) => (this.endsAt = Math.min(this.endsAt, this.options.now() + seconds * 1000)),
    };
  }

  private changeSettings(settings: Settings): void {
    const isNewPlan = settings.plan !== this.settings.plan;
    this.settings = settings;
    if (isNewPlan) this.nextLevels = this.planLevels();
  }

  private planLevels(): readonly LevelId[] {
    return this.settings.plan === 'day' ? planFlightDay(this.options.random) : [this.settings.plan];
  }

  private startNextRound(): void {
    if (this.isDayOver) {
      this.fillWithBots();
      this.levels = this.nextLevels;
      this.nextLevels = this.planLevels();
      this.roundIndex = 0;
      for (const { view } of this.pilots) Object.assign(view, { isIn: view.isOnline, rank: 0, gained: 0 });
      this.daySize = this.flying().length;
    } else this.roundIndex++;
    this.isDayOver = false;
    this.phase = 'countdown';
    this.nextAt = null;
    this.level = LEVELS[this.levels[this.roundIndex]!];
    const flying = shuffle(this.flying(), this.options.random);
    this.state = this.level.createState(1 + Math.floor(this.options.random() * 1e6), Math.max(1, flying.length));
    this.reserve = getReserve(this.level, this.roundIndex >= this.levels.length - 1, flying.length);
    this.startsAt = this.options.now() + TIMES.countdownSeconds * 1000;
    this.endsAt = this.startsAt + this.level.seconds * 1000;
    this.simulatedUntil = -TIMES.countdownSeconds;

    const leastSkill = getLeastSkill(this.level, this.roundIndex);
    // Those who only watch must not leave gaps on the grid.
    [...flying, ...this.pilots.filter(({ view }) => !view.isIn)].forEach((pilot, place) => {
      Object.assign(pilot.view, { place, checkpointIndex: 0, score: 0, finishedAfter: null, outAfter: null, rank: pilot.view.isIn ? 0 : pilot.view.rank });
      pilot.motion = this.createStartMotion(place);
      pilot.motionAt = this.startsAt;
      pilot.puffedAt = pilot.safeUntil = pilot.heldSince = 0;
      if (pilot.bot) pilot.bot = { brain: createBot(this.options.random, leastSkill), body: createBody(this.level, this.state, place) };
    });
    if (this.level.goal === 'scarf') handOutScarves(flying);
  }

  /** Has to be called regularly, about twenty times per second. */
  update(): void {
    if (this.phase === 'countdown' && this.getCourseTime() >= 0) this.phase = 'running';
    if (this.phase === 'countdown' || this.phase === 'running') this.moveBots();
    if (this.phase === 'running') {
      const round = this.createRound();
      this.judge(round);
      if (this.level.id === 'storm') moveRaft(round);
      if (this.level.id === 'snake') moveSnakes(round);
      if (this.options.now() >= this.endsAt) this.finishRound();
    }
    // Without anybody there, the next round waits.
    if (this.phase === 'results' && this.nextAt !== null && this.options.now() >= this.nextAt && this.countOnline() > 0) this.startNextRound();
    this.announceChanges();
    if (this.phase === 'countdown' || this.phase === 'running') {
      this.announce({
        type: 'motions',
        now: this.options.now(),
        motions: this.flying().filter(({ view }) => view.outAfter === null && view.finishedAfter === null).map((pilot) => [pilot.view.id, ...pilot.motion]),
      });
    }
  }

  private judge(round: Round): void {
    const { goal, course } = this.level;
    if (course) judgeRace(round, course);
    else if (goal === 'scarf') passScarves(round);
    else if (goal === 'rings') collectRings(round);
    else if (goal === 'alarm') passClocks(round);
    else judgeSurvival(round);
  }

  private moveBots(): void {
    const { level, state } = this;
    const flying = this.flying().filter(({ view }) => view.outAfter === null && view.finishedAfter === null);
    const pilotOf = new Map(flying.map((pilot) => [pilot.view.id, pilot]));
    const birds = flying.map(({ view, motion, bot }): Bird => ({ id: view.id, place: view.place, brain: bot?.brain ?? null, body: bot?.body ?? null, motion, score: view.score }));
    const courseTime = this.getCourseTime();
    this.simulatedUntil = moveFlock({
      level, state, birds, to: courseTime,
      // After a hiccup, bots skip the time instead of blocking the room to catch up.
      from: Math.max(this.simulatedUntil, courseTime - 0.5),
      onEvents: (bird, body) => this.noteBotEvents(pilotOf.get(bird.id)!, body),
    });
    for (const pilot of flying) if (pilot.bot) pilot.motion = createMotion(pilot.bot.body);
  }

  private noteBotEvents(pilot: Pilot, body: Body): void {
    for (const index of body.touched) this.announce({ type: 'touch', index, courseTime: this.state.touches[index]! });
    if (body.events.includes('out')) takeOut(pilot, this.createRound());
  }

  private finishRound(): void {
    this.phase = 'results';
    this.runCount++;
    const flying = this.flying();
    const ranks = rankPilots(this.level.goal, flying.map(({ view, motion }) => ({ view, distance: -motion[2] })));
    this.isDayOver = this.roundIndex >= this.levels.length - 1;
    this.nextAt = this.isDayOver ? null : this.options.now() + TIMES.breakSeconds * 1000;
    for (const { view } of flying) {
      view.rank = ranks.get(view.id)!;
      view.isIn = hasMadeIt(this.level, view, this.reserve);
      if (!view.isIn || this.isDayOver) this.givePoints(view);
    }
    if (!this.isDayOver) return;
    const winner = flying.find(({ view }) => view.rank === 1);
    if (this.levels.length > 1) for (const pilot of this.pilots) pilot.view.isChampion = pilot === winner;
    this.fillWithBots();
  }

  /** Every pilot she has left behind is worth a point. */
  private givePoints(view: Pilot['view']): void {
    view.gained = Math.max(0, this.daySize - (view.rank || this.daySize));
    view.points += view.gained;
  }

  private close(): void {
    this.phase = 'closed';
    this.announceChanges();
    this.options.onClose?.();
  }

  closeByServer(): void {
    if (this.phase !== 'closed') this.close();
  }

  // -------------------------------------------------------------- Views

  createView(): RoomView {
    const actingHost = this.findActingHost();
    return {
      phase: this.phase,
      settings: this.settings,
      levels: this.levels,
      firstLevel: this.nextLevels[0]!,
      level: this.level.id,
      round: this.roundIndex,
      isDayOver: this.isDayOver,
      seed: this.state.seed,
      groupSize: this.state.groupSize,
      reserve: this.reserve,
      pilots: this.pilots.map((pilot) => ({ ...pilot.view, isHost: pilot === actingHost })),
      startsAt: this.startsAt,
      endsAt: this.endsAt,
      nextAt: this.nextAt,
      runCount: this.runCount,
      hasHub: this.options.hasHub,
      returnUrl: this.options.returnUrl,
    };
  }

  private announceChanges(exceptId?: number): void {
    const view = this.createView();
    const change = compareRooms(this.sentView, view);
    if (!change) return;
    this.sentView = view;
    this.announce({ type: 'change', change }, exceptId);
  }

  private announce(message: ServerMessage, exceptId?: number): void {
    for (const pilot of this.pilots) {
      if (!pilot.bot && pilot.view.isOnline && pilot.view.id !== exceptId) this.options.send(pilot.view.id, message);
    }
  }
}

function shuffle<Item>(items: readonly Item[], random: () => number): Item[] {
  return items.map((item) => ({ item, order: random() })).sort((first, second) => first.order - second.order).map(({ item }) => item);
}
