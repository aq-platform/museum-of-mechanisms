import { Group, Mesh, Sphere, Vector3 } from "three";
import type { Object3D } from "three";
import { Emitter } from "../core/emitter";
import type { Mechanism } from "../core/registry";
import type { ItemStatus } from "../core/registry";
import type { Runtime } from "../core/runtime";
import { plinthOf } from "../layout";
import type { Plinth } from "../layout";
import { Showpiece } from "./showpiece";
import { buildStand } from "./stand";
import type { Stand } from "./stand";
import { SPEED_MAX, SPEED_MIN } from "./types";
import type { ExhibitCore, ExhibitDefinition, ExhibitView, ViewContext } from "./types";

/** What the panel redraws on: playback, the cutaway, or a showpiece's exploded view or how-it-works step. */
export type HostChange = "playback" | "cutaway" | "showpiece";

/** A frame longer than this (a hidden tab) advances the showpiece animations by this much only. */
const MAX_FRAME_SECONDS = 0.1;

const EPSILON = 1e-9;

/** Clamps a playback speed to 0.1-4 (R02). Ignores NaN by returning 1. */
export function clampSpeed(x: number): number {
  return Number.isFinite(x) ? Math.min(SPEED_MAX, Math.max(SPEED_MIN, x)) : 1;
}

/**
 * Turns the speed setting into model steps. The model always gets the same small dt (1/120 s); the speed
 * decides how many model steps run per fixed step: 4× runs four, 0.1× runs one in ten. The remainder is kept,
 * so the sequence is deterministic.
 */
export class Substepper {
  private carry = 0;

  /** The number of model steps to run for one fixed step at `speed`. */
  count(speed: number): number {
    this.carry += speed;
    const n = Math.floor(this.carry + EPSILON);
    this.carry = Math.max(0, this.carry - n);
    return n;
  }

  reset(): void {
    this.carry = 0;
  }
}

/**
 * One exhibit in the running museum: its model, view, plinth, placard and playback state. It registers
 * itself as a mechanism, so the simulation steps it, resets it and reports its metrics.
 */
export class ExhibitHost {
  readonly id: string;
  readonly plinth: Plinth;
  readonly core: ExhibitCore;
  readonly view: ExhibitView;
  readonly stand: Stand;
  /** The plinth frame in the world: stand and view. */
  readonly group = new Group();
  /** Covers the largest box the exhibit may fill, for the off-screen test. */
  readonly bounds: Sphere;
  readonly changes = new Emitter<HostChange>();
  private speedValue = 1;
  private cutawayOn = false;
  private readonly substeps = new Substepper();
  private readonly objectsByPart = new Map<string, Object3D[]>();
  private readonly partByObject = new Map<Object3D, string>();
  private readonly showpiece: Showpiece | null = null;

  constructor(
    private readonly rt: Runtime,
    readonly definition: ExhibitDefinition,
  ) {
    this.id = definition.id;
    const plinth = plinthOf(this.id);
    if (plinth === undefined) throw new Error(`No plinth for ${this.id}`);
    this.plinth = plinth;
    this.core = definition.create(rt.rng.stream(this.id));
    this.view = this.core.createView(this.viewContext());
    this.checkParts();
    this.applyShadows();
    if (definition.showpiece !== undefined) {
      this.showpiece = new Showpiece(definition.showpiece, definition.parts, (id) => this.objectsOf(id));
      rt.frames.on(({ dt }) => {
        if (rt.mode.state.name !== "tour") this.advanceShowpiece(Math.min(dt, MAX_FRAME_SECONDS));
      });
      rt.sim.afterStep.on((dt) => {
        if (rt.mode.state.name === "tour" && rt.tour.status === "running") this.advanceShowpiece(dt);
      });
    }

    this.stand = buildStand(rt, plinth);
    this.view.root.position.y = plinth.plinth.height;
    this.group.name = `exhibit-${this.id}`;
    this.group.position.set(plinth.x, 0, plinth.z);
    this.group.rotation.y = Math.PI / 2 - plinth.yaw;
    this.group.add(this.stand.group, this.view.root);
    rt.scene.add(this.group);

    const { assembled, exploded } = plinth.sizeLimit;
    const half = Math.max(
      Math.hypot(assembled.width, assembled.height, assembled.depth),
      Math.hypot(exploded.width, exploded.height, exploded.depth),
    ) / 2;
    this.bounds = new Sphere(new Vector3(plinth.x, plinth.plinth.height + exploded.height / 2, plinth.z), half);
    rt.strings.changes.on(() => {
      this.stand.refresh();
    });

    const mechanism: Mechanism = {
      id: this.id,
      step: (dt) => {
        this.tick(dt);
      },
      reset: () => {
        this.resetAll();
      },
      sync: () => {
        this.syncView();
      },
      onTourDwell: () => { this.playExploded(); },
      metrics: () => this.core.model.metrics,
      bounds: this.bounds,
    };
    rt.registry.register(mechanism);
    this.syncView();
  }

  /** Playing unless paused through the registry; Reset all clears the pause. */
  get playing(): boolean {
    return !this.rt.registry.isPaused(this.id);
  }

  get speed(): number {
    return this.speedValue;
  }

  get cutaway(): boolean {
    return this.cutawayOn;
  }

  get status(): ItemStatus {
    return this.rt.registry.status(this.id);
  }

  setPlaying(playing: boolean): void {
    this.rt.registry.setPaused(this.id, !playing);
    this.changes.emit("playback");
  }

  setSpeed(speed: number): void {
    this.speedValue = clampSpeed(speed);
    this.changes.emit("playback");
  }

  setCutaway(on: boolean): void {
    if (on === this.cutawayOn) return;
    this.cutawayOn = on;
    this.view.setCutaway(on);
    this.changes.emit("cutaway");
  }

  /** The exhibit's Reset button: the model returns to its starting state. Playback settings stay. */
  resetModel(): void {
    this.substeps.reset();
    // Rewind the exhibit's random stream first, so a model that draws from it starts the same way every time.
    this.rt.rng.stream(this.id).reset();
    this.core.model.reset();
    this.syncView();
  }

  /** Whether this exhibit has an exploded view and a how-it-works sequence. */
  get isShowpiece(): boolean {
    return this.showpiece !== null;
  }

  /** The exploded view is separating, holding or reassembling. */
  get exploding(): boolean {
    return this.showpiece?.exploding ?? false;
  }

  /** 0 when assembled, 1 fully exploded. */
  get explodedProgress(): number {
    return this.showpiece?.progress ?? 0;
  }

  /** 0 when the how-it-works sequence is not running, else the current step, 1 to 3. */
  get step(): number {
    return this.showpiece?.step ?? 0;
  }

  /** The parts the current how-it-works step points at. */
  get highlightedParts(): readonly string[] {
    return this.showpiece?.highlighted ?? [];
  }

  /**
   * Plays the exploded view once: the parts separate and reassemble in `EXPLODED_SECONDS` (at most 8 s). The tour calls
   * this at a showpiece. Returns false when the exhibit is not a showpiece. A view already playing is left alone.
   */
  playExploded(): boolean {
    if (this.showpiece === null) return false;
    this.showpiece.playExploded();
    this.changes.emit("showpiece");
    return true;
  }

  /** Starts the three-step how-it-works sequence from step 1. Returns false when the exhibit is not a showpiece. */
  playHowItWorks(): boolean {
    if (this.showpiece === null) return false;
    this.showpiece.playHowItWorks();
    this.changes.emit("showpiece");
    return true;
  }

  stopHowItWorks(): void {
    if (this.showpiece === null || this.showpiece.step === 0) return;
    this.showpiece.stopHowItWorks();
    this.changes.emit("showpiece");
  }

  /** Reset all (R22): the model, and also the playback settings, the cutaway and any showpiece animation. */
  private resetAll(): void {
    this.speedValue = 1;
    this.showpiece?.reset();
    this.setCutaway(false);
    this.resetModel();
    this.changes.emit("playback");
  }

  /** Runs the view's sync with the exploded displacement taken off and put back, so the view sets its own places. */
  private syncView(): void {
    this.showpiece?.detach();
    this.view.sync();
    this.showpiece?.attach();
  }

  private advanceShowpiece(dt: number): void {
    const showpiece = this.showpiece;
    if (showpiece === null) return;
    const { exploding, step } = showpiece;
    showpiece.advance(dt);
    showpiece.refresh();
    if (showpiece.exploding !== exploding || showpiece.step !== step) this.changes.emit("showpiece");
  }

  private tick(dt: number): void {
    const n = this.substeps.count(this.speedValue);
    for (let i = 0; i < n; i++) this.core.model.step(dt);
  }

  /** The declared part that `object` belongs to, or null. */
  partOf(object: Object3D | null): string | null {
    for (let o = object; o !== null; o = o.parent) {
      const id = this.partByObject.get(o);
      if (id !== undefined) return id;
    }
    return null;
  }

  /** The objects named as part `id`. */
  objectsOf(id: string): readonly Object3D[] {
    return this.objectsByPart.get(id) ?? [];
  }

  private viewContext(): ViewContext {
    const { rt, id } = this;
    const world = new Vector3();
    const at = (source: Object3D): Vector3 => {
      source.updateWorldMatrix(true, false);
      return world.setFromMatrixPosition(source.matrixWorld);
    };
    const host = this;
    return {
      materials: rt.materials,
      units: rt.units,
      strings: { get: (key) => rt.strings.get(id, key), changes: rt.strings.changes },
      state: {
        get playing() {
          return host.playing;
        },
        get speed() {
          return host.speed;
        },
      },
      part: (partId, object) => {
        if (!this.definition.parts.includes(partId)) throw new Error(`${id}: "${partId}" is not a declared part`);
        const list = this.objectsByPart.get(partId) ?? [];
        list.push(object);
        this.objectsByPart.set(partId, list);
        this.partByObject.set(object, partId);
      },
      audio: {
        impulse: (source, options) => {
          rt.audio.impulse(at(source).clone(), options);
        },
        loop: (source, options) =>
          rt.audio.loop(
            {
              get position() {
                return at(source);
              },
            },
            options,
          ),
      },
    };
  }

  private checkParts(): void {
    const missing = this.definition.parts.filter((p) => !this.objectsByPart.has(p));
    if (missing.length > 0) throw new Error(`${this.id}: the view never named the parts ${missing.join(", ")}`);
  }

  /** R16: every solid mesh casts a shadow and receives one. Exhibits never create lights. */
  private applyShadows(): void {
    const glass = this.rt.materials.get("glass");
    this.view.root.traverse((o) => {
      if ((o as { isLight?: boolean }).isLight === true) throw new Error(`${this.id}: exhibits must not create lights`);
      if (o instanceof Mesh) {
        o.castShadow = o.material !== glass;
        o.receiveShadow = true;
      }
    });
  }
}
