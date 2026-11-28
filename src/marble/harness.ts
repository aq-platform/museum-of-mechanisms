import type { AudioBackend } from "../audio/types";
import { createRuntime } from "../core/runtime";
import type { Runtime } from "../core/runtime";
import { MarbleMachine } from "./machine";
import { loadRapier } from "./rapier";
import type { StageDefinition } from "./types";

export interface HeadlessOptions {
  /** The stages to build: real ones, and fillers for the rest. */
  stages: readonly StageDefinition[];
  /** The string modules, as for `createRuntime`. Must hold a `name` and `placard` for every stage. */
  strings: Readonly<Record<string, unknown>>;
  /** Query string, such as "?seed=7". */
  search?: string;
  /** Defaults to the silent recording backend of `createRuntime`. */
  audioBackend?: AudioBackend;
}

export interface Headless {
  readonly rt: Runtime;
  readonly machine: MarbleMachine;
}

/**
 * A machine with no renderer for tests (run them under happy-dom: the runtime builds a DOM root, and the plates are off).
 * Run it faster than real time with `rt.sim.run(seconds)`, which steps the fixed 1/120 s clock as fast as the CPU allows.
 */
export async function createHeadlessMachine(options: HeadlessOptions): Promise<Headless> {
  const rt = createRuntime({
    search: options.search ?? "",
    stringModules: options.strings,
    uiRoot: document.createElement("div"),
    ...(options.audioBackend === undefined ? {} : { audioBackend: options.audioBackend }),
  });
  const machine = new MarbleMachine(rt, await loadRapier(), options.stages, { plates: false });
  return { rt, machine };
}
