# Exhibit framework

How an exhibit E01-E40 plugs into the museum. Covers R01-R07, R16, R17, R25 and the plinth size limits (spec section 4).
An exhibit is **one directory** that the framework finds by `import.meta.glob`; adding it edits no shared file.

```
src/exhibits/E07-tourbillon/
  index.ts      exports `exhibit` (from defineExhibit)
  model.ts      exports createModel(rng): the mathematics. Imports neither Three.js nor the DOM.
  view.ts       exports createView(ctx, model): the meshes and the sounds
  model.test.ts the unit test of the criterion's mathematics (R26)
src/strings/E07.ts   all text of the exhibit, { en, es } (R14)
```

The directory name is `Exx-` plus lower-case words; `Exx` must equal the `id` in `index.ts`.

## Example

```ts
// index.ts
import { defineExhibit } from "../define";
import { createModel } from "./model";
import type { PendulumModel } from "./model";
import { createView } from "./view";

export const exhibit = defineExhibit<PendulumModel>({
  id: "E01",
  parts: ["pendulum", "bob", "anchor", "escapeWheel", "case"],            // at least five (R05)
  readouts: [{ key: "period", unit: "time" }, { key: "teethAdvanced", unit: "count" }],   // at least one (R04)
  createModel,
  controls: (m) => [                                                      // at least one (R03)
    { id: "length", kind: "slider", min: 0.1, max: 1.5, step: 0.01, unit: "length", get: () => m.length, set: (v) => m.setLength(v) },
  ],
  createView,
});

// model.ts
export function createModel(rng: RngStream): PendulumModel {
  return {
    step(dt) { /* advance by dt simulated seconds */ },
    reset() { /* back to the starting state, parameters included */ },
    get metrics() { return { period: 2.006, teethAdvanced: 1 }; },        // flat camelCase, SI (R25)
    get criterion() { return { met: true, detail: "period 2.006 s vs 2.006 s" }; },
    // ...
  };
}
```

## Model (`ExhibitModel`)

* `step(dt)`: `dt` is **always 1/120 s**. The speed slider and the global time scale change how many steps run, never `dt`
  (below). Budget: an average of at most **20 µs** per step; the conformance test measures it.
* `reset()`: returns to the starting state, **including every control's value**. The framework rewinds the exhibit's random
  stream first, so a model that draws its start from `rng` starts identically every time.
* `metrics`: a flat record with camelCase keys, in SI units. Values are finite numbers, strings, booleans or number arrays.
  The units toggle never converts metrics; only the panel converts for display (`units.format`). The record appears as
  `window.__museum.exhibits[i].metrics`, so it must hold the quantities named in the exhibit's criterion (R25).
* `criterion`: `{ met, detail }`, read live. `detail` is a diagnostic for tests; it is never shown to visitors (R14).
* Randomness: draw from `rng` (the stream named by the exhibit id), never from `Math.random`. The same `?seed=` gives the same run.

## Controls

Declared by `controls(model)`; the framework adds Play/Pause, speed (0.1-4×), Reset and the cutaway toggle (R02, R06).
Each control has an `id`; its label is the string `control.<id>` in the exhibit's strings file.

| `kind` | Fields | Extra strings |
| --- | --- | --- |
| `button` | `run()` | |
| `toggle` | `get()`, `set(bool)` | |
| `slider` | `min`, `max`, `step`, `unit`, `get()`, `set(n)` | |
| `number` | as `slider`, shown as a number box | |
| `select` | `options` (at least two ids), `get()`, `set(id)` | `option.<controlId>.<optionId>` |
| `text` | `maxLength`, `get()`, `set(s)` | |
| `grid` | `rows`, `cols`, `get(r, c)`, `set(r, c, on)` (E36) | |
| `pad` | `presets: { id, path }[]`, `draw(path)` (E22). Paths are in the unit square, y down. Presets are how keyboard users draw (R11) | `preset.<controlId>.<presetId>` |

`unit` is a `UnitKind` (`length`, `speed`, `angularSpeed`, `torque`, `force`, `pressure`, `flow`, `mass`, `angle`, `time`,
`frequency`; shown metric or imperial, values stay SI), or `ratio` (shown `2.5×`), `count` or `none`.
Every control is a native element (button, input, select, a focusable canvas), so it is reachable by keyboard and shows the
panel's focus ring (R11).

## Readouts (R04)

`readouts: { key, unit }[]` lists numeric metrics shown live in the panel with their units. Label: `readout.<key>`.

## Strings (R14, R01, R28)

`src/strings/Exx.ts` exports `en` and `es` with the same keys:

`name`, `placard` (40-80 words), `origin`, `era`, `summary` (one line, for the About panel), `control.<id>`,
`option.<control>.<option>`, `preset.<control>.<preset>`, `readout.<key>`, `part.<partId>`, plus any text the view draws.
The placard on the plinth shows `Exx name`, the placard text, origin and era; the conformance test checks that it fits the plate.

## View (`ExhibitView`)

```ts
createView(ctx: ViewContext, model): { root: Object3D; sync(): void; setCutaway(on: boolean): void }
```

* `root`: origin at the **centre of the plinth top**, x across the hall, y up, z along the hall. It must stay inside the plinth's
  assembled size limit (`plinthOf(id).sizeLimit.assembled`) at all times, including while running and in cutaway.
  Showpiece exploded views are a separate piece of work.
* `sync()`: copies model state to meshes and triggers sounds. Called each frame while the exhibit is in view and every 8th frame
  out of view; the model steps every fixed step either way, so state is continuous (R23).
* `setCutaway(on)`: reveals hidden parts (hide or ghost the casing, show internals). `setCutaway(false)` restores the view exactly (R06).
* **Materials (R17):** use `ctx.materials.get("brass" | "steel" | "wood" | "glass")`, or a textured material (`map` set), for every mesh.
* **Shadows (R16):** the framework sets `castShadow` and `receiveShadow` on every mesh present when the view is built (glass does not
  cast). Meshes added later must set them. **Never create a light**: spotlights are the runtime's fixed pool, reassigned to the
  nearest plinths; a light in the view throws.
* **Parts (R05):** call `ctx.part(partId, object)` for each declared part; the object may be a mesh or a group. Hovering shows
  `part.<partId>`. Every declared part must be named, and no other id may be.
* **Sound (R07):** `ctx.audio.impulse(object, { preset, pitch, gain })` and `ctx.audio.loop(object, { preset, rate, gain })` play at
  the object's world position and fall quiet with distance. Tie sounds to model events (a tooth passing), not to timers: nothing
  may sound while the exhibit is paused. `ctx.state.playing` and `ctx.state.speed` are live.
* `ctx.strings.get(key)` reads the exhibit's own strings; listen to `ctx.strings.changes` to redraw in-scene text on a language change.

## What the framework provides (`ExhibitHost`)

* The plinth, a lamp housing above it for the spotlight, and the placard on the plinth face toward the camera arc. Placards are
  unlit and not tone mapped, so they read the same in day and night lighting (R08).
* Registration with the simulation (`registry`): stepping, reset, `sync`, metrics, the bounds used for off-screen throttling.
* **Speed and time scale.** Per fixed step the host runs `floor` of an accumulated `speed` model steps: 4× runs four, 0.1× runs one
  in ten, with the remainder carried (`Substepper`). With the global time scale (0.25-4×, more or fewer fixed steps) the model
  advances `speed × scale` simulated seconds per real second, and `dt` is always 1/120.
* Pause is `registry.setPaused(id)`, so a paused exhibit reports `paused`, not running, in `window.__museum`.
* **Reset all** (R22): model, speed 1×, playing, cutaway off. The exhibit's own Reset button resets the model only.
* The DOM panel (`ExhibitPanel`): in Free roam it appears beside the plinth when the visitor is within 4.5 m; in Inspect it is
  docked at the right; never during the tour.
* Hover (R05): in Free roam a ray from the centre of the screen (6 m reach), in Inspect the mouse; the part under it is highlighted
  and its name shown. Hidden meshes are not hit.

`src/systems/exhibits.ts` builds a host for each discovered exhibit; an exhibit whose build throws is logged and left unbuilt
(`running: false`) instead of stopping the museum.

## Conformance test

`tests/exhibits/conformance.test.ts` runs `checkExhibit` (in `tests/exhibits/check.ts`) over **every** discovered exhibit. Exhibit
tickets never edit it. It checks, for each exhibit:

* R05: at least five declared, unique parts, each named in the view with a mesh and named in both languages.
* R01: strings `name`, `placard` (40-80 words, each language), `origin`, `era`, `summary`; the placard text fits its plate.
* R25: metrics are flat camelCase, finite; readouts name numeric metrics (R04).
* Model purity: `model.ts` does not import Three.js or the view, uses no DOM and no `Math.random`.
* Determinism (same seed, same state), `reset()` returns the start state and undoes every control.
* R03: at least one control changes the model's behaviour; every control kind is well formed; pads have presets.
* The step budget: at most 20 µs on average.
* Size: the view's bounds stay inside the assembled limit at rest, running, and in cutaway.
* R06: the cutaway changes what is visible and is undone exactly.
* R07: sound while moving, none while paused.
* R16, R17: shadows set, no lights, only shared or textured materials.
* R02, R11: the panel has Play/Pause, a 0.1-4× slider, Reset, cutaway; every control is a native, labelled, keyboard-reachable element.
* R14: the placard follows the language.

`tests/exhibits/fixtures/wheel/` is a test-only exhibit that passes; the tests also build broken variants and assert that
each rule fails. No placeholder exhibit ships.
