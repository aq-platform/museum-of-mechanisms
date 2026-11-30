# Runtime core

The contracts every exhibit, stage and system codes against. Covers spec sections 1, 2 and 7
(R02 hooks, R07, R11, R13, R14, R15, R16, R18, R21, R22, R23 foundations).

Coordinates: metres, x east, z south, y up. All physical quantities in code, metrics and
`window.__museum` are SI; only display converts (`units`).

## Layout of the source

| Path | What |
| --- | --- |
| `main.ts` | Calls `boot` with the `systems/*.ts` and `strings/*.ts` globs. Never edited by later tickets. |
| `catalog.ts` | The 40 exhibits and 30 stages: id, English name, hall, showpiece flag; `parseTourStop`. |
| `layout.ts` | Plan of the building: halls, plinths, size limits, rotunda, mezzanine, stairs, camera numbers. |
| `core/` | Simulation, registry, rng, params, mode, units, strings, shortcuts, UI layers, materials, generated textures, lights, text textures, hook, boot. |
| `audio/` | `AudioEngine`, the WebAudio backend and the recording null backend. |
| `building/` | The museum building and the visitor: collision world, waypoint graph, walking body, generated textures, shell and fixtures, day and night. Pure parts run in Node. |
| `marble/` | The marble machine framework: stage contract, Rapier world, counting, plates. See `marble/README.md`. |
| `exhibits/` | The exhibit framework and one directory per exhibit: see `exhibits/README.md`. |
<<<<<<< HEAD
| `systems/` | One module per system: `building.ts` (scene, lights, day/night button), `player.ts` (Free roam input), `marble.ts` builds the machine from `marble/stages/*/index.ts`, `exhibits.ts` builds the exhibits from `exhibits/*/index.ts`. Later tickets add the rest. |
| `ui/` | The menu, passport, About panel and help overlay (DOM, no renderer): see "The menu" below. |
=======
| `systems/` | One module per system: `building.ts` (scene, lights, day/night button), `player.ts` (Free roam input), `marble.ts` builds the machine from `marble/stages/*/index.ts`, `exhibits.ts` builds the exhibits from `exhibits/*/index.ts`, `display.ts` adds the quality selector, fps counter and screenshot, `interface.ts` (Inspect, minimap, directory board). Later tickets add the rest. |
| `interface/` | Inspect camera and controls, the minimap, the directory board and the walk-to helper: see "Inspect, minimap and directory" below. |
>>>>>>> refs/remotes/central/main
| `strings/` | `ui.ts` and one file per item. |
| `lib/parts/` | Shared parts: involute gears, rods and pins, springs, chains, the live plot. |

## Boot and systems (`core/boot.ts`)

`main.ts` calls `boot({ systems, strings })`. Boot builds the `Runtime`, the renderer (`View`), installs
`window.__museum` (with `ready: false`), then initialises each module of `src/systems/*.ts`
**sequentially** and sets `ready = true`, then starts the frame loop.

A system module exports:

```ts
export const system: System = {
  name: "player",     // diagnostics, and the tie-break for order
  order: 0,           // optional; lower starts first, then by name
  init(ctx: AppContext) { /* ...may be async... */ },
};
```

`AppContext` is the `Runtime` plus `view` (`view.renderer`, `view.viewport`, `view.capture()`). A module with no `system` export throws.
Boot registers every system's `init` with `ctx.loading.begin(name)` before running the first, so the loading screen (R18) reads
`ctx.loading.progress` (0–1), `ctx.loading.current` (the earliest unfinished item) and `ctx.loading.changes`.
After the last `init`, `view.start()` draws the first frame, the loading screen is removed, and only then does `ready` become true.

## Runtime (`core/runtime.ts`)

`createRuntime({ search, stringModules, uiRoot, audioBackend? })` needs no WebGL (tests build one in Node).

| Field | Purpose |
| --- | --- |
| `params` | Parsed URL parameters. |
<<<<<<< HEAD
| `quality` | `QUALITY_SETTINGS[params.quality]`: `shadows`, `shadowMapSize`, `maxPixelRatio`, `antialias`. Low has no shadows (R15). |
| `rng`, `registry`, `sim`, `mode`, `strings`, `units`, `shortcuts`, `ui`, `audio`, `materials`, `lights`, `daynight`, `tour`, `marble`, `loading`, `visitor` | Described below. |
=======
| `quality` | `QualityControl`: `level`, `settings` (`shadows`, `shadowMapSize`, `maxPixelRatio`, `antialias`), `set(level)`, `changes`. Starts at `?quality=`; low has no shadows (R15). See Quality below. |
| `rng`, `registry`, `sim`, `mode`, `strings`, `units`, `shortcuts`, `ui`, `audio`, `materials`, `lights`, `tour`, `marble`, `loading`, `visitor` | Described below. |
>>>>>>> refs/remotes/central/main
| `scene`, `camera` | The shared `THREE.Scene` and the 60° vertical FOV `PerspectiveCamera`, placed at `VISITOR_START`. |
| `frames` | `Emitter<{dt, frame}>`, emitted once per rendered frame after the simulation steps and before drawing. Camera control and per-frame UI hook in here. |
| `resetAll()` | R22. Same as `sim.resetAll()`. |

## Simulation (`core/sim.ts`, `core/registry.ts`)

* **Fixed step.** `FIXED_DT = 1/120`. `sim.advance(realSeconds)` is called once per rendered frame; it
  adds `realSeconds × timeScale` to an accumulator and runs `floor(accumulator / FIXED_DT)` steps. A frame is
  clamped to 0.25 s and one call to 1200 steps (excess time is dropped), so a stalled tab never fast-forwards.
* **Time scale (R21).** `sim.setTimeScale(x)` clamps to 0.25–4 (NaN ignored). It changes how many steps run, never
  `dt`. `window.__museum.setTimeScale` calls it.
* **Headless.** `sim.stepN(n)` and `sim.run(seconds)` run exact fixed steps, ignoring the time scale. Tests fast-forward
  with these. `sim.stepCount` and `sim.time` (simulated seconds) count since the last reset.
* **After each step.** `sim.afterStep` (`Emitter<number>`, the fixed dt) fires after every mechanism has stepped. The marble
  machine steps its physics world there, once per fixed step.
* **Mechanisms.** Exhibits and stages register a `Mechanism`:

  ```ts
  rt.registry.register({
    id: "E07",                    // E01–E40 or M01–M30; unknown or duplicate ids throw
    step(dt) {},                  // every fixed step (dt is always 1/120); never throttled
    reset() {},                   // optional: back to the starting state
    sync() {},                    // optional: copy state to meshes
    metrics() { return {}; },     // optional: numbers named in the criterion, SI units
    passCount() { return 0; },    // optional: stages
    bounds: new Sphere(...),      // optional: for off-screen throttling
  });
  ```

  Stepping always runs in **catalog order** (E01…E40, M01…M30), regardless of registration order.
* **Operating.** `registry.isOperating(id)` is true when the id is registered, not paused
  (`registry.setPaused`) and neither its `step` nor its `sync` has thrown. A throw is logged once with
  `console.error`, the mechanism is no longer stepped, and `registry.error(id)` holds the error.
  `registry.status(id)` gives `running`, `paused` or `notOperating` for the directory board (R10).
* **Off-screen throttling (R23).** Every mechanism steps on every fixed step, in view or not. Only `sync` is
  throttled: a mechanism with `bounds` outside the camera frustum syncs every 8th frame
  (`OFFSCREEN_SYNC_INTERVAL`); others sync every frame. State is therefore continuous.
* **Reset (R22).** `sim.resetAll()` resets the random streams, then every mechanism (clearing paused and
  error state), the clock and the accumulator, then emits `sim.resets`. The camera listens and returns to
  `VISITOR_START`. Systems with their own state (marble machine, tour) listen to `sim.resets`.

## Randomness (`core/rng.ts`)

One seed (`?seed=`, default 1). `rt.rng.stream(name)` returns the same `RngStream` for a name every time; its
sequence depends only on the seed and the name, so adding a stream never shifts another. Use the exhibit id,
`"marble"`, `"tour"` and so on. Methods: `next()` ∈ [0,1), `range(a,b)`, `int(n)`, `chance(p)`, `pick(arr)`,
`normal(mean, sd)`, `shuffle(arr)`, `reset()`. Never use `Math.random` in simulation or tour code.

## URL parameters (`core/params.ts`) and modes (`core/mode.ts`)

`parseParams(search)`: `exhibit` (E01–E40), `stage` (M01–M30), `tour` (`1`), `record` (`1`), `seed` (integer, wrapped to
unsigned 32-bit), `quality` (`low`/`medium`/`high`, default medium). Invalid values fall back to the default.

`rt.mode` (`ModeStore`) holds `state: { name: "free" | "tour" | "inspect", target }` and `changes`. Methods:
`free()`, `tour()`, `inspect(id)`. The start mode is the tour for `tour=1`, else Inspect for `exhibit`, else Inspect
for `stage`, else Free roam.

`?record=1`: `rt.ui.layer(name)` creates every layer except `captions` hidden, and `setVisible(true)` cannot show it.

## `window.__museum` (`core/hook.ts`)

```ts
ready: boolean                    // true when loading completes
exhibits: { id, name, running, metrics }[]   // always 40; unbuilt: running false, metrics {}
marble: { stages: { id, name, passCount }[]  // always 30
          marbles: { id, position: {x,y,z}, stage: string | null }[]
          lostCount: number }
tour: { status: "idle"|"running"|"paused"|"finished", currentStop: number | null, log: TourLogEntry[] }
goTo(id): boolean                 // E/M id → Inspect; T00–T73 → start the tour at that stop; false if unknown
setTimeScale(x), resetAll()
```

All values are read live. `running` is "operating" as defined above. `name` is the current-language name if the
item's strings file has a `name` key, else the catalog name. Systems feed the hook:

* Tour system: `rt.tour.attach({ startAt(stop) })` once; it updates `rt.tour.status`, `currentStop`, `log`
  (`{ stop, id, subject, start, end, operating }`, times in simulated seconds). `goTo("T05")` returns false until a tour is attached.
* Marble machine: `MarbleMachine` (built by `systems/marble.ts`) calls `rt.marble.attach({ marbles(), lostCount() })` once; see `marble/README.md`.

## Strings (`core/strings.ts`, `src/strings/`) (R14)

All text lives in `src/strings/`: `ui.ts`, plus one file per item named for its id (`E07.ts`, `M12.ts`). Each file
exports `en` and `es` records of the same keys:

```ts
export const en = { name: "...", placard: "...", origin: "...", era: "..." };
export const es = { name: "...", placard: "...", origin: "...", era: "..." };
```

Items must have `name` and `placard` (40–80 words in each language); exhibits also `origin` and `era`; other keys are free
but must exist in both languages. `core/strings.test.ts` enforces this for every file present. Use
`rt.strings.get(id, key)`, `rt.strings.ui(key)`, `rt.strings.itemName(id)`, `rt.strings.setLang("en"|"es")`,
`rt.strings.changes` (re-render on change). A missing key throws. Setting the language also sets `rt.units.locale`.

## Units (`core/units.ts`) (R13)

`rt.units.format(valueSI, kind)` → e.g. `"50 cm"`, `"1.64 ft"`. Kinds: `length` (m), `speed` (m/s), `angularSpeed` (rad/s, shown
in rpm), `torque` (N·m), `force` (N), `pressure` (Pa), `flow` (m³/s), `mass` (kg), `angle` (rad, shown in °), `time` (s),
`frequency` (Hz). Also `convert(valueSI, kind)` → `{ value, unit }`, `toggle()`, `set(system)`, `system`, `changes`.
Three significant digits; the unit steps (mm/cm/m, g/kg, Pa/kPa/MPa, s/min/h) by magnitude. Metrics are always SI.

## Keyboard shortcuts (`core/shortcuts.ts`) (R11)

Reserved keys (`RESERVED_SHORTCUTS`): `w a s d` (walk), `p` (screenshot), `f` (fps), `?` (help), `Escape`, and the tour keys
`Space` (pause/resume), `ArrowLeft`/`ArrowRight` (previous/next stop), `1` `2` `4` (tour speed). The system that
implements a reserved key attaches its handler once: `rt.shortcuts.bind("p", { down(e) {}, up(e) {} })`.

Other keys: `rt.shortcuts.register({ key, descriptionKey, owner: "system", down, up })`; reserved or taken keys throw, and
`owner: "exhibit"` always throws, because exhibits may not register global keys. `descriptionKey` is a key in `ui.ts`.
`rt.shortcuts.list()` returns every key (`key`, `descriptionKey`, `reserved`) for the help overlay. Keys are
normalised (letters lower case, `" "` → `"Space"`). Combinations with Ctrl/Meta/Alt are ignored, and so is typing in an
input, textarea or select (except `Escape`).

## UI layers (`core/ui-layers.ts`)

`rt.ui.layer(name)` → `{ name, element, visible, setVisible(b) }`; the same layer for the same name, stacked in creation order
above the canvas. A layer ignores the pointer; give interactive children `pointer-events: auto`. Use the layer name
`captions` for tour captions.

## Layout (`layout.ts`)

* `CAMERA`: `fovDeg` 60, `arcMinDeg` 40, `radiusMin` 2.5, `radiusMax` 4, `clearance` 0.3, `eyeHeight` 1.7.
* `MACHINE`: reserved cylinder at the origin, radius 5, height 12. `ROTUNDA.radius` 18 ≥ machine radius + 12.
* `MEZZANINE`: railing radius 14, outer radius 18, height 5. `STAIRCASES`: two, `{ from, to, width, rise }`, in the wall sectors
  between hall doorways. `DOOR`: 6 wide, 4.2 high.
* `LOBBY` and `HALLS` (five, in exhibit order E01–E08, E09–E16, …): rectangles opening off the rotunda at 60° intervals,
  with `angle`, `uMin`/`uMax` (distance along the hall axis from the origin), `halfWidth`, `floorPattern` (distinct per
  space), `theme` and `titleKey`. `hallToWorld`, `worldToHall` and `insideHall` convert between hall and world coordinates.
* `PLINTHS` (one per exhibit, in order; `plinthOf(id)`): world `x`, `z`; plinth `width` (across the hall), `depth`, `height`;
  `sizeLimit.assembled` and `sizeLimit.exploded` as `{ width, height, depth }` above the plinth top (non-showpieces have
  `exploded` equal to `assembled`); and `view`: the widest clear camera arc, `{ yaw, spanDeg, radiusMin, radiusMax }`, where
  `yaw` is the world direction from the plinth to the camera. Exhibits must fit their size limit. E19 and E32 have 7 m and 6.5 m
  for track and travel, E24 has 3 m for the 2.5× expansion, and showpieces have larger exploded boxes.
* `VISITOR_START`: lobby, eye height, facing the rotunda. `footprint(plinth)` and `distanceToRect` are the geometry helpers
  behind the clear-arc check.

## Materials and textures (`core/materials.ts`, `core/textures.ts`) (R17)

Every material carries a texture set (colour, roughness and bump maps) generated at runtime from pure functions of (u, v), in
`core/textures.ts`: tileable value noise (`hash2`, `periodicNoise`, `fbm`), written straight into `DataTexture`s, so generation needs no
canvas, runs in Node and is identical every time (`TEXTURE_SIZE` 256). Textures are built on first use.

* `rt.materials.get("brass" | "steel" | "wood" | "glass")`: one shared PBR material per kind, for exhibits and stages.
* `rt.materials.surface(name)`: the shared material of a hall surface. `SURFACE_NAMES` are the seven floor patterns of `layout.ts`
  (`stone-slabs` lobby, `compass-star` rotunda, `herringbone-parquet`, `diamond-plate`, `blueprint-grid`, `brick-basketweave`,
  `ivory-checker`) and the walls and trim `wall-stone`, `wall-dark-wood`, `wall-green-steel`, `wall-plaster`, `wall-brick`,
  `wall-walnut`, `cast-iron`, `ivory`.
* `surfacesOf(spaceId)` gives `{ floor, wall }` for `"rotunda"`, `"lobby"` or a hall id (section 3's materials per space).
* `rt.materials.mesh(geometry, kindOrSurface)` makes a `Mesh` with the shared material. Use it or `get`/`surface`; never construct a
  mesh with a default material. Textures are shared, so repeat a pattern by scaling the geometry's UVs, not `texture.repeat`.
* `materials.test.ts` asserts every kind and surface has all three maps, every layout floor pattern has a surface, and every mesh
  made through the API has a textured, named material.

## Audio (`audio/engine.ts`) (R07)

```ts
rt.audio.impulse(position, { preset: "tick" | "clank" | "bell" | "chime", pitch = 1, gain = 1 });
const loop = rt.audio.loop(source /* { position } e.g. an Object3D */, { preset: "whir" | "roll", rate = 1, gain = 1 });
loop.update({ rate, gain }); loop.stop();
rt.audio.setMuted(true);          // global mute
```

* Volume falls with distance from the listener (set each frame from the camera): gain × 1/(1+(d/3 m)²); sounds below 1% are not played.
* At most `VOICE_LIMIT` (24) voices at once: further impulses are dropped, and a loop started past the limit is inert.
* The `AudioContext` is created or resumed only on the first pointer, key or touch gesture (`unlockOnGesture`); before that
  every call is a silent no-op, with no warnings.
* In Node and tests use `NullBackend`: it makes no sound and records `events` (`impulse`, `loopStart`, `loopUpdate`, `loopStop`,
  `master`, `unlock`). `createRuntime` uses it unless given `audioBackend`; the browser build passes `WebAudioBackend`.
* Sounds are synthesized, no files. Impulse presets are `tick`, `clank`, `bell`, `chime`; loop presets are `whir`, `roll`.

## Text textures (`core/text-texture.ts`)

`createTextTexture(text, { width, height, fontSize, color, background, align, bold, padding, family })` draws wrapped text to a
canvas and returns `{ texture, canvas, aspect, setText(text), dispose() }` for placards, signs, number plates and captions.
`FONT_STACK` and `MONO_STACK` are system fonts; no font is downloaded. `wrapLines` is the pure wrap function.

## Lights (`core/lights.ts`) (R16)

The scene owns `LIGHT_BUDGET.spots` (8) spotlights from the start, of which the first `LIGHT_BUDGET.shadowSpots` (3) cast shadows
(none at low quality). Each frame `rt.lights.update(camera.position)` moves them to the nearest plinths (`rt.lights.assigned`
lists the ids). The count of lights and of shadow casters never changes while running, so shaders never recompile. **Exhibits
never create lights.** Exhibit meshes should set `castShadow = true`, and plinths and floors `receiveShadow = true`.

## The building and Free roam (`building/`, `systems/building.ts`, `systems/player.ts`)

Covers spec section 3 (building, Free roam, day and night) and R17, R20, R22 for the building.

**Scene.** `systems/building.ts` (order -20) builds into `rt.scene`: a floor for the rotunda (`compass-star`), the lobby
(`stone-slabs`) and each hall (`herringbone-parquet`, `diamond-plate`, `blueprint-grid`, `brick-basketweave`,
`ivory-checker`), all drawn at run time (`building/patterns.ts`); walls with a wall style per space; the rotunda with six
doorways, a 5 m mezzanine slab with two stairwells, railings, two staircases and a glass dome with steel ribs; a roof with
skylights over each hall; a title sign hanging in each doorway (re-drawn when the language changes); wall lamps; and tall
lobby doors. Plinths use the shared `wood` and `brass` materials, stairs and ribs `steel`, glass `glass`.

**Mounting an exhibit.** Every plinth has a group named `mount:E07` (one per exhibit) at the centre of the plinth top. Its
frame is the plinth's: local +x runs along the hall (the plinth's depth), +z across it (its width), +y is up. Add the
exhibit's meshes to it (`rt.scene.getObjectByName("mount:E07")`), within the exhibit's `sizeLimit`. The plinth itself is
`plinth:E07`. Meshes under `mount:*` block a click-to-move ray (see below) but do not collide: collision uses the plinth and
the assembled size limit.

**Lights.** `Lighting` (`building/daynight.ts`) adds a hemisphere light, a sun and 3 lamp point lights once, none shadow
casting. With the 8 spotlights of `rt.lights` that is 13 lights, always; day and night change intensity and colour only.
The lamp lights follow the lamps nearest the camera. `scene.background` and `scene.environmentIntensity` follow the time of
day. A button in the `daynight` UI layer (bottom left) toggles it; it is a real `<button>`, so it takes keyboard focus.

**The visitor** (`rt.visitor`, `building/visitor.ts`, no renderer needed):

```ts
rt.visitor.pose            // { x, y (feet), z, yaw, pitch }; the camera eye is y + 1.7
rt.visitor.update(dt, { forward, strafe })   // real seconds; WASD input, each axis -1..1
rt.visitor.walkTo({ x, z, y? }, { face? })   // false if no route or still falling; y 5 for the mezzanine, default the floor
rt.visitor.walkToExhibit("E07")              // stands in front of the plinth and turns to face it
rt.visitor.walking, .destination, .cancelWalk(), .walkEnded (Emitter<{ arrived }>)
rt.visitor.enterAt({ x, z, eyeY, yaw, pitch? })   // any pose; the visitor falls to the floor below
rt.visitor.look(dYaw, dPitch), .reset()
```

* The body is 0.28 m in radius and 1.8 m tall; it steps up 0.45 m and walks 3 m/s. A frame is clamped to 0.1 s and split into
  steps of at most 1/60 s, so nothing is skipped. Free roam runs on real time, not on the simulation time scale.
* `enterAt` is how the tour or Inspect hands over: a pose in mid-air falls (9.81 m/s²) onto the highest floor below it, a pose
  outside the building moves to the nearest point inside, and a pose in a plinth or wall is pushed out. The player system calls
  it with the camera's pose whenever the mode becomes `free`.
* `reset()` (called by `resetAll`) returns the visitor to `VISITOR_START`.

**Collision world** (`building/world.ts`): 2.5D. Obstacles are capsules (walls, railings, the machine volume) and boxes
(plinths) with a height range; floors are the ground, the mezzanine and the two stair ramps. A visitor cannot leave the
building, pass a wall, plinth (its assembled size-limit footprint), railing or the reserved machine cylinder, fall off the
mezzanine, or fall into a stairwell. The rotunda doorway lintels block only the mezzanine, so the halls stay open to the floor.
`getWorld()` gives the shared instance: `support(x, z, feetY)`, `resolve`, `blocked`, `clampInside`, `segmentWalkable`.

**Waypoint graph** (`building/graph.ts`): `getGraph()` links floor-ring, mezzanine-ring, doorway, hall-aisle, stair and
per-plinth nodes (`E07` is the standing spot 3.25 m from the plinth in the middle of its clear camera arc, `visitPoint`)
whenever the straight leg between them can be walked. `findPath(from, to)` returns the points to walk through, or null. The
minimap and the tour use `rt.visitor.walkTo` for walking and `getGraph()` for node positions; it reaches every plinth and
the whole mezzanine (tested).

**Free roam input** (`systems/player.ts`): `W A S D` walk (bound with `shortcuts.bind`), dragging the pointer turns the view,
and a short press without a drag walks to the floor point under the pointer. The nearest mesh under the pointer must be a
floor (`userData.walkable`); a click on a wall, an exhibit or glass does nothing. Any WASD key press ends a walk.

<<<<<<< HEAD
## The menu (`ui/`, `systems/menu.ts`) (R11, R12, R13, R14, R15, R21, R22, R28)

`systems/menu.ts` (order -5, after the building) builds the `Menu` in the `menu` UI layer: a **Menu** button (top right) opens a
panel with toggles for units (`rt.units`), language (`rt.strings`), quality, sound (`rt.audio.setMuted`), day/night
(`rt.daynight`, which the building system attaches its `Lighting` to) and a time scale slider 0.25–4× in steps of 0.25
(`rt.sim.setTimeScale`), a **Reset all** button (`rt.resetAll`) and buttons for the three dialogs. An open menu follows changes made
elsewhere (`window.__museum.setTimeScale`, a second day/night button). Quality creates the renderer, so choosing one reloads
the page with `?quality=` set and every other parameter kept; the other toggles are not saved across that reload.

* **Passport** (`ui/passport.ts`): a `Passport` stamps an exhibit or stage when Inspect starts on it (`trackInspections`, which
  also stamps the item a page loads into) and saves the list to `localStorage` under `museum-of-mechanisms.passport`. Blocked or
  damaged storage reads as empty. The dialog lists all 70 items and has a **Clear passport** button.
* **About** (`ui/dialogs.ts`): all 70 items with the `summary` string of each item's strings file; an item without strings yet reads "Not operating".
* **Help**: `?` (bound with `shortcuts.bind`) and the Help button open a table of `rt.shortcuts.list()`, so a key registered later appears by itself.
* **Keyboard**: every control is a native `button`, `select` or `input`, with a `:focus-visible` ring. A dialog moves focus
  to its Close button, keeps Tab inside, and returns focus when it closes. Escape closes the dialog, then the menu. The shortcut
  registry leaves Space and Enter alone on a focused button, so pressing a button never also pauses the tour.
* **Tour button slot**: `menuSlot(rt.ui, "tour")` returns the container in the panel where the tour system adds its "Guided
  tour" button. It throws before the menu exists, so that system must start after the menu (order above -5).
=======
## Inspect, minimap and directory (`interface/`, `systems/interface.ts`)

Covers the visitor's way around: Inspect, R09 (minimap), R10 (directory board) and the list of the 70 items that R12 and R28
can share. The system starts at order 20, after the exhibits and the marble machine have registered, and reads
`rt.registry` live: `itemRows(rt)` (`interface/items.ts`) is the 70 items in catalog order with `name`, `summary` (the
`summary` key of the item's strings file, null while it has none) and `status` (`running`, `paused`, `notOperating`). An item
that has not been built is not operating and has no object anywhere; it appears as soon as it registers.

* **Inspect** (`rt.mode.inspect(id)`, `?exhibit=`, `?stage=`, `goTo`). The camera takes its view of the item when the mode
  starts (no flight through the building) and orbits it: drag, the wheel, or the buttons of the bottom toolbar (all native
  buttons, so the keyboard reaches them). An exhibit is orbited only inside its plinth's clear arc (`Plinth.view`: arc, distance
  range) with the camera at most 0.3 m below the ceiling, so it never meets a wall or a neighbour (`interface/focus.ts`, tested
  for all 40). A stage is orbited around its bounding sphere from the registry, kept outside the machine and inside the
  mezzanine railing; a stage not built yet is looked at as the whole machine. An exhibit shows its own panel (docked); a
  stage shows a card with its placard, pass count and status. `Escape` (bound here) returns to Free roam from Inspect and from
  the tour, and the visitor lands where the camera was.
* **Minimap** (`interface/minimap.ts`). The building outline, 40 exhibit markers at their plinths, 30 stage markers and the
  visitor (position and facing). Every marker is a button whose colour follows its status; activating it calls the walker.
  Stage markers sit where the visitor will stand: `stageStation(id)` (`interface/stations.ts`), 30 floor stations round the
  machine, two rings between the machine and the railing. The map hides during the tour.
* **Walking** (`interface/walk.ts`). `createWalker(rt).go(id)` walks to an exhibit (`visitor.walkToExhibit`) or a stage
  station (`visitor.walkTo`, facing the stage). From Inspect or the tour it first switches to Free roam and starts the walk on
  the first frame the visitor is standing.
* **Directory board** (`interface/directory.ts`, plan in `layout.ts` `DIRECTORY_BOARD`). A board on the lobby's left wall,
  ahead of the start position, drawn from the registry (status colour and glyph for each of the 70 items; redrawn only when a
  status or the language changes). Within `panelRange` of it in Free roam the directory panel opens: every item with its
  summary, status and a Walk there button. The tour can frame the board from `DIRECTORY_BOARD`; the panel is hidden during the tour.
>>>>>>> refs/remotes/central/main

## Part library (`lib/parts/`)

Shared mechanical parts, so exhibits do not each write their own. Import from `lib/parts` (`index.ts`). Parts take a
material from `rt.materials` and never create lights. Gears, shafts and pins have their axis along z; the chain lies in the
xy plane.

* **Involute gears** (`involute.ts`). `GearSpec { teeth, module, pressureAngle = 20°, backlash = 0.05 module, internal }`.
  `gearDimensions(spec)` gives pitch, base, tip and root radii. `gearOutline(spec)` is the counter-clockwise tooth polygon
  (true involute flanks, root radius 1.25 m, tooth 0 on +x). Needs at least 8 teeth (use 17+ for a pinion at 20°; very pointed
  teeth throw `RangeError`); an internal ring gear needs about 33+ teeth and its outline bounds the toothed hole.
  `centerDistance(a, b)` and `speedRatio(driver, driven)` (−Na/Nb external, +Na/Nb ring and pinion) give the layout and the
  ratio. **Phase:** `meshedAngle(Na, Nb, angleA, axis = 0)` is the rotation of B (centre in direction `axis` from A) that
  keeps the teeth interleaved for any `angleA`; `internalMeshedAngle(ringTeeth, pinionTeeth, ringAngle, axis)` is the pinion
  inside a ring. Drive the angle of the driver only and derive the rest with these, so the gears cannot drift out of mesh.
  `meshCollisions(a, b, samples = 360)` returns the driver angles at which the two outlines overlap (empty = clean mesh;
  put the internal gear first). Backlash makes a clean mesh strictly non-touching.
* **Gear meshes** (`gear.ts`). `gearGeometry(spec, { thickness, bore, outerRadius })` and `new Gear(spec, material, options)`
  (`mesh`, `dimensions`, `setAngle(rad)`, `dispose()`).
* **Rods, shafts, pins** (`rods.ts`). `createRod(a, b, radius, material)` and `placeRod(rod, a, b)` (call every frame for a
  moving link), `createShaft(length, radius, material)` (centred, along z), `createPin(length, radius, material)` (with a head).
* **Springs** (`spring.ts`). `new Spring({ coils, radius, wireRadius, restLength, stiffness }, material)`: `mesh`,
  `setLength(l)` redraws the helix (stops at `solidLength`), `force`, `energy`. Pure helpers `springForce`, `springEnergy`,
  `helicalSpringRate(G, wireDiameter, coilDiameter, activeCoils)`.
* **Chains** (`chain.ts`). `new ChainPath(wheels)` with `{ x, y, radius }` wheels listed counter-clockwise around the loop: the
  closed outer-tangent belt, `length`, `pointAt(s)` → `{ x, y, angle }`. `new Chain(path, { pitch, width }, material)` is an
  `InstancedMesh` of links (`linkCount` rounded to close the loop, `setOffset(s)` slides them). Drive `s` from the sprocket
  angle × pitch radius.
* **Live plot** (`plot.ts`, `plot-data.ts`). `new LivePlot({ width, height, capacity, x?, y?, xWindow?, title?, xLabel?, yLabel? })`:
  `addSeries(name, color)` returns a `PlotSeries`; `push(index, x, y)` (ring buffer, oldest dropped; a NaN y leaves a gap);
  `series.replace(xs, ys)` for a fixed reference curve; `draw()` once per frame; show `canvas` in the DOM or `texture` on a mesh.
  Axes autoscale unless `x`/`y` are fixed; `xWindow` scrolls a time plot. Title, labels and series names are passed in already
  translated from `rt.strings`. The pure data path (`computeRange`, `niceTicks`, `toPixelX/Y`, `drawPlot(ctx, series, layout)`)
  is testable without a canvas.

## Tests

Co-located `*.test.ts` in `src/` and anything in `tests/**/*.test.ts` run under `vitest run`. Keep each test under its budget
(a stage test under 30 s of wall time); fast-forward with `sim.run` or `sim.stepN`, never real time.

## Quality, loading screen, resize, screenshot and fps (R15, R18, R19, R24)

* **Quality (`core/quality.ts`).** `rt.quality.set("low" | "medium" | "high")` switches while running. Low turns shadows off:
  `renderer.shadowMap.enabled` and the light rig's shadow casters (`lights.applyQuality`); medium and high use 1024 and 2048 shadow maps.
  Switching rebuilds materials once; it adds and removes no light. The pixel-ratio cap follows the level (1, 1.5, 2). `antialias` is
  fixed when the renderer is created, so it follows the level at load only. `systems/display.ts` adds a labelled quality `<select>`
  in the `display` UI layer.
* **Loading screen (`core/loading-screen.ts`).** An opaque full-window cover (not a UI layer, so `?record=1` does not hide it) with a
  `role="progressbar"`, created before the canvas and removed after the first complete frame. Its progress never goes backwards.
  Register any asset work with `ctx.loading.begin(label)` inside `init`.
* **Resize and density (`core/viewport.ts`).** `view.viewport.size` is `{ width, height, pixelRatio, aspect }` in CSS pixels; `view.viewport.changes`
  emits on window resize, on a change of `devicePixelRatio` (moving between displays) and on a quality change. The ratio is
  `min(devicePixelRatio, quality cap)`, lowered so the drawing buffer stays within 3840×2160 pixels. Designed for 1280×720 to 3840×2160;
  UI uses viewport-relative sizes.
* **Screenshot (`P`) and fps (`F`).** `systems/display.ts` binds both reserved keys. `P` draws the scene and saves the canvas as
  `museum-YYYYMMDD-HHMMSS.png` (the UI is not included). `F` shows or hides a counter averaged over 0.5 s of real time (`core/fps.ts`).
  Both keys work with `?record=1`, though the counter is hidden there.
