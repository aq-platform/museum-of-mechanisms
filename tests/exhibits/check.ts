/** The conformance check every exhibit must pass (spec R01-R07, R16, R17, R25 and the size limits). Returns problems as text. */
import { Box3, Mesh } from "three";
import { vi } from "vitest";
import type { Material, Object3D } from "three";
import { exhibitDef, isExhibitId } from "../../src/catalog";
import { createRuntime } from "../../src/core/runtime";
import type { Runtime } from "../../src/core/runtime";
import { Rng } from "../../src/core/rng";
import { LANGS } from "../../src/core/strings";
import { NullBackend } from "../../src/audio/null-backend";
import { ExhibitController } from "../../src/exhibits/controller";
import { ExhibitHost } from "../../src/exhibits/host";
import { ExhibitPanel } from "../../src/exhibits/panel";
import { PLACARD_BODY_LINES, placardBodyLines, placardParts } from "../../src/exhibits/stand";
import { EXPLODED_MAX_SECONDS, HOW_IT_WORKS_STEPS, SPEED_MAX, SPEED_MIN, STEP_BUDGET_MICROSECONDS, STEP_SECONDS } from "../../src/exhibits/types";
import type { Control, ExhibitCore, ExhibitDefinition } from "../../src/exhibits/types";
import { plinthOf } from "../../src/layout";
import type { Plinth } from "../../src/layout";

export interface CheckInput {
  readonly definition: ExhibitDefinition;
  /** The `src/strings/*.ts` modules, keyed by path. */
  readonly stringModules: Readonly<Record<string, unknown>>;
  /** Source text of the exhibit's model.ts, or undefined when it has none. */
  readonly modelSource: string | undefined;
}

const FRAME = 1 / 60;
const CAMEL = /^[a-z][A-Za-z0-9]*$/;
const WORDS = (text: string): number => text.split(/\s+/).filter((w) => w.length > 0).length;

/** A canvas 2D context that draws nothing: happy-dom has none. */
export function installFakeCanvas(): void {
  const context = new Proxy(
    {},
    {
      get: (_t, key) => (key === "measureText" ? (text: string) => ({ width: text.length * 8 }) : () => undefined),
      set: () => true,
    },
  );
  HTMLCanvasElement.prototype.getContext = (() => context) as unknown as HTMLCanvasElement["getContext"];
}

function stripComments(source: string): string {
  return source.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
}

/** Problems with a model's source: it may import neither Three.js nor the DOM, and draws no unseeded randomness. */
export function modelSourceProblems(source: string): string[] {
  const code = stripComments(source);
  const out: string[] = [];
  if (/from\s+["']three/.test(code)) out.push("model.ts imports Three.js");
  if (/from\s+["']\.\/view/.test(code)) out.push("model.ts imports the view");
  const dom = /\b(document|window|navigator|HTMLElement|requestAnimationFrame|localStorage)\b/.exec(code);
  if (dom !== null) out.push(`model.ts uses the DOM (${dom[1]})`);
  if (/\bMath\.random\b/.test(code)) out.push("model.ts uses Math.random; draw from the rng stream");
  return out;
}

function metricProblems(metrics: Readonly<Record<string, unknown>>): string[] {
  const out: string[] = [];
  const keys = Object.keys(metrics);
  if (keys.length === 0) out.push("metrics are empty");
  for (const key of keys) {
    if (!CAMEL.test(key)) out.push(`metric "${key}" is not camelCase`);
    const v = metrics[key];
    const ok =
      (typeof v === "number" && Number.isFinite(v)) ||
      typeof v === "string" ||
      typeof v === "boolean" ||
      (Array.isArray(v) && v.every((n) => typeof n === "number" && Number.isFinite(n)));
    if (!ok) out.push(`metric "${key}" is not a finite number, string, boolean or number array`);
  }
  return out;
}

const snapshot = (core: ExhibitCore): string => JSON.stringify([core.model.metrics, core.model.criterion.met]);

function fresh(def: ExhibitDefinition, seed = 1): ExhibitCore {
  return def.create(new Rng(seed).stream(def.id));
}

function run(core: ExhibitCore, seconds: number): void {
  for (let i = 0; i < Math.round(seconds * 120); i++) core.model.step(1 / 120);
}

/** Applies a visitor action to a control, for the check that controls change behaviour. */
function perturb(control: Control): void {
  switch (control.kind) {
    case "button":
      control.run();
      return;
    case "toggle":
      control.set(!control.get());
      return;
    case "slider":
    case "number":
      control.set(control.get() >= control.max ? control.min : control.max);
      return;
    case "select":
      control.set(control.options.find((o) => o !== control.get()) ?? control.get());
      return;
    case "text":
      control.set("ABCDEFGHIJKLMNOP".slice(0, control.maxLength));
      return;
    case "grid":
      control.set(0, 0, !control.get(0, 0));
      return;
    case "pad":
      control.draw(control.presets[control.presets.length - 1]?.path ?? []);
  }
}

function controlProblems(core: ExhibitCore): string[] {
  const out: string[] = [];
  const ids = new Set<string>();
  for (const c of core.controls) {
    if (ids.has(c.id)) out.push(`control id "${c.id}" is used twice`);
    ids.add(c.id);
    switch (c.kind) {
      case "slider":
      case "number": {
        if (!(Number.isFinite(c.min) && Number.isFinite(c.max) && c.min < c.max && c.step > 0)) out.push(`control "${c.id}" has a bad range`);
        const v = c.get();
        if (!(v >= c.min - 1e-9 && v <= c.max + 1e-9)) out.push(`control "${c.id}" starts at ${v}, outside ${c.min}-${c.max}`);
        c.set(c.max);
        if (Math.abs(c.get() - c.max) > 1e-6 * Math.max(1, Math.abs(c.max))) out.push(`control "${c.id}" does not accept its maximum`);
        c.set(c.min);
        if (Math.abs(c.get() - c.min) > 1e-6 * Math.max(1, Math.abs(c.min))) out.push(`control "${c.id}" does not accept its minimum`);
        break;
      }
      case "select": {
        if (c.options.length < 2) out.push(`select "${c.id}" needs at least two options`);
        for (const o of c.options) {
          c.set(o);
          if (c.get() !== o) out.push(`select "${c.id}" does not accept "${o}"`);
        }
        break;
      }
      case "text": {
        if (!Number.isInteger(c.maxLength) || c.maxLength < 1) out.push(`text "${c.id}" needs a maxLength`);
        break;
      }
      case "grid": {
        if (c.rows < 1 || c.cols < 1) out.push(`grid "${c.id}" is empty`);
        const before = c.get(0, 0);
        c.set(0, 0, !before);
        if (c.get(0, 0) === before) out.push(`grid "${c.id}" ignores set`);
        break;
      }
      case "pad": {
        if (c.presets.length === 0) out.push(`pad "${c.id}" needs preset paths for keyboard users (R11)`);
        for (const p of c.presets) {
          const ok = p.path.length >= 2 && p.path.every((q) => q.x >= 0 && q.x <= 1 && q.y >= 0 && q.y <= 1);
          if (!ok) out.push(`pad "${c.id}" preset "${p.id}" needs two or more points in the unit square`);
        }
        break;
      }
      case "toggle":
      case "button":
        break;
    }
  }
  return out;
}

function boxIn(root: Object3D): Box3 {
  root.updateWorldMatrix(true, true);
  const inverse = root.matrixWorld.clone().invert();
  const box = new Box3();
  root.traverse((o) => {
    if (!(o instanceof Mesh)) return;
    for (let p: Object3D | null = o; p !== null; p = p.parent) if (!p.visible) return;
    o.geometry.computeBoundingBox();
    const b = o.geometry.boundingBox;
    if (b !== null) box.union(b.clone().applyMatrix4(inverse.clone().multiply(o.matrixWorld)));
  });
  return box;
}

/** The way `root`'s visible meshes leave `limit` (the box above the plinth top), or null when they fit. */
function sizeProblem(label: string, root: Object3D, limit: Plinth["sizeLimit"]["assembled"]): string | null {
  const b = boxIn(root);
  if (b.isEmpty()) return null;
  const tol = 1e-3;
  const fits =
    b.min.x >= -limit.width / 2 - tol &&
    b.max.x <= limit.width / 2 + tol &&
    b.min.z >= -limit.depth / 2 - tol &&
    b.max.z <= limit.depth / 2 + tol &&
    b.min.y >= -tol &&
    b.max.y <= limit.height + tol;
  if (fits) return null;
  const f = (n: number): string => n.toFixed(2);
  return `${label}: box x ${f(b.min.x)}..${f(b.max.x)}, y ${f(b.min.y)}..${f(b.max.y)}, z ${f(b.min.z)}..${f(b.max.z)} exceeds the size limit ${limit.width} x ${limit.height} x ${limit.depth}`;
}

function meshes(root: Object3D): Mesh[] {
  const out: Mesh[] = [];
  root.traverse((o) => {
    if (o instanceof Mesh) out.push(o);
  });
  return out;
}

function materialSignature(root: Object3D): string {
  return meshes(root)
    .map((m) => {
      let visible = true;
      for (let p: Object3D | null = m; p !== null; p = p.parent) visible = visible && p.visible;
      const mat = m.material as Material;
      return `${m.uuid}:${visible}:${mat.uuid}:${mat.opacity}`;
    })
    .join("|");
}

function stringProblems(rt: Runtime, def: ExhibitDefinition, core: ExhibitCore): string[] {
  const out: string[] = [];
  const keys = [
    "name",
    "placard",
    "origin",
    "era",
    "summary",
    ...def.parts.map((p) => `part.${p}`),
    ...def.readouts.map((r) => `readout.${r.key}`),
  ];
  if (def.showpiece !== undefined) for (let i = 1; i <= HOW_IT_WORKS_STEPS; i++) keys.push(`step.${i}`);
  for (const c of core.controls) {
    keys.push(`control.${c.id}`);
    if (c.kind === "select") for (const o of c.options) keys.push(`option.${c.id}.${o}`);
    if (c.kind === "pad") for (const p of c.presets) keys.push(`preset.${c.id}.${p.id}`);
  }
  const original = rt.strings.lang;
  for (const lang of LANGS) {
    rt.strings.setLang(lang);
    for (const key of keys) if (!rt.strings.has(def.id, key)) out.push(`string ${key} is missing in ${lang}`);
    if (rt.strings.has(def.id, "placard")) {
      const n = WORDS(rt.strings.get(def.id, "placard"));
      if (n < 40 || n > 80) out.push(`placard (${lang}) has ${n} words, need 40-80`);
    }
    if (rt.strings.has(def.id, "summary") && /\n/.test(rt.strings.get(def.id, "summary"))) out.push(`summary (${lang}) must be one line`);
    if (["placard", "origin", "era"].every((k) => rt.strings.has(def.id, k))) {
      const lines = placardBodyLines(placardParts(rt, def.id).body);
      if (lines > PLACARD_BODY_LINES) out.push(`placard (${lang}) needs ${lines} lines, the plate holds ${PLACARD_BODY_LINES}`);
    }
  }
  rt.strings.setLang(original);
  return out;
}

function viewProblems(def: ExhibitDefinition, input: CheckInput, tickClock: () => void): string[] {
  const out: string[] = [];
  const backend = new NullBackend();
  const rt = createRuntime({ search: "", stringModules: input.stringModules, uiRoot: document.createElement("div"), audioBackend: backend });
  const plinth = plinthOf(def.id);
  if (plinth === undefined) return [`no plinth for ${def.id} in layout.ts`];

  let host: ExhibitHost;
  try {
    host = new ExhibitHost(rt, def);
  } catch (error) {
    return [`could not build: ${error instanceof Error ? error.message : String(error)}`];
  }
  const root = host.view.root;
  out.push(...stringProblems(rt, def, host.core));

  // Parts (R05).
  for (const part of def.parts) {
    const objects = host.objectsOf(part);
    if (!objects.some((o) => meshes(o).length > 0)) out.push(`part "${part}" has no mesh`);
  }

  // Materials (R17) and shadows (R16).
  const shared = new Set<Material>((["brass", "steel", "wood", "glass"] as const).map((k) => rt.materials.get(k)));
  for (const m of meshes(root)) {
    const mat = m.material as Material & { map?: unknown };
    if (!shared.has(mat) && (mat.map === null || mat.map === undefined)) {
      out.push(`mesh "${m.name || m.uuid}" uses a material that is not brass, steel, wood, glass or textured (R17)`);
      break;
    }
  }
  const glass = rt.materials.get("glass");
  if (meshes(root).some((m) => m.material !== glass && !m.castShadow)) out.push("a solid mesh does not cast a shadow (R16)");
  if (!meshes(host.stand.group).some((m) => m.receiveShadow)) out.push("the plinth does not receive shadows (R16)");

  // Size limit, assembled, while running and in cutaway.
  const limit = plinth.sizeLimit.assembled;
  const within = (label: string): void => {
    const problem = sizeProblem(label, root, limit);
    if (problem !== null) out.push(problem);
  };
  within("at rest");
  for (let t = 0; t < 10; t++) {
    rt.sim.run(0.5);
    rt.sim.sync(() => true);
    if (t % 3 === 0) within(`at ${(t + 1) / 2} s`);
  }

  // Cutaway (R06).
  const before = materialSignature(root);
  host.setCutaway(true);
  const during = materialSignature(root);
  if (during === before) out.push("the cutaway reveals nothing (R06)");
  rt.sim.run(2);
  rt.sim.sync(() => true);
  within("in cutaway");
  host.setCutaway(false);
  if (materialSignature(root) !== before) out.push("leaving the cutaway does not restore the view (R06)");

  // Sound follows motion (R07).
  rt.audio.setListener({ x: plinth.x, y: plinth.plinth.height + 1, z: plinth.z });
  backend.events.length = 0;
  for (let i = 0; i < 20 * 60; i++) {
    rt.sim.run(FRAME);
    rt.sim.sync(() => true);
    tickClock();
  }
  const sounds = (): number => backend.events.filter((e) => e.type === "impulse" || e.type === "loopStart").length;
  if (sounds() === 0) out.push("no sound in 20 s of motion (R07)");
  host.setPlaying(false);
  const metricsBefore = JSON.stringify(rt.registry.metrics(def.id));
  backend.events.length = 0;
  for (let i = 0; i < 3 * 60; i++) {
    rt.sim.run(FRAME);
    rt.sim.sync(() => true);
    tickClock();
  }
  if (backend.events.some((e) => e.type === "impulse")) out.push("impulse sounds continue while paused; sound must follow the motion (R07)");
  if (JSON.stringify(rt.registry.metrics(def.id)) !== metricsBefore) out.push("the model moves while paused (R02)");
  host.setPlaying(true);

  // Speed (R02).
  host.setSpeed(100);
  if (host.speed !== SPEED_MAX) out.push("speed does not stop at 4×");
  host.setSpeed(0.01);
  if (host.speed !== SPEED_MIN) out.push("speed does not stop at 0.1×");
  host.setSpeed(1);

  // Panel (R02, R03, R04, R11).
  const container = document.createElement("div");
  document.body.appendChild(container);
  const panel = new ExhibitPanel(rt, host, container);
  out.push(...panelProblems(panel.element, def, host));
  out.push(...showpieceViewProblems(rt, host, def, plinth, panel.element, tickClock));
  container.remove();

  // Placard (R01), language (R14), registration (R25).
  const text = host.stand.placardText();
  const en = placardParts(rt, def.id);
  for (const want of [def.id, rt.strings.itemName(def.id), rt.strings.get(def.id, "origin"), rt.strings.get(def.id, "era")]) {
    if (!text.includes(want)) out.push(`the placard lacks "${want}" (R01)`);
  }
  rt.strings.setLang("es");
  if (host.stand.placardText() === text) out.push("the placard does not change with the language (R14)");
  if (!host.stand.placardText().includes(placardParts(rt, def.id).heading)) out.push("the placard does not follow the language (R14)");
  rt.strings.setLang("en");
  if (host.stand.placardText() !== `${en.heading}\n${en.body}`) out.push("the placard does not return to English");
  if (!rt.registry.isOperating(def.id)) out.push("the exhibit is not operating after the run");
  if (JSON.stringify(rt.registry.metrics(def.id)) === "{}") out.push("the registry reports no metrics (R25)");
  return out;
}

function interactiveProblems(panel: HTMLElement): string[] {
  const out: string[] = [];
  for (const node of panel.querySelectorAll("button, input, select, textarea, canvas, [tabindex]")) {
    const tabindex = node.getAttribute("tabindex");
    if (tabindex !== null && Number(tabindex) < 0) out.push(`${node.tagName.toLowerCase()} is not reachable by keyboard (R11)`);
    if (node.tagName === "CANVAS" && tabindex === null) out.push("a canvas control is not focusable (R11)");
    const named = (node.getAttribute("aria-label") ?? "") !== "" || (node.closest("label")?.textContent ?? "").trim() !== "" || (node.textContent ?? "").trim() !== "";
    if (!named) out.push(`${node.tagName.toLowerCase()} has no accessible name (R11)`);
  }
  return out;
}

function panelProblems(panel: HTMLElement, def: ExhibitDefinition, host: ExhibitHost): string[] {
  const out = interactiveProblems(panel);
  const q = <T extends Element>(selector: string): T | null => panel.querySelector<T>(selector);
  const play = q<HTMLButtonElement>("[data-action=play]");
  const reset = q<HTMLButtonElement>("[data-action=reset]");
  const speed = q<HTMLInputElement>("[data-action=speed]");
  const cutaway = q<HTMLInputElement>("[data-action=cutaway]");
  if (play === null || reset === null || speed === null || cutaway === null) return [...out, "the panel lacks Play/Pause, Reset, speed or cutaway (R02, R06)"];
  if (Number(speed.min) !== SPEED_MIN || Number(speed.max) !== SPEED_MAX) out.push(`the speed slider runs ${speed.min}-${speed.max}, need ${SPEED_MIN}-${SPEED_MAX} (R02)`);
  play.click();
  if (host.playing) out.push("the Pause button does not pause (R02)");
  play.click();
  if (!host.playing) out.push("the Play button does not resume (R02)");
  speed.value = "2";
  speed.dispatchEvent(new Event("input"));
  if (host.speed !== 2) out.push("the speed slider does not set the speed (R02)");
  host.setSpeed(1);
  cutaway.checked = true;
  cutaway.dispatchEvent(new Event("change"));
  if (!host.cutaway) out.push("the cutaway checkbox does nothing (R06)");
  host.setCutaway(false);
  for (const c of host.core.controls) {
    if (q(`[data-control="${c.id}"]`) === null) out.push(`the panel lacks control "${c.id}" (R03)`);
  }
  for (const r of def.readouts) {
    const dd = q(`[data-readout="${r.key}"]`);
    const text = dd?.textContent ?? "";
    if (text === "" || text === "—") out.push(`readout "${r.key}" shows no value (R04)`);
    else if (r.unit !== "none" && r.unit !== "count" && !/[^\d.\s-]/.test(text)) out.push(`readout "${r.key}" shows no unit (R04)`);
  }
  return out;
}

/** Every way `input.definition` breaks the exhibit contract. An empty list means it conforms. */
export function checkExhibit(input: CheckInput): string[] {
  const def = input.definition;
  const out: string[] = [];
  if (!isExhibitId(def.id)) return [`"${def.id}" is not an exhibit id`];

  if (def.parts.length < 5) out.push(`${def.parts.length} parts named, need at least 5 (R05)`);
  if (new Set(def.parts).size !== def.parts.length) out.push("part ids repeat");
  for (const p of def.parts) if (!/^[a-zA-Z][a-zA-Z0-9]*$/.test(p)) out.push(`part id "${p}" must be letters and digits`);
  if (def.readouts.length === 0) out.push("no readout (R04)");
  out.push(...showpieceSpecProblems(def));

  if (input.modelSource === undefined) out.push("model.ts is missing");
  else out.push(...modelSourceProblems(input.modelSource));

  // The model alone.
  let core: ExhibitCore;
  try {
    core = fresh(def);
  } catch (error) {
    return [...out, `createModel threw: ${String(error)}`];
  }
  out.push(...metricProblems(core.model.metrics));
  for (const r of def.readouts) {
    const v = core.model.metrics[r.key];
    if (typeof v !== "number" || !Number.isFinite(v)) out.push(`readout "${r.key}" is not a finite numeric metric (R04)`);
  }
  const criterion = core.model.criterion;
  if (typeof criterion.met !== "boolean" || typeof criterion.detail !== "string") out.push("criterion needs { met: boolean, detail: string }");
  if (core.controls.length === 0) out.push("no exhibit-specific control (R03)");

  const start = snapshot(core);
  try {
    run(core, 1);
  } catch (error) {
    return [...out, `step threw: ${String(error)}`];
  }
  out.push(...metricProblems(core.model.metrics));

  // Determinism: the same seed gives the same state.
  const twin = fresh(def);
  run(twin, 1);
  if (snapshot(twin) !== snapshot(core)) out.push("two models with the same seed differ after 1 s");

  // Reset returns to the starting state.
  const again = new Rng(1);
  const reset = def.create(again.stream(def.id));
  run(reset, 2);
  again.reset();
  reset.model.reset();
  if (snapshot(reset) !== start) out.push("reset() does not return to the starting state");

  // Controls (R03).
  const problems = controlProblems(fresh(def));
  out.push(...problems);
  if (problems.length === 0 && core.controls.length > 0) {
    const baseline = fresh(def);
    run(baseline, 2);
    const base = snapshot(baseline);
    let changed = false;
    for (const control of core.controls) {
      const probe = fresh(def);
      const target = probe.controls.find((c) => c.id === control.id);
      if (target === undefined) continue;
      perturb(target);
      run(probe, 2);
      if (snapshot(probe) !== base) changed = true;
      const rng = new Rng(1);
      const again2 = def.create(rng.stream(def.id));
      const t2 = again2.controls.find((c) => c.id === control.id);
      if (t2 !== undefined) perturb(t2);
      run(again2, 1);
      rng.reset();
      again2.model.reset();
      if (snapshot(again2) !== start) out.push(`reset() does not undo control "${control.id}"`);
    }
    if (!changed) out.push("no control changes the model's behaviour (R03)");
  }

  // Cost of a step.
  const bench = fresh(def);
  run(bench, 1);
  let best = Infinity;
  for (let round = 0; round < 3; round++) {
    const t0 = performance.now();
    for (let i = 0; i < 4000; i++) bench.model.step(1 / 120);
    best = Math.min(best, ((performance.now() - t0) * 1000) / 4000);
  }
  if (best > STEP_BUDGET_MICROSECONDS) out.push(`step() costs ${best.toFixed(1)} µs, the budget is ${STEP_BUDGET_MICROSECONDS} µs`);

  // The voice limit counts in wall-clock time, so give the view a clock that follows simulated frames.
  let clock = 0;
  const spy = vi.spyOn(performance, "now").mockImplementation(() => clock);
  try {
    out.push(...viewProblems(def, input, () => (clock += FRAME * 1000)));
  } finally {
    spy.mockRestore();
  }
  return out;
}

/** Problems with a showpiece's declaration: an offset for every part, three steps, and none of this for other exhibits. */
export function showpieceSpecProblems(def: ExhibitDefinition): string[] {
  const spec = def.showpiece;
  const required = exhibitDef(def.id)?.showpiece === true;
  if (spec === undefined) return required ? [`${def.id} is a showpiece and declares no exploded view and how-it-works steps`] : [];
  if (!required) return [`${def.id} is not a showpiece but declares an exploded view`];
  const out: string[] = [];
  let moving = 0;
  for (const part of def.parts) {
    const offset = spec.exploded[part];
    if (offset === undefined) out.push(`the exploded view has no offset for part "${part}"`);
    else if (offset.length !== 3 || !offset.every((n) => Number.isFinite(n))) out.push(`the exploded offset of "${part}" is not three finite numbers`);
    else if (Math.hypot(...offset) >= MIN_SEPARATION) moving++;
  }
  for (const part of Object.keys(spec.exploded)) if (!def.parts.includes(part)) out.push(`the exploded view names "${part}", which is not a declared part`);
  if (moving < def.parts.length / 2) out.push(`only ${moving} of ${def.parts.length} parts separate by ${MIN_SEPARATION} m in the exploded view; at least half must`);
  if (spec.steps.length !== HOW_IT_WORKS_STEPS) out.push(`how it works needs ${HOW_IT_WORKS_STEPS} steps, has ${spec.steps.length}`);
  spec.steps.forEach((parts, i) => {
    if (parts.length === 0) out.push(`step ${i + 1} highlights no part`);
    for (const p of parts) if (!def.parts.includes(p)) out.push(`step ${i + 1} highlights "${p}", which is not a declared part`);
    const next = spec.steps[i + 1];
    if (next !== undefined && [...parts].sort().join() === [...next].sort().join()) out.push(`steps ${i + 1} and ${i + 2} highlight the same parts`);
  });
  return out;
}

/** The least a part must travel in the exploded view to count as separated, in metres. */
const MIN_SEPARATION = 0.05;

/**
 * A showpiece's exploded view and how-it-works sequence, played through the panel buttons on a simulated frame clock:
 * the exploded view takes at most 8 s, stays inside the exploded size limit, and puts every part back; each step lights
 * its parts and only those, in order.
 */
function showpieceViewProblems(rt: Runtime, host: ExhibitHost, def: ExhibitDefinition, plinth: Plinth, panel: HTMLElement, tickClock: () => void): string[] {
  const spec = def.showpiece;
  if (spec === undefined) return [];
  // Missing step texts are reported with the other strings; the panel cannot show a caption without them.
  if (!spec.steps.every((_, i) => rt.strings.has(def.id, `step.${i + 1}`))) return [];
  const out: string[] = [];
  const root = host.view.root;
  const dt = 1 / 60;
  let frame = 0;
  const tick = (): void => {
    frame++;
    rt.sim.run(dt);
    rt.frames.emit({ dt, frame });
    rt.sim.sync(() => true);
    tickClock();
  };
  const objects = def.parts.flatMap((p) => host.objectsOf(p));
  const places = (): string => JSON.stringify(objects.map((o) => o.position.toArray()));
  const rest = places();

  // Exploded view.
  const button = panel.querySelector<HTMLButtonElement>("[data-action=exploded]");
  const how = panel.querySelector<HTMLButtonElement>("[data-action=how-it-works]");
  if (button === null || how === null) return ["the panel lacks the exploded view or how-it-works button"];
  button.click();
  if (!host.exploding) return ["the exploded view button does not start the exploded view"];
  let seconds = 0;
  let peak = 0;
  let peakPlaces = rest;
  while (host.exploding && seconds < 2 * EXPLODED_MAX_SECONDS) {
    tick();
    seconds += dt;
    if (host.explodedProgress > peak) {
      peak = host.explodedProgress;
      peakPlaces = places();
    }
    if (frame % 5 === 0) {
      const problem = sizeProblem(`exploded at ${seconds.toFixed(1)} s`, root, plinth.sizeLimit.exploded);
      if (problem !== null) {
        out.push(problem);
        break;
      }
    }
  }
  if (seconds > EXPLODED_MAX_SECONDS + 1e-6) out.push(`the exploded view takes ${seconds.toFixed(1)} s, the limit is ${EXPLODED_MAX_SECONDS} s`);
  if (peak < 0.999) out.push(`the parts reach only ${peak.toFixed(2)} of the way to fully exploded`);
  if (peakPlaces === rest) out.push("the exploded view moves no part");
  if (places() !== rest) out.push("the parts do not return to their assembled places after the exploded view");
  const assembled = sizeProblem("after the exploded view", root, plinth.sizeLimit.assembled);
  if (assembled !== null) out.push(assembled);

  // How it works: three steps, each lighting its own parts, in order.
  const controller = new ExhibitController(rt, [host], document.createElement("canvas"));
  const original = new Map<Mesh, Material | Material[]>(meshes(root).map((m) => [m, m.material]));
  const lit = (part: string): boolean =>
    host.objectsOf(part).some((o) => meshes(o).some((m) => m.material !== original.get(m)));
  const sequence: number[] = [];
  const currentStep = (): number => host.step;
  how.click();
  if (currentStep() !== 1) return [...out, "the how-it-works button does not start at step 1"];
  const caption = panel.querySelector("[data-step-caption]");
  let elapsed = 0;
  while (currentStep() !== 0 && elapsed < (HOW_IT_WORKS_STEPS + 1) * STEP_SECONDS) {
    const step = currentStep();
    if (sequence[sequence.length - 1] !== step) {
      sequence.push(step);
      controller.update(frame);
      const wanted = spec.steps[step - 1] ?? [];
      for (const part of def.parts) {
        if (wanted.includes(part) !== lit(part)) out.push(`step ${step} ${wanted.includes(part) ? "does not light" : "lights"} "${part}"`);
      }
      if (!(caption?.textContent ?? "").includes(rt.strings.get(def.id, `step.${step}`))) out.push(`the caption does not show the text of step ${step}`);
    }
    tick();
    elapsed += dt;
  }
  if (sequence.join() !== "1,2,3") out.push(`how it works went through steps ${sequence.join(", ")}, not 1, 2, 3`);
  controller.update(frame);
  for (const part of def.parts) if (lit(part)) out.push(`"${part}" is still lit after the last step`);
  return out;
}
