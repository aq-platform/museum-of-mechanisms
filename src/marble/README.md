# Marble machine framework

The runtime every stage M01–M30 plugs into (spec section 5; R01, R07, R22, R23, R27 foundations). A stage is one
directory, `src/marble/stages/Mxx-name/`, whose `index.ts` exports `stage: StageDefinition`. The framework finds it
(`src/systems/marble.ts` globs `stages/*/index.ts`), builds it, steps it, counts its passes and draws its plate.
The stage strings file `src/strings/Mxx.ts` (see `src/README.md`) must exist and hold `name` and `placard`.

Coordinates are metres, x east, z south, y up, as everywhere. The machine lives inside the reserved cylinder
`MACHINE` (radius 5 m, height 12 m, at the origin).

## Files

| File | What |
| --- | --- |
| `types.ts` | `StageDefinition`, `StageInstance`, `StageContext`, `Port` and friends. |
| `constants.ts` | Marble, surface, port-speed, lost/stuck numbers; `WORLD` physics tolerances. |
| `rail.ts` | The standard rail: `RAIL`, `RAIL_SEAT`, `addRail` (physics), `railMesh` (visual). |
| `marble-body.ts` | `createMarbleBody`: the one way a marble is made. |
| `machine.ts` | `MarbleMachine`: the Rapier world, the 12 marbles, counting, `window.__museum.marble`. |
| `tracker.ts` | Pure bookkeeping: current stage, passes, lost, stuck. |
| `plate.ts` | The brass number plate, placard and pass counter. |
| `validate.ts` | The stage contract, checked when the machine is built. |
| `layout.ts` | The plan of the whole machine: each stage's volumes, ports, hold zones, time budget, worst-case arrival and capacity, and where to view it from. Stages build inside it; they do not change it. |
| `harness.ts`, `rapier.ts` | Headless runs for tests; loading the deterministic Rapier. |

## A stage definition

```ts
// src/marble/stages/M05-loop/index.ts
export const stage: StageDefinition = {
  id: "M05",
  entry: { position: { x, y, z }, heading },   // marble centre on the rail; heading = atan2(dz, dx) of travel
  exit: { position: { x, y, z }, heading },
  volumes: [{ min: { x, y, z }, max: { x, y, z } }],       // everywhere a marble of this stage may be
  holdZones: [...],            // only M09, M11, M13, M26, M30
  initialMarbles: [...],       // only M13 (1 marble) and M30 (11 marbles); marble centres at world start
  plate: { position, yaw },    // where the framework hangs the plate; it faces (sin yaw, cos yaw)
  sound: { pass: { preset: "chime", pitch: 1.2 } },        // played at the exit port on every pass
  create(ctx) { /* build meshes once; return the instance */ },
};
```

`create(ctx: StageContext)` builds meshes and state **once** and returns a `StageInstance`:

| Method | When | What it does |
| --- | --- | --- |
| `build(world)` | at start and after every Reset all, on a **new** physics world | Create this stage's fixed colliders (`addRail`) and moving bodies, in their starting state. Never create marbles. |
| `reset()` | on Reset all, before `build` | Put moving parts' JS state (angles, timers, counts) back to the start. Optional. |
| `step(dt)` | every fixed step (dt = 1/120), before the world steps | Drive kinematic bodies; read `ctx.marbles()` to react to them. |
| `sync()` | once per rendered frame (every 8th when off-screen) | Copy body poses to meshes. Optional. |
| `metrics()` | read live | Numbers in SI units. Optional. |

`StageContext` gives `rapier`, `rt` (the whole `Runtime`: `audio`, `materials`, `strings`, `scene`...), `id`, `root`
(your `Group`; add every mesh to it), `rng` (`rt.rng.stream(id)`; never `Math.random`), `marbles()`, `passCount(id)`
and `laps()`. Marble bodies and the world are replaced on Reset all, so read them each step instead of keeping them.
Make meshes from `rt.materials` and set `castShadow` on them. Other sounds go through `rt.audio` (R07).

The framework registers each stage with the runtime registry: it appears in `window.__museum.marble.stages`
with its `passCount`, is paused or not operating like any exhibit, and a `step` or `sync` that throws makes that stage not
operating without stopping the others or the physics.

## Marbles and surfaces

* 12 marbles: 25 mm steel (`MARBLE`), `SURFACE` friction 0.4 and restitution 0.35, continuous collision detection on, never
  asleep. The framework creates them at world start (1 in M13, 11 in M30, ids in stage order) and never moves them
  afterwards: no teleport, no scripted path. They are `ctx.marbles()[i].body`.
* **Reset all** (R22) frees the Rapier world, calls every `reset()`, calls every `build(world)` on a new world and
  creates the marbles again where the stages say. That is the initial state, not a teleport; the same seed then gives the same run.
* Use `SURFACE` for every collider a marble touches (`addRail` does).
* Stepping: the world steps once per fixed step in `sim.afterStep`, after all stages' `step`. The time scale (R21) changes
  how many steps a frame runs, never dt. Everything steps off-screen too (R23); only `sync` is throttled.

## The standard rail (`rail.ts`)

Two round rods (`RAIL.gauge` 18 mm apart, radius 4 mm) that the marble rides between; its centre sits `RAIL_SEAT`
(about 13.8 mm) above the plane of the rod axes. `addRail(rapier, world, path, { bank })` takes the **centre line of the marble's
centre** as a polyline and builds the rods below it; `bank` (radians, per path or per point) rolls it about its direction of
travel for banked turns. `railMesh(path, material, { bank })` draws the same rods as one instanced mesh.

Physics notes found while building the helper, which matter for every stage:

* `WORLD` sets `lengthUnit` to the marble diameter and turns predictive contacts off. At Rapier's defaults a marble loses
  several percent of its speed at every joint between rail segments and hops 3 mm; with `WORLD` the loss is a fraction of that.
* Joints still cost a little speed. Use the longest segments the curve allows rather than
  sampling a curve every centimetre, and let gravity do the work: a flat rail does not carry a marble.
* A marble on a curved two-rod rail slips slightly (the rods are different lengths), which also costs speed. Give curves a slope.

## Ports (the port standard)

A port is where a marble passes from one stage to the next: **horizontal, on the standard rail, at 0.3–0.8 m/s**
(`PORT_SPEED`). Every stage accepts anything in that range and emits within it. The exit of stage *n* and the entry of
stage *n+1* (M30 feeds M01) must be the same port, to within 2 cm and 0.05 rad; the machine throws when it is built if they are not. Both
ports must lie inside the stage's own `volumes`.

## Counting

* **Pass.** A marble crosses the exit port plane forward within 4 cm sideways and 5 cm up or down of the port point. A marble that
  rolls back across it takes the pass away again, so `passCount` is net. M30's count is the number of laps (`ctx.laps()`).
  `MarbleMachine.passes()` lists every forward crossing with its speed; `stats().portViolations` lists those outside 0.3–0.8 m/s.
* **Current stage.** From the stage `volumes`: a marble keeps its stage while inside that stage's volumes, otherwise it takes the
  first stage in catalog order whose volumes hold it, otherwise `null`. Volumes may overlap at ports.
* **Lost.** Outside every volume for 1 s (`LOST_AFTER`). Once lost, a marble stays counted until Reset all, so
  `lostCount` is a record, not a snapshot. Make the volumes cover every place a marble can legitimately be, including
  its flight across a gap (M18's 30 cm jump).
* **Stuck.** Not having moved 1 cm for 15 s (`STUCK_AFTER`) outside a hold zone. The clock does not run inside a hold zone and starts afresh when the
  marble leaves it. `stats().stuckEvents` lists each time. Only M09, M11, M13, M26 and M30 may declare hold zones, and an initial marble must start inside one.
* **Plate (R01).** The framework hangs a brass plate (the id), a placard (id, `name`, `placard` from the strings file; 40–80 words,
  checked by `core/strings.test.ts`) and a pass counter at `plate`. All three redraw on a language change.

## Testing a stage

Tests are co-located (`src/marble/stages/Mxx-name/*.test.ts`) and run under happy-dom (`// @vitest-environment happy-dom`).

```ts
const h = await createHeadlessMachine({ stages: fillerCircuit([stage]), strings: { ...strings, ...fillerStrings(otherIds) } });
h.rt.sim.run(300);                   // 5 simulated minutes, fast-forwarded: about 15 s of wall time for the whole circuit
h.machine.stats();                   // passCounts, laps, lost, stuckEvents, portViolations
```

`createHeadlessMachine` (`harness.ts`) builds a runtime with no renderer and a machine with the plates off (they need a canvas).
`tests/fixtures/filler.ts` has the test-only **filler**: a standard rail from an entry port to an exit port with a cruise
controller that holds marbles at a steady speed and on the rail line, standing in for a stage that is not built yet. `fillerCircuit(real)` returns all 30
stages: yours, and a filler for every other id. A filler has its stage's ports, volumes and hold zones from `layout.ts`
(`layoutPorts`), so it fits next to any real stage built on the plan; next to a real stage it takes that stage's port. The filler M30 holds 11 marbles behind pins and releases them about 5 s apart; M13 holds one.
`tests/circuit.test.ts` runs every built stage plus fillers for 5 simulated minutes on every PR and fails on a lost or stuck
marble, a stage that is not operating, a stage that nobody passed, or a pass outside 0.3–0.8 m/s: a port mismatch shows on the PR that causes it.

Keep each test under 30 s of wall time (`testTimeout`); fast-forward with `sim.run`, never real time.
