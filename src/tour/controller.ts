import { Quaternion, Vector3 } from "three";
import { worstCaseLap } from "../marble/layout";
import { followShot, stageEntryNearby, stageHasMarble } from "./marble";
import type { Runtime } from "../core/runtime";
import type { TourHost } from "../core/tour-state";
import { planTour, pose, sampleLeg, transfer, type Leg, type Pose, type Stop } from "./planner";

/** Spec section 5: a marble completes the circuit in at most 5 minutes, so a follow shot that has not closed by then ends. */
const FOLLOW_LIMIT = 300;

export type TourRuntime = Pick<Runtime, "tour" | "sim" | "mode" | "camera" | "registry" | "marble">;

/** Fixed-step tour playback. Pausing freezes only the tour; the museum simulation keeps running. */
export class TourController implements TourHost {
  readonly operatingStages = new Set<string>();
  private stops: Stop[] = [];
  private index = 0;
  private legs: Leg[] = [];
  private legIndex = 0;
  private elapsed = 0;
  private dwelling = false;
  private start = 0;
  private operating = true;
  private seenMarble = false;
  private previousStages = new Map<number, string | null>();
  private followed: number | null = null;
  private followedLastStage: string | null = null;
  private followFinished = false;
  private overviewApproach = false;
  private approachElapsed = 0;
  private transferWait = 0;
  /**
   * Set once the tour has waited a whole worst-case lap for a marble that never came: the circuit is starved, so later
   * stops no longer hold for arrivals. Each stage dwell still waits its 20 s for a marble in frame.
   */
  private starved = false;
  private followStart = 0;
  followStage: string | null = null;

  constructor(readonly rt: TourRuntime, readonly reduced: boolean) {
    rt.tour.attach(this);
    rt.sim.afterStep.on((dt) => this.step(dt));
    rt.sim.resets.on(() => { rt.tour.reset(); rt.mode.free(); });
    rt.mode.changes.on((mode) => {
      if (mode.name !== "tour" && (rt.tour.status === "running" || rt.tour.status === "paused")) {
        this.closeStop();
        rt.tour.status = "idle";
        rt.tour.changes.emit();
      }
    });
  }

  get followedMarble(): number | null { return this.followed; }

  private currentPose(): Pose {
    return { position: { ...this.rt.camera.position }, rotation: this.rt.camera.quaternion.clone(), fov: this.rt.camera.fov };
  }

  supports(number: number): boolean {
    return Number.isInteger(number) && (number >= 0 && number <= 73);
  }

  startAt(number: number): void {
    if (!this.supports(number)) throw new Error(`Tour stop T${number} is outside this route`);
    this.stops = planTour(this.currentPose(), this.reduced);
    this.rt.tour.log.length = 0;
    this.operatingStages.clear();
    this.starved = false;
    this.rt.mode.tour();
    this.select(this.stops.findIndex((s) => s.number === number), number !== 0);
  }

  pause(): void {
    const state = this.rt.tour;
    if (state.status === "running") state.status = "paused";
    else if (state.status === "paused") state.status = "running";
    state.changes.emit();
  }

  move(delta: number): void {
    if (this.rt.mode.state.name !== "tour" || this.stops.length === 0) return;
    const next = Math.max(0, Math.min(this.stops.length - 1, this.index + delta));
    if (next === this.index) return;
    this.closeStop();
    this.select(next, true);
  }

  private select(index: number, reroute = false): void {
    this.index = index;
    const stop = this.stops[index]!;
    this.legs = reroute ? transfer(this.currentPose(), pose(stop.shot(0))) : stop.legs;
    this.legIndex = 0;
    this.elapsed = 0;
    this.dwelling = false;
    this.seenMarble = false;
    this.followed = null;
    this.followedLastStage = null;
    this.followFinished = false;
    this.overviewApproach = false;
    this.approachElapsed = 0;
    this.transferWait = 0;
    this.followStage = null;
    this.previousStages = new Map(this.rt.marble.marbles().map((m) => [m.id, m.stage]));
    this.rt.tour.status = "running";
    this.rt.tour.currentStop = stop.number;
    this.rt.tour.changes.emit();
  }

  private apply(p: Pose): void {
    this.rt.camera.position.copy(p.position);
    this.rt.camera.quaternion.copy(p.rotation);
    if (this.rt.camera.fov !== p.fov) {
      this.rt.camera.fov = p.fov;
      this.rt.camera.updateProjectionMatrix();
    }
  }

  private closeStop(): void {
    if (!this.dwelling) return;
    const stop = this.stops[this.index]!;
    this.rt.tour.log.push({ stop: stop.number, id: `T${String(stop.number).padStart(2, "0")}`, subject: stop.subject, start: this.start, end: this.rt.sim.time, operating: this.operating });
    this.dwelling = false;
  }

  private step(dt: number): void {
    if (this.rt.mode.state.name !== "tour" || this.rt.tour.status !== "running") return;
    for (const m of this.rt.registry.list()) if (m.id.startsWith("M") && this.rt.registry.isOperating(m.id)) this.operatingStages.add(m.id);
    const stop = this.stops[this.index]!;
    if (!this.dwelling) {
      const l = this.legs[this.legIndex];
      if (l !== undefined) {
        const marbles = this.rt.marble.marbles();
        // A smooth leg ends at rest. Hold before the final approach when the train is still far away.
        // This paces travel; the stage's five-to-twenty-second framed dwell starts after arrival.
        if (stop.number > 42 && stop.number <= 71 && this.legIndex === this.legs.length - 1 && this.elapsed === 0
          && this.rt.registry.isOperating(stop.subject!) && marbles.length > 0
          && !this.starved && !stageEntryNearby(stop.subject!, marbles)) {
          this.transferWait += dt;
          if (this.transferWait >= worstCaseLap()) this.starved = true;
          this.previousStages = new Map(marbles.map((m) => [m.id, m.stage]));
          return;
        }
        this.elapsed = Math.min(l.duration, this.elapsed + dt);
        this.apply(sampleLeg(l, this.elapsed));
        this.previousStages = new Map(this.rt.marble.marbles().map((m) => [m.id, m.stage]));
        if (this.elapsed >= l.duration) { this.legIndex++; this.elapsed = 0; }
        return;
      }
      this.dwelling = true;
      this.start = this.rt.sim.time;
      this.elapsed = -dt;
      this.operating = stop.subject === null || this.rt.registry.isOperating(stop.subject);
      if (stop.subject !== null && this.operating) this.rt.registry.list().find((m) => m.id === stop.subject)?.onTourDwell?.();
      this.rt.tour.changes.emit();
    }
    if (stop.subject !== null) this.operating &&= this.rt.registry.isOperating(stop.subject);
    const marbles = this.rt.marble.marbles();
    const entering = marbles.find((m) => m.stage === "M01" && this.previousStages.get(m.id) !== "M01");
    this.elapsed += dt;
    let done = this.elapsed >= stop.dwell;
    if (stop.number >= 42 && stop.number <= 71) {
      this.seenMarble ||= stageHasMarble(stop.subject!, marbles);
      done = (this.elapsed + 1e-9 >= stop.dwell && (this.seenMarble || !this.operating)) || this.elapsed + 1e-9 >= 20;
    }
    if (stop.number === 41 && this.elapsed >= stop.dwell) {
      // Use the overview flight to reach M01 before synchronizing with the train.
      if (!this.overviewApproach) {
        this.overviewApproach = true;
        this.legs = transfer(this.currentPose(), pose(this.stops[this.index + 1]!.shot(0)));
        this.legIndex = 0;
      }
      const approach = this.legs[this.legIndex];
      if (approach !== undefined) {
        this.approachElapsed = Math.min(approach.duration, this.approachElapsed + dt);
        this.apply(sampleLeg(approach, this.approachElapsed));
        if (this.approachElapsed >= approach.duration) { this.legIndex++; this.approachElapsed = 0; }
        done = false;
      } else {
        this.transferWait += dt;
        if (this.transferWait >= worstCaseLap()) this.starved = true;
        done = entering !== undefined || marbles.length === 0 || this.starved;
      }
    }
    if (stop.number === 72) {
      if (this.followed === null && entering !== undefined) {
        this.followed = entering.id;
        this.followStart = this.elapsed;
      }
      const marble = marbles.find((m) => m.id === this.followed);
      if (marble !== undefined) {
        if (marble.stage === "M01" && this.followedLastStage === "M30") this.followFinished = true;
        if (marble.stage !== null) this.followedLastStage = marble.stage;
        if (marble.stage !== null && this.followStage !== marble.stage) {
          this.followStage = marble.stage;
          this.rt.tour.changes.emit();
        }
        const desired = pose(followShot(marble.position));
        const position = new Vector3().copy(this.rt.camera.position);
        const delta = new Vector3().copy(desired.position).sub(position);
        position.add(delta.clampLength(0, 3 * dt));
        const rotation = new Quaternion().copy(this.rt.camera.quaternion);
        rotation.rotateTowards(desired.rotation, Math.PI / 4 * dt);
        this.apply({ position, rotation, fov: desired.fov });
      }
      if (this.followed === null && this.elapsed >= worstCaseLap()) this.starved = true;
      // A follow shot ends when its marble is back at M01, when no marble entered within a lap, or after the longest lap.
      done = this.followFinished
        || (this.followed === null ? (marbles.length === 0 || this.starved) && this.elapsed >= 20 : this.elapsed >= this.followStart + FOLLOW_LIMIT);
    } else if (!this.overviewApproach) this.apply(pose(stop.shot(Math.min(1, this.elapsed / stop.dwell))));
    this.previousStages = new Map(marbles.map((m) => [m.id, m.stage]));
    if (done) {
      this.closeStop();
      if (this.index + 1 < this.stops.length) this.select(this.index + 1, stop.number === 41 || stop.number === 72);
      else { this.rt.tour.status = "finished"; this.rt.tour.changes.emit(); }
    }
  }
}
