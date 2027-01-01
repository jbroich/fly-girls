import * as THREE from 'three';
import { ACTIONS } from '../shared/body.ts';
import type { Neighbor } from '../shared/body.ts';
import { findFloor } from '../shared/level.ts';
import type { Level, LevelState } from '../shared/level.ts';
import { getRiderAngle, getRiderPosition } from '../shared/levels/storm.ts';
import { clamp, mix, smoothStep, turnTowards } from '../shared/math.ts';
import type { Vec3 } from '../shared/math.ts';
import type { Motion, PilotView, RoomView } from '../shared/protocol.ts';
import { isRider } from '../shared/rules/storm.ts';
import { Crowd, MOST_DETAILED } from './crowd.ts';
import type { Effects } from './effects.ts';
import { PilotFigure, createPose } from './pilot.ts';
import type { PilotPose } from './pilot.ts';
import { sortByResult } from './results.ts';
import type { Place } from './world/place.ts';
import { STEPS } from './world/world.ts';

/* All pilots that can be seen: where they are, how they move, and who is drawn with how many details. */

/** Others are shown this much later, so that there is always a next movement to go to. */
const VIEW_DELAY = 110;
/** Further away than this, a pilot is shown without small parts. */
const DETAIL_REACH = 19;
/** Names of bots only close by, otherwise the names would hide the pilots. Names of people from far away. */
const BOT_LABEL_REACH = 13;
const PERSON_LABEL_REACH = 45;
const MOST_BOT_LABELS = 6;
/** The way from the finish line to the place where she watches the others. */
const REST_SECONDS = 0.95;
/** So long one sees whoever is thrown out by an alarm clock. */
const CATAPULT_SECONDS = 1.9;
/** So many stand together after a round. */
const MOST_ON_STAGE = 48;

interface PilotOnScreen {
  figure: PilotFigure;
  /** The room keeps the same object as long as nothing about her changes. */
  view: PilotView;
  appearance: string;
  samples: { at: number; motion: Motion }[];
  pose: PilotPose;
  /** Whether there is anything to see of her. */
  isShown: boolean;
  /** Where she was when she arrived, and since when she is on her way to her place. */
  restFrom: { position: Vec3; at: number } | null;
}

export interface CrewMoment {
  room: RoomView;
  level: Level;
  state: LevelState;
  courseTime: number;
  serverNow: number;
}

/** Whoever wins while she falls is caught so high above the point where a fall would be over. */
const CAUGHT_ABOVE = 6;

export class Crew {
  private readonly pilots = new Map<number, PilotOnScreen>();
  private readonly scene: THREE.Scene;
  private readonly effects: Effects;
  private readonly crowd: Crowd;
  private ownId = 0;
  /** Those whose names can be read after the last round. */
  private readonly winnerIds = new Set<number>();
  private drawnPoses = new Map<number, PilotPose>();
  private mostDetailed = matchMedia('(pointer: coarse)').matches ? 8 : MOST_DETAILED;

  /** Called when another pilot starts to do something else. */
  onAction: (pose: PilotPose) => void = () => {};

  constructor(scene: THREE.Scene, effects: Effects) {
    this.scene = scene;
    this.effects = effects;
    this.crowd = new Crowd(scene);
  }

  /** A slow device only shows the closest pilots with all details. */
  simplify(): void {
    this.mostDetailed = Math.min(this.mostDetailed, 4);
  }

  /** Creates a figure for everybody who is new or looks different, and forgets who has gone. */
  show(views: readonly PilotView[], ownId: number): void {
    const ids = new Set(views.map((view) => view.id));
    for (const view of views) {
      const known = this.pilots.get(view.id);
      if (known?.view === view && this.ownId === ownId) continue;
      const appearance = JSON.stringify([view.look, view.name, view.isChampion, view.id === ownId]);
      if (known) known.view = view;
      if (known?.appearance === appearance) continue;
      known?.figure.dispose();
      const figure = new PilotFigure(this.scene, view.look, view.name, view.id === ownId, view.isChampion);
      if (known) Object.assign(known, { figure, appearance });
      else this.pilots.set(view.id, { figure, view, appearance, samples: [], pose: createPose({ x: 0, y: -100, z: 0 }), isShown: false, restFrom: null });
    }
    for (const [id, { figure }] of this.pilots) {
      if (ids.has(id)) continue;
      figure.dispose();
      this.pilots.delete(id);
    }
    this.ownId = ownId;
  }

  /** Everybody goes to her place on the start grid. */
  startRound(views: readonly PilotView[], level: Level, state: LevelState): void {
    for (const view of views) {
      const pilot = this.pilots.get(view.id);
      if (!pilot) continue;
      pilot.samples.length = 0;
      pilot.restFrom = null;
      pilot.pose = createPose(level.getSpawn(0, view.place, state), { facing: level.getFacing(view.place, state) });
    }
  }

  addMotions(now: number, motions: readonly [number, ...Motion][]): void {
    for (const [id, ...motion] of motions) {
      const samples = this.pilots.get(id)?.samples;
      if (!samples) continue;
      samples.push({ at: now, motion });
      if (samples.length > 30) samples.shift();
    }
  }

  getPose(id: number): PilotPose | undefined {
    return this.pilots.get(id)?.pose;
  }

  /** The poses of everybody who was drawn in the last frame. */
  getDrawnPoses(): ReadonlyMap<number, PilotPose> {
    return this.drawnPoses;
  }

  /** Everybody the own pilot could run into. */
  findNeighbors(views: readonly PilotView[], { x, z }: Vec3): Neighbor[] {
    return views.flatMap((view) => {
      if (view.id === this.ownId || !isStillFlying(view)) return [];
      const { position, velocity, facing, action } = this.pilots.get(view.id)!.pose;
      const { id, score } = view;
      return Math.abs(position.x - x) < 3 && Math.abs(position.z - z) < 3 ? [{ id, position, velocity, facing, action, score }] : [];
    });
  }

  // -------------------------------------------------------------- During a round

  /** Moves everybody. The own pilot is moved by her player, unless she has arrived or left. */
  moveInRound(moment: CrewMoment): void {
    const { room, level, courseTime } = moment;
    for (const view of room.pilots) {
      const pilot = this.pilots.get(view.id);
      if (!pilot) continue;
      if (level.id === 'storm' && isRider(view)) {
        pilot.isShown = true;
        showRider(pilot, view, moment);
      } else if (level.goal === 'alarm' && view.isOnline && view.outAfter !== null && courseTime < view.outAfter + CATAPULT_SECONDS) {
        pilot.isShown = true;
        catapult(pilot, Math.max(0, courseTime - view.outAfter));
      } else if (!view.isIn || !view.isOnline || view.outAfter !== null) pilot.isShown = false;
      else {
        pilot.isShown = true;
        if (view.finishedAfter !== null) goToRest(pilot, view, level, courseTime);
        else if (view.id !== this.ownId) this.followSamples(pilot, moment.serverNow - VIEW_DELAY);
      }
    }
  }

  private followSamples(pilot: PilotOnScreen, at: number): void {
    const { samples, pose } = pilot;
    while (samples.length > 2 && samples[1]!.at < at) samples.shift();
    const [first, second] = samples;
    if (!first) return;
    const next = second ?? first;
    const span = next.at - first.at;
    const isLeap = Math.hypot(next.motion[0] - first.motion[0], next.motion[1] - first.motion[1], next.motion[2] - first.motion[2]) > 6;
    const share = span > 0 ? (isLeap ? 1 : clamp((at - first.at) / span, 0, 1.6)) : 0;
    const read = (index: number): number => mix(first.motion[index]!, next.motion[index]!, share);
    pose.position = { x: read(0), y: read(1), z: read(2) };
    pose.velocity = { x: read(3), y: read(4), z: read(5) };
    pose.facing = turnTowards(first.motion[6], next.motion[6], Math.min(1, share));
    const action = ACTIONS[next.motion[7]] ?? 'move';
    const hasChanged = action !== pose.action;
    pose.action = action;
    pose.isGrounded = next.motion[8] === 1;
    if (hasChanged) this.onAction(pose);
  }

  /** The arrow above the own pilot also tells whether her arms are ready. */
  showReadiness(share: number, time: number): void {
    this.pilots.get(this.ownId)?.figure.showReadiness(share, time);
  }

  // -------------------------------------------------------------- Between the rounds

  /** The round is over: whoever gets further dances where she is, and the wind takes everybody who was too slow. */
  celebrate({ room, level, state, courseTime }: CrewMoment, seconds: number, eye: Vec3): void {
    for (const view of room.pilots) {
      const pilot = this.pilots.get(view.id);
      if (!pilot) continue;
      const { pose } = pilot;
      const hasFlown = view.place < room.groupSize && view.isOnline && pose.position.y > -50;
      if (level.id === 'storm' && isRider(view)) showRider(pilot, view, { room, level, state, courseTime, serverNow: 0 });
      else if (!hasFlown || view.outAfter !== null) pilot.isShown = false;
      else if (view.finishedAfter !== null) goToRest(pilot, view, level, courseTime);
      else {
        const hasLost = !view.isIn;
        const flight = hasLost ? Math.max(0, seconds - 0.35 - (view.place % 10) * 0.05) : 0;
        const floor = flight > 0 ? null : findFloor(level, { ...pose.position, y: pose.position.y + 0.6 }, courseTime, state);
        // Without a floor she is on her wings, unless a last lantern or tile carries her.
        const isInAir = !hasLost && !floor && level.id !== 'lanterns' && level.id !== 'snake';
        pilot.restFrom ??= { position: { ...pose.position, y: floor?.point.y ?? Math.max(pose.position.y, level.getFallHeight(courseTime, 0) + CAUGHT_ABOVE) }, at: 0 };
        const { x, y, z } = pilot.restFrom.position;
        pilot.pose = createPose({ x, y: y + 13 * flight ** 2, z: z + 5 * flight ** 2 }, {
          // Towards the camera
          facing: hasLost ? pose.facing : Math.atan2(x - eye.x, z - eye.z), action: flight > 0 ? 'tumble' : isInAir ? 'glide' : 'move', isGrounded: flight === 0 && !isInAir, isDancing: !hasLost && !isInAir, isCheering: !hasLost,
        });
      }
    }
  }

  /** Before a flight day everybody stands together for the picture, the own pilot in front. */
  lineUp(room: RoomView): Vec3 {
    const base = { x: 0, y: 0, z: 0.6 };
    const others = room.pilots.filter((view) => view.id !== this.ownId);
    const columns = others.length > 24 ? 11 : others.length > 8 ? 6 : 4;
    for (const view of room.pilots) {
      const index = others.indexOf(view);
      const row = index < 0 ? 0 : 1 + Math.floor(index / columns);
      const column = index < 0 ? 0 : (index % columns) - (columns - 1) / 2 + (row % 2 ? 0 : 0.5);
      this.standAt(view, { x: base.x + column * 1.2, y: base.y, z: base.z + 1.35 * Math.min(row, 1) + row * 1.12 }, column * -0.05, false);
    }
    return base;
  }

  /** After a round, the first three stand on the steps and the others who are still in it behind them. */
  lineUpWinners(room: RoomView, place: Place, state: LevelState): Vec3 {
    const base = place.podium;
    const sorted = sortByResult(room);
    // Of several with the same place, people stand in front of bots.
    const getOrder = (view: PilotView): number => (view.rank || 1000) * 4 + (view.id === this.ownId ? 0 : view.isBot ? 2 : 1);
    sorted.sort((first, second) => getOrder(first) - getOrder(second));
    const winners = sorted.slice(0, STEPS.length);
    this.winnerIds.clear();
    for (const { id } of winners) this.winnerIds.add(id);
    const isOwnWinner = winners.some((view) => view.id === this.ownId);
    const others = sorted.slice(STEPS.length).filter((view) => view.id !== this.ownId && (room.isDayOver || view.isIn));
    this.hideAll();
    winners.forEach((view, index) => {
      const { x, y, z } = STEPS[index]!;
      this.standAt(view, { x: base.x + x, y: base.y + y, z: base.z + z }, x * -0.1, true);
    });
    const own = sorted.find((view) => view.id === this.ownId);
    if (own && !isOwnWinner) this.standAt(own, { x: base.x - 2.85, y: base.y, z: base.z - 0.5 }, 0.25, own.isIn);
    const columns = 11;
    let taken = 0;
    for (let index = 0; index < MOST_ON_STAGE && taken < others.length; index++) {
      const row = Math.floor(index / columns);
      const column = (index % columns) - (columns - 1) / 2 + (row % 2) * 0.5;
      const position = { x: base.x + column * 1.15, y: base.y, z: base.z + 1.7 + row * 1.1 };
      if (place.hasRoomAt(position, state)) this.standAt(others[taken++]!, position, column * -0.05, false);
    }
    return base;
  }

  private standAt(view: PilotView, position: Vec3, facing: number, isCheering: boolean): void {
    const pilot = this.pilots.get(view.id);
    if (!pilot) return;
    pilot.samples.length = 0;
    pilot.restFrom = null;
    pilot.isShown = true;
    pilot.pose = createPose(position, { facing, isCheering, isDancing: true });
  }

  hideAll(): void {
    for (const pilot of this.pilots.values()) pilot.isShown = false;
  }

  // -------------------------------------------------------------- Drawing

  /** Moves the limbs of everybody in the picture and hands them to the crowd. */
  draw(views: readonly PilotView[], camera: THREE.PerspectiveCamera, seconds: number, time: number, beat: number, picture: 'menu' | 'flight' | 'ceremony'): void {
    camera.updateMatrixWorld();
    const view = new THREE.Frustum().setFromProjectionMatrix(new THREE.Matrix4().multiplyMatrices(camera.projectionMatrix, camera.matrixWorldInverse));
    // Large enough for open wings, a parachute and most shadows.
    const reach = new THREE.Sphere(new THREE.Vector3(), 3.2);
    const seen: { view: PilotView; pilot: PilotOnScreen; distance: number }[] = [];
    this.drawnPoses = new Map();
    for (const pilotView of views) {
      const pilot = this.pilots.get(pilotView.id);
      if (!pilot) continue;
      const { x, y, z } = pilot.pose.position;
      reach.center.set(x, y + 0.9, z);
      if (pilot.isShown && view.intersectsSphere(reach)) seen.push({ view: pilotView, pilot, distance: camera.position.distanceTo(reach.center) });
      else {
        pilot.figure.setLabelVisible(false);
        pilot.figure.setArrowVisible(false);
        pilot.figure.setScarfVisible(false);
      }
    }
    seen.sort((first, second) => first.distance - second.distance);
    this.crowd.begin();
    let botLabels = 0;
    seen.forEach(({ view: pilotView, pilot, distance }, index) => {
      const { figure, pose } = pilot;
      const isDetailed = index < this.mostDetailed && distance < DETAIL_REACH;
      const isOwn = pilotView.id === this.ownId;
      // In the menu, her own name stands on the tag at her feet.
      const isNamed = picture === 'menu' ? !pilotView.isBot && !isOwn && distance < DETAIL_REACH
        : picture === 'ceremony' ? this.winnerIds.has(pilotView.id) || (!pilotView.isBot && distance < DETAIL_REACH)
        : pilotView.isBot ? distance < BOT_LABEL_REACH && botLabels++ < MOST_BOT_LABELS : !isOwn && distance < PERSON_LABEL_REACH;
      figure.setLabelVisible(isNamed, distance);
      figure.setArrowVisible(isOwn && picture === 'flight' && isStillFlying(pilotView));
      figure.setScarfVisible(isDetailed);
      figure.update(pose, seconds, time, beat);
      this.crowd.add(figure, isDetailed);
      this.drawnPoses.set(pilotView.id, pose);
      if (distance < 30 && pose.isGrounded && Math.hypot(pose.velocity.x, pose.velocity.z) > 4.5 && Math.random() < seconds * 5) this.effects.addDust(pose.position, 1, 0.5);
    });
    this.crowd.finish();
  }
}

/** Whether she still takes part in the running round. */
export function isStillFlying(view: PilotView): boolean {
  return view.isIn && view.isOnline && view.outAfter === null && view.finishedAfter === null;
}

/** Whoever fell off sits on her cloud, at the same place for everybody. */
function showRider(pilot: PilotOnScreen, { place }: PilotView, { courseTime, state }: CrewMoment): void {
  const angle = getRiderAngle(place, courseTime);
  const position = getRiderPosition(angle);
  position.y += Math.sin(courseTime * 1.3 + place) * 0.18;
  const isBlowing = state.puffs.some((puff) => courseTime - puff.at < 0.7 && Math.abs(puff.angle - getRiderAngle(place, puff.at)) < 0.01);
  pilot.pose = createPose(position, { action: 'ride', facing: angle, isBlowing });
}

/** Behind the finish she does not run on: one hop to her place, then she watches how the others arrive. */
/** Up, away from the middle, and head over heels. */
function catapult(pilot: PilotOnScreen, seconds: number): void {
  pilot.restFrom ??= { position: { ...pilot.pose.position }, at: 0 };
  const { x, y, z } = pilot.restFrom.position;
  const away = Math.hypot(x, z) || 1;
  const way = seconds * 13;
  const [directionX, directionZ] = [x / away, z / away];
  pilot.pose.position = { x: x + directionX * way, y: Math.max(y - 40, y + 21 * seconds - 8 * seconds ** 2), z: z + directionZ * way };
  pilot.pose.velocity = { x: directionX * 13, y: 21 - 16 * seconds, z: directionZ * 13 };
  pilot.pose.facing += 0.24;
  Object.assign(pilot.pose, { action: 'tumble', isGrounded: false });
}

function goToRest(pilot: PilotOnScreen, view: PilotView, level: Level, courseTime: number): void {
  // Whoever has just joined finds everybody already in their places.
  pilot.restFrom ??= { position: { ...pilot.pose.position }, at: pilot.pose.position.y < -50 ? -Infinity : courseTime };
  const { position, at } = pilot.restFrom;
  const target = level.getRestPlace!(Math.max(0, view.rank - 1));
  const share = clamp((courseTime - at) / REST_SECONDS, 0, 1);
  const way = smoothStep(0, 1, share);
  pilot.pose.position = {
    x: mix(position.x, target.x, way), y: mix(position.y, target.y, way) + Math.sin(share * Math.PI) * Math.min(6, 1.9 + Math.hypot(target.x - position.x, target.z - position.z) * 0.12), z: mix(position.z, target.z, way),
  };
  pilot.pose.velocity = { x: 0, y: share < 1 ? 4 * (1 - share * 2) : 0, z: 0 };
  // Towards those who are still running
  pilot.pose.facing = turnTowards(pilot.pose.facing, Math.PI, 0.12);
  pilot.pose.action = 'move';
  pilot.pose.isGrounded = share >= 1;
  pilot.pose.isDancing = share >= 1;
  pilot.pose.isCheering = share >= 1 && view.rank <= 3;
}
