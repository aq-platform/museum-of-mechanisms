/** The contract between an exhibit directory and the framework (spec section 4, R01-R07, R16, R17, R25). */
import type { Object3D } from "three";
import type { Materials } from "../core/materials";
import type { Emitter } from "../core/emitter";
import type { Metrics } from "../core/registry";
import type { RngStream } from "../core/rng";
import type { Lang } from "../core/strings";
import type { UnitKind, Units } from "../core/units";
import type { ImpulseOptions, LoopHandle, LoopOptions } from "../audio/engine";

/** Whether the exhibit's headline claim is true right now, from the model's own numbers. */
export interface Criterion {
  readonly met: boolean;
  /** A diagnostic for tests and failure messages, with the numbers behind `met`. Never shown to visitors (R14). */
  readonly detail: string;
}

/**
 * The mathematics of an exhibit. A model imports neither Three.js nor the DOM, so it runs in Node.
 * `metrics` and `criterion` are read live (use getters).
 */
export interface ExhibitModel {
  /** Advances by `dt` simulated seconds. The framework always passes 1/120. Must cost at most 20 µs. */
  step(dt: number): void;
  /** Back to the starting state, including every adjustable parameter. */
  reset(): void;
  /** Flat camelCase record in SI units (R25). Values are finite numbers, strings, booleans or number arrays. */
  readonly metrics: Metrics;
  readonly criterion: Criterion;
}

/** Units for a number shown to the visitor. A `UnitKind` follows the metric/imperial toggle; the others do not. */
export type ControlUnit = UnitKind | "ratio" | "count" | "none";

export interface Point2 {
  readonly x: number;
  readonly y: number;
}

interface ControlBase {
  /** Unique within the exhibit; its label is the string `control.<id>`. */
  readonly id: string;
}

export interface ButtonControl extends ControlBase {
  readonly kind: "button";
  run(): void;
}

export interface ToggleControl extends ControlBase {
  readonly kind: "toggle";
  get(): boolean;
  set(value: boolean): void;
}

export interface SliderControl extends ControlBase {
  readonly kind: "slider";
  readonly min: number;
  readonly max: number;
  readonly step: number;
  /** Values are SI; a `UnitKind` here is converted for display only. */
  readonly unit: ControlUnit;
  get(): number;
  set(value: number): void;
}

export interface NumberControl extends ControlBase {
  readonly kind: "number";
  readonly min: number;
  readonly max: number;
  readonly step: number;
  readonly unit: ControlUnit;
  get(): number;
  set(value: number): void;
}

export interface SelectControl extends ControlBase {
  readonly kind: "select";
  /** Option ids, at least two; option labels are the strings `option.<controlId>.<optionId>`. */
  readonly options: readonly string[];
  get(): string;
  set(value: string): void;
}

export interface TextControl extends ControlBase {
  readonly kind: "text";
  readonly maxLength: number;
  get(): string;
  set(value: string): void;
}

/** A grid of switches (E36). Cell (row, col) counts from the top left. */
export interface GridControl extends ControlBase {
  readonly kind: "grid";
  readonly rows: number;
  readonly cols: number;
  get(row: number, col: number): boolean;
  set(row: number, col: number, value: boolean): void;
}

export interface PadPreset {
  /** Its label is the string `preset.<controlId>.<id>`. */
  readonly id: string;
  /** Points in the unit square, y downward. */
  readonly path: readonly Point2[];
}

/** A drawing pad (E22). Presets let keyboard users draw (R11). `draw` receives a path in the unit square. */
export interface PadControl extends ControlBase {
  readonly kind: "pad";
  readonly presets: readonly PadPreset[];
  draw(path: readonly Point2[]): void;
}

export type Control =
  | ButtonControl
  | ToggleControl
  | SliderControl
  | NumberControl
  | SelectControl
  | TextControl
  | GridControl
  | PadControl;

export type ControlKind = Control["kind"];

/** A live measured quantity shown in the panel (R04). Its label is the string `readout.<key>`. */
export interface Readout {
  /** A numeric metric. */
  readonly key: string;
  readonly unit: ControlUnit;
}

/** A displacement in metres: x across the hall, y up, z along it. */
export type Vec3 = readonly [number, number, number];

/**
 * What a showpiece (E08, E15, E19, E28, E32, E35, E36, E40) adds: an exploded view and a three-step "how it works"
 * sequence. Both name parts only, so the view needs no extra code: the framework moves and highlights the objects the
 * view named with `ctx.part`.
 */
export interface ShowpieceSpec {
  /**
   * Where each declared part goes in the fully exploded view, as a displacement from its assembled place in the frame
   * of its parent object. List every part; a part that stays put (the base) has `[0, 0, 0]`. A part inside a rotating
   * group should move along that group's axis, so the displacement does not turn with it.
   */
  readonly exploded: Readonly<Record<string, Vec3>>;
  /** The parts highlighted in each of the three steps; the caption is the string `step.1`, `step.2` or `step.3`. */
  readonly steps: readonly [readonly string[], readonly string[], readonly string[]];
}

/** What the framework gives a view. */
export interface ViewContext {
  /** The four shared materials. Every mesh takes one of them (R17). */
  readonly materials: Materials;
  readonly units: Units;
  /** Text from this exhibit's strings file (R14). `changes` fires when the language changes. */
  readonly strings: {
    get(key: string): string;
    readonly changes: Emitter<Lang>;
  };
  /** Live play state, so sounds can follow it. */
  readonly state: { readonly playing: boolean; readonly speed: number };
  /** Names `object` (a mesh or a group) as the declared part `id` for hovering (R05). */
  part(id: string, object: Object3D): void;
  /** Sound at the world position of `source` (R07). Volume falls with distance. */
  readonly audio: {
    impulse(source: Object3D, options: ImpulseOptions): void;
    loop(source: Object3D, options: LoopOptions): LoopHandle;
  };
}

/**
 * The scene graph of an exhibit. `root` has its origin at the centre of the plinth top, x across the
 * hall, y up and z along it, and must stay inside the plinth's assembled size limit.
 * It never contains lights (R16): spotlights belong to the runtime.
 */
export interface ExhibitView {
  readonly root: Object3D;
  /** Copies model state to meshes and starts sounds. Called every frame in view, every 8th frame out of view. */
  sync(): void;
  /** R06: reveal hidden parts (hide or ghost the casing). Must be undone exactly by `setCutaway(false)`. */
  setCutaway(on: boolean): void;
}

/** A model with its controls, and the view that draws it. */
export interface ExhibitCore {
  readonly model: ExhibitModel;
  readonly controls: readonly Control[];
  createView(ctx: ViewContext): ExhibitView;
}

export interface ExhibitDefinition {
  /** E01-E40. */
  readonly id: string;
  /** Ids of at least five named parts; names are the strings `part.<id>` (R05). */
  readonly parts: readonly string[];
  /** At least one measured quantity (R04). */
  readonly readouts: readonly Readout[];
  /** Showpieces only: the exploded view and the how-it-works steps. */
  readonly showpiece?: ShowpieceSpec;
  /** Builds a fresh model for the stream `rng` with its controls and view factory. */
  create(rng: RngStream): ExhibitCore;
}

/** What an exhibit's `index.ts` passes to `defineExhibit`. */
export interface ExhibitSpec<M extends ExhibitModel> {
  readonly id: string;
  readonly parts: readonly string[];
  readonly readouts: readonly Readout[];
  /** Showpieces (E08, E15, E19, E28, E32, E35, E36, E40) declare their exploded view and steps here. */
  readonly showpiece?: ShowpieceSpec;
  /** The model of src/exhibits/<dir>/model.ts. Draw from `rng`, never from Math.random. */
  createModel(rng: RngStream): M;
  /** At least one control specific to the mechanism (R03). Framework controls are not listed here. */
  controls(model: M): readonly Control[];
  createView(ctx: ViewContext, model: M): ExhibitView;
}

/** Playback limits of every exhibit (R02). */
export const SPEED_MIN = 0.1;
export const SPEED_MAX = 4;
export const SPEED_STEP = 0.1;

/** The most the model step may cost on average, in microseconds. */
export const STEP_BUDGET_MICROSECONDS = 20;

/** The exploded view separates for 3 s, holds for 1.5 s and reassembles for 3 s: 7.5 s, inside the 8 s limit. */
export const EXPLODE_OUT_SECONDS = 3;
export const EXPLODE_HOLD_SECONDS = 1.5;
export const EXPLODE_BACK_SECONDS = 3;
export const EXPLODED_SECONDS = EXPLODE_OUT_SECONDS + EXPLODE_HOLD_SECONDS + EXPLODE_BACK_SECONDS;
/** The longest the exploded view may take, so it fits the 12 s showpiece dwell of the tour. */
export const EXPLODED_MAX_SECONDS = 8;

/** The how-it-works sequence has this many steps, each shown for this long. */
export const HOW_IT_WORKS_STEPS = 3;
export const STEP_SECONDS = 6;
