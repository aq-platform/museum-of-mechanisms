import type { Vec3Like } from "../audio/types";
import { LOST_AFTER, PORT_SPEED, PORT_TOLERANCE, STUCK_AFTER, STUCK_DISTANCE } from "./constants";
import type { Box3, Port } from "./types";

/** What the tracker needs to know about a stage. */
export interface StageGeometry {
  readonly id: string;
  readonly exit: Port;
  readonly volumes: readonly Box3[];
  readonly holdZones: readonly Box3[];
}

export interface PassEvent {
  readonly stage: string;
  readonly marble: number;
  /** Horizontal speed at the exit port, m/s. */
  readonly speed: number;
  readonly time: number;
}

export interface StuckEvent {
  readonly marble: number;
  /** The stage the marble was in, or null. */
  readonly stage: string | null;
  readonly time: number;
}

export function inBox(p: Vec3Like, box: Box3): boolean {
  return (
    p.x >= box.min.x && p.x <= box.max.x && p.y >= box.min.y && p.y <= box.max.y && p.z >= box.min.z && p.z <= box.max.z
  );
}

const inAny = (p: Vec3Like, boxes: readonly Box3[]): boolean => boxes.some((b) => inBox(p, b));

interface MarbleTrack {
  stage: string | null;
  outsideSince: number | null;
  lost: boolean;
  anchor: Vec3Like;
  anchorTime: number;
  stuck: boolean;
  /** Net forward crossings of each stage's exit port. */
  net: Map<string, number>;
}

/**
 * Follows the marbles through the machine: which stage each is in (from the stage volumes), passes at exit ports,
 * lost marbles (outside every volume for LOST_AFTER seconds, and then lost for good) and stuck marbles (not moving
 * for STUCK_AFTER seconds outside every hold zone). Pure bookkeeping on positions, so it has no physics dependency.
 */
export class Tracker {
  private readonly tracks: MarbleTrack[];
  private readonly counts = new Map<string, number>();
  private readonly passLog: PassEvent[] = [];
  private readonly stuckLog: StuckEvent[] = [];
  private previous: Vec3Like[];

  constructor(
    private readonly stages: readonly StageGeometry[],
    start: readonly Vec3Like[],
    /** Called for every forward pass of an exit port. */
    private readonly onPass: (event: PassEvent) => void = () => undefined,
    /** The stage each marble starts in, which wins where stage volumes overlap. Default: the first stage whose volume holds it. */
    startStages: readonly string[] = [],
  ) {
    for (const s of stages) this.counts.set(s.id, 0);
    this.previous = start.map((p) => ({ ...p }));
    this.tracks = start.map((p, i) => ({
      stage: this.locate(p, startStages[i] ?? null),
      outsideSince: null,
      lost: false,
      anchor: { ...p },
      anchorTime: 0,
      stuck: false,
      net: new Map(),
    }));
  }

  passCount(id: string): number {
    return this.counts.get(id) ?? 0;
  }

  /** The stage marble `i` is in, or null between stages. */
  stageOf(i: number): string | null {
    return this.tracks[i]?.stage ?? null;
  }

  lostCount(): number {
    return this.tracks.filter((t) => t.lost).length;
  }

  lostMarbles(): number[] {
    return this.tracks.flatMap((t, i) => (t.lost ? [i] : []));
  }

  /** Marbles that are stuck right now. */
  stuckMarbles(): number[] {
    return this.tracks.flatMap((t, i) => (t.stuck ? [i] : []));
  }

  /** Every time a marble became stuck. */
  stuckEvents(): readonly StuckEvent[] {
    return this.stuckLog;
  }

  /** Every forward pass of an exit port, in order. */
  passes(): readonly PassEvent[] {
    return this.passLog;
  }

  /** Passes whose speed was outside the port standard. */
  portViolations(): readonly PassEvent[] {
    return this.passLog.filter((p) => p.speed < PORT_SPEED.min || p.speed > PORT_SPEED.max);
  }

  /** Call once per physics step with the positions and velocities of the marbles at simulated time `time`. */
  update(time: number, positions: readonly Vec3Like[], velocities: readonly Vec3Like[]): void {
    positions.forEach((p, i) => {
      const track = this.tracks[i] as MarbleTrack;
      track.stage = this.locate(p, track.stage);
      this.checkLost(track, time);
      this.checkStuck(track, i, p, time);
      this.checkPorts(track, i, this.previous[i] as Vec3Like, p, velocities[i] as Vec3Like, time);
    });
    this.previous = positions.map((p) => ({ x: p.x, y: p.y, z: p.z }));
  }

  private locate(p: Vec3Like, current: string | null): string | null {
    if (current !== null) {
      const here = this.stages.find((s) => s.id === current);
      if (here !== undefined && inAny(p, here.volumes)) return current;
    }
    return this.stages.find((s) => inAny(p, s.volumes))?.id ?? null;
  }

  private checkLost(track: MarbleTrack, time: number): void {
    if (track.stage !== null) {
      track.outsideSince = null;
      return;
    }
    track.outsideSince ??= time;
    if (time - track.outsideSince >= LOST_AFTER) track.lost = true;
  }

  private checkStuck(track: MarbleTrack, i: number, p: Vec3Like, time: number): void {
    const moved = Math.hypot(p.x - track.anchor.x, p.y - track.anchor.y, p.z - track.anchor.z) > STUCK_DISTANCE;
    if (moved || this.stages.some((s) => inAny(p, s.holdZones))) {
      track.anchor = { x: p.x, y: p.y, z: p.z };
      track.anchorTime = time;
      track.stuck = false;
    } else if (time - track.anchorTime > STUCK_AFTER && !track.stuck) {
      track.stuck = true;
      this.stuckLog.push({ marble: i, stage: track.stage, time });
    }
  }

  private checkPorts(track: MarbleTrack, i: number, from: Vec3Like, to: Vec3Like, v: Vec3Like, time: number): void {
    for (const stage of this.stages) {
      const port = stage.exit;
      const dx = Math.cos(port.heading);
      const dz = Math.sin(port.heading);
      const sFrom = (from.x - port.position.x) * dx + (from.z - port.position.z) * dz;
      const sTo = (to.x - port.position.x) * dx + (to.z - port.position.z) * dz;
      if ((sFrom < 0) === (sTo < 0)) continue;
      const t = sFrom / (sFrom - sTo);
      const x = from.x + (to.x - from.x) * t - port.position.x;
      const y = from.y + (to.y - from.y) * t - port.position.y;
      const z = from.z + (to.z - from.z) * t - port.position.z;
      if (Math.abs(-x * dz + z * dx) > PORT_TOLERANCE.lateral || Math.abs(y) > PORT_TOLERANCE.vertical) continue;
      const net = track.net.get(stage.id) ?? 0;
      if (sTo >= 0) {
        track.net.set(stage.id, net + 1);
        this.counts.set(stage.id, this.passCount(stage.id) + 1);
        const event: PassEvent = { stage: stage.id, marble: i, speed: Math.hypot(v.x, v.z), time };
        this.passLog.push(event);
        this.onPass(event);
      } else if (net > 0) {
        track.net.set(stage.id, net - 1);
        this.counts.set(stage.id, this.passCount(stage.id) - 1);
      }
    }
  }
}
