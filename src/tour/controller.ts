import type { Runtime } from "../core/runtime";
import type { TourHost } from "../core/tour-state";
import { planTour, pose, sampleLeg, transfer, type Leg, type Pose, type Stop } from "./planner";

export type TourRuntime = Pick<Runtime, "tour" | "sim" | "mode" | "camera" | "registry">;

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

  private currentPose(): Pose {
    return { position: { ...this.rt.camera.position }, rotation: this.rt.camera.quaternion.clone(), fov: this.rt.camera.fov };
  }

  supports(number: number): boolean {
    return Number.isInteger(number) && ((number >= 0 && number <= 41) || number === 73);
  }

  startAt(number: number): void {
    if (!this.supports(number)) throw new Error(`Tour stop T${number} is outside this route`);
    this.stops = planTour(this.currentPose(), this.reduced);
    this.rt.tour.log.length = 0;
    this.operatingStages.clear();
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
        this.elapsed = Math.min(l.duration, this.elapsed + dt);
        this.apply(sampleLeg(l, this.elapsed));
        if (this.elapsed >= l.duration) { this.legIndex++; this.elapsed = 0; }
        return;
      }
      this.dwelling = true;
      this.start = this.rt.sim.time;
      this.elapsed = 0;
      this.operating = stop.subject === null || this.rt.registry.isOperating(stop.subject);
      if (stop.subject !== null && this.operating) this.rt.registry.list().find((m) => m.id === stop.subject)?.onTourDwell?.();
      this.rt.tour.changes.emit();
    }
    if (stop.subject !== null) this.operating &&= this.rt.registry.isOperating(stop.subject);
    this.elapsed = Math.min(stop.dwell, this.elapsed + dt);
    this.apply(pose(stop.shot(this.elapsed / stop.dwell)));
    if (this.elapsed >= stop.dwell) {
      this.closeStop();
      if (this.index + 1 < this.stops.length) this.select(this.index + 1);
      else { this.rt.tour.status = "finished"; this.rt.tour.changes.emit(); }
    }
  }
}
