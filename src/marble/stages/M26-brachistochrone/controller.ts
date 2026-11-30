import type { Vec3Like } from "../../../audio/types";
import { TONGUE } from "./track";
import type { Lane, Track } from "./track";

/** Marbles within this distance (m) of a pocket's rest point and slower than this (m/s) are seated in it. */
const SEATED = { distance: 0.015, speed: 0.1 } as const;
/** A marble has cleared the tongue once its centre is this far (m) beyond the tongue's tip. */
const CLEARED = 0.03;
/** A marble is past the entry gate once its centre is this far (m) beyond the gate's rest point. */
const PAST_GATE = 0.06;
/** A marble this close (m) upstream of the pivot is about to be on the tongue. */
const APPROACH = 0.12;
/** The pins stay down at least this long (s) and until no marble is within this distance (m) of a pocket. */
const PINS_DOWN = { minimum: 0.4, clear: 0.12 } as const;
/** Partner wait (s), leaving time for the feed and run-out within the layout's 25 s worst-case transit. */
export const PATIENCE = 12;
/** A race is closed this long (s) after its start if a marble has not finished. */
const RACE_TIMEOUT = 10;

export interface MarbleState {
  readonly id: number;
  readonly position: Vec3Like;
  readonly speed: number;
}

export interface Race {
  /** Marble ids by lane; a lane is missing when its marble raced alone. */
  readonly marbles: Partial<Record<Lane, number>>;
  readonly start: number;
  /** Time each lane's marble crossed the finish line, from the start. */
  readonly finish: Partial<Record<Lane, number>>;
  /** The lane that crossed first, once a pair has raced. */
  winner?: Lane;
}

const distance = (a: Vec3Like, b: Vec3Like): number => Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);

/**
 * The logic of the start, free of physics bodies: it reads where the marbles are and says where the entry gate, the switch
 * tongue and the two pins should be. The entry gate lets one marble at a time on to the switch. The first marble of a pair
 * goes down the cycloid branch and waits in its pocket; as soon as it has cleared the tongue the tongue turns to the straight
 * branch for the second, and back again after that. When both are seated the pins drop together; a marble that waits too
 * long for a partner races alone.
 */
export class RaceController {
  private clock = 0;
  private open = true;
  private tongueLane: Lane = "cycloid";
  /** The branch the tongue turns to as soon as it is free. */
  private wanted: Lane = "cycloid";
  private down = false;
  private downSince = 0;
  private waitingSince: number | null = null;
  /** Where each marble near the switch was last seen along the track (x). */
  private readonly lastX = new Map<number, number>();
  private current: Race | null = null;
  private pairs = 0;
  private wins: Record<Lane, number> = { cycloid: 0, straight: 0 };
  private lastWinner: Lane | null = null;
  private lastTimes: Record<Lane, number> = { cycloid: 0, straight: 0 };
  /** Called when the pins drop and when a race is decided. */
  constructor(
    private readonly track: Track,
    private readonly onRelease: () => void,
    private readonly onWinner: (lane: Lane) => void,
  ) {}

  get tongue(): Lane {
    return this.tongueLane;
  }

  /** True while the entry gate lets marbles through: the switch is free and turned the way the next marble should go. */
  get gateOpen(): boolean {
    return this.open;
  }

  get pinsDown(): boolean {
    return this.down;
  }

  /** The lane shown as winner, until the next pair is released. */
  get winner(): Lane | null {
    return this.lastWinner;
  }

  get pairsRaced(): number {
    return this.pairs;
  }

  get wonBy(): Readonly<Record<Lane, number>> {
    return this.wins;
  }

  get times(): Readonly<Record<Lane, number>> {
    return this.lastTimes;
  }

  reset(): void {
    this.clock = 0;
    this.open = true;
    this.tongueLane = "cycloid";
    this.wanted = "cycloid";
    this.down = false;
    this.downSince = 0;
    this.waitingSince = null;
    this.lastX.clear();
    this.current = null;
    this.pairs = 0;
    this.wins = { cycloid: 0, straight: 0 };
    this.lastWinner = null;
    this.lastTimes = { cycloid: 0, straight: 0 };
  }

  private seated(marbles: readonly MarbleState[], lane: Lane): MarbleState | null {
    const rest = this.track.pockets[lane].rest;
    return marbles.find((m) => m.speed < SEATED.speed && distance(m.position, rest) < SEATED.distance) ?? null;
  }

  /**
   * Turns the tongue to the other branch once a marble has cleared its tip, but only while no marble is on the tongue or about
   * to be: a tongue that swings under a marble throws it.
   */
  private watchSwitch(marbles: readonly MarbleState[]): void {
    const { pivot } = this.track;
    const plane = pivot.x - TONGUE.length * Math.cos(TONGUE.swing) - CLEARED;
    const { gate } = this.track;
    let occupied = false;
    let between = false;
    for (const m of marbles) {
      const near = Math.abs(m.position.z - pivot.z) < 0.15 && Math.abs(m.position.y - pivot.y) < 0.2;
      const before = this.lastX.get(m.id);
      if (near) this.lastX.set(m.id, m.position.x);
      else this.lastX.delete(m.id);
      // On the way from the gate to the switch: north of the gate and east of the tongue, at the height of the feed.
      if (m.position.z < gate.rest.z - PAST_GATE && m.position.x > plane - CLEARED && m.position.y > pivot.y - 0.08) between = true;
      if (!near) continue;
      if (m.position.x < pivot.x + APPROACH && m.position.x > plane - CLEARED) occupied = true;
      if (before !== undefined && before >= plane && m.position.x < plane) this.wanted = this.tongueLane === "cycloid" ? "straight" : "cycloid";
    }
    if (!occupied) this.tongueLane = this.wanted;
    this.open = !between && this.tongueLane === this.wanted;
  }

  private release(marbles: { cycloid: MarbleState | null; straight: MarbleState | null }): void {
    this.down = true;
    this.downSince = this.clock;
    this.waitingSince = null;
    const ids: Partial<Record<Lane, number>> = {};
    if (marbles.cycloid !== null) ids.cycloid = marbles.cycloid.id;
    if (marbles.straight !== null) ids.straight = marbles.straight.id;
    this.current = { marbles: ids, start: this.clock, finish: {} };
    if (marbles.cycloid !== null && marbles.straight !== null) {
      this.pairs++;
      this.lastWinner = null;
    }
    this.onRelease();
  }

  update(dt: number, marbles: readonly MarbleState[]): void {
    this.clock += dt;
    if (this.current !== null) this.follow(marbles);

    this.watchSwitch(marbles);

    if (this.down) {
      const near = marbles.some((m) =>
        (["cycloid", "straight"] as const).some((lane) => distance(m.position, this.track.pockets[lane].rest) < PINS_DOWN.clear),
      );
      if (this.clock - this.downSince >= PINS_DOWN.minimum && !near) this.down = false;
      return;
    }

    // Keep the current pair's finish record until both lanes have finished (or timed out).
    // A following pair can wait behind the raised pins without replacing that record.
    if (this.current !== null) return;

    const seated = { cycloid: this.seated(marbles, "cycloid"), straight: this.seated(marbles, "straight") };
    const count = Number(seated.cycloid !== null) + Number(seated.straight !== null);
    if (count === 2) {
      this.release(seated);
    } else if (count === 1) {
      this.waitingSince ??= this.clock;
      if (this.clock - this.waitingSince >= PATIENCE) this.release(seated);
    } else {
      this.waitingSince = null;
    }

  }

  /** Notes who crosses the finish line first. */
  private follow(marbles: readonly MarbleState[]): void {
    const race = this.current as Race;
    for (const lane of ["cycloid", "straight"] as const) {
      const id = race.marbles[lane];
      if (id === undefined || race.finish[lane] !== undefined) continue;
      const m = marbles.find((candidate) => candidate.id === id);
      if (m !== undefined && m.position.z >= this.track.finishZ) {
        race.finish[lane] = this.clock - race.start;
        this.lastTimes[lane] = this.clock - race.start;
        if (race.marbles.cycloid !== undefined && race.marbles.straight !== undefined && race.winner === undefined) {
          race.winner = lane;
          this.lastWinner = lane;
          this.wins[lane]++;
          this.onWinner(lane);
        }
      }
    }
    const done = race.finish.cycloid !== undefined || race.marbles.cycloid === undefined;
    const doneStraight = race.finish.straight !== undefined || race.marbles.straight === undefined;
    if ((done && doneStraight) || this.clock - race.start > RACE_TIMEOUT) this.current = null;
  }
}
