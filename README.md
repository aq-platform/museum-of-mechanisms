# The Museum of Mechanisms

A walkable 3D museum of 40 working mechanical exhibits arranged around a
30-stage marble machine, with an automatic guided tour. TypeScript, Three.js
and Vite; every mechanism is simulated, and every asset is procedural:
geometry is built in code, textures are drawn at runtime and sound is
synthesized with WebAudio.

The full requirements are in [docs/SPEC.md](docs/SPEC.md), and the current
status of every item is in [COMPLETION.md](COMPLETION.md).

## Run

```sh
npm install && npm run dev   # serves http://localhost:5173
npm run build                # type-checks, then writes a static dist/
npm test                     # unit, conformance and headless integration tests (Vitest)
npm run preview              # serves the built dist/
```

`npm test` includes two long headless runs: the full 30-stage marble machine
for 30 simulated minutes, twice with `?seed=42` (`tests/marble-integration.test.ts`),
and the complete guided tour T00–T73 over the production exhibits and stages
(`tests/tour-full.test.ts`). Together they take several minutes of wall time.

The browser checks use Playwright (`tests/browser/smoke.spec.ts`). They boot the
built app, fail on any console error or warning, and attach day and night
screenshots of every exhibit and stage:

```sh
npm run build
npx playwright install chromium
npx playwright test --project=chromium
```

## Controls

Press `?` at any time for the help overlay, which lists every shortcut.
Every control is a native button, slider or checkbox, so the keyboard reaches all of them with Tab.

| Mode | Input | Effect |
| --- | --- | --- |
| Free roam | `W` `A` `S` `D` | Walk |
| Free roam | Drag with the mouse | Look around |
| Free roam | Click the floor | Walk to that point |
| Free roam | Minimap marker or directory board **Walk** button | Walk to that exhibit or stage |
| Inspect | Drag, mouse wheel, or the toolbar buttons | Orbit and zoom around the exhibit or stage |
| Inspect | `Escape` or **Leave Inspect** | Return to free roam |
| Exhibit panel | Play/Pause, speed slider (0.1×–4×), Reset, cutaway, exhibit-specific controls; for showpieces, exploded view and **How it works** | Operate the exhibit |
| Exhibit | Hover a part | Highlights the part and shows its name |
| Guided tour | **Guided tour** button (lobby or menu) | Start the tour |
| Guided tour | `Space`, `←`, `→` | Pause or resume, previous stop, next stop |
| Guided tour | `1`, `2`, `4` | Playback speed |
| Guided tour | `Escape` | End the tour and take over at the current camera position |
| Anywhere | `P` | Save a PNG screenshot |
| Anywhere | `F` | Show or hide the fps counter |
| Anywhere | `?` | Help overlay |

The menu holds the units (metric or imperial), language (English or Spanish),
quality (low, medium or high), sound mute, day and night lighting, the global
time scale (0.25×–4×), **Reset all**, help, the passport of inspected items and
the About panel.

## URL parameters

| Parameter | Effect |
| --- | --- |
| `?exhibit=E07` | Starts in Inspect mode at that exhibit (E01–E40) |
| `?stage=M12` | Starts in Inspect mode at that marble machine stage (M01–M30) |
| `?tour=1` | Starts the guided tour immediately |
| `?record=1` | Hides all UI except captions (use with `tour=1`) |
| `?seed=42` | Sets the simulation seed (default 1); the same seed replays the machine and the tour exactly |
| `?quality=low` | Sets quality to `low`, `medium` (default) or `high`; low disables shadows |

Parameters combine, for example `?tour=1&record=1&seed=42`. Invalid values fall back to the default.

## Inspection hook

`window.__museum` exposes `ready`, `exhibits` (40 entries with `id`, `name`,
`running` and `metrics`), `marble` (`stages` with pass counts, `marbles` and
`lostCount`), `tour` (`status`, `currentStop` and `log`), and the actions
`goTo(id)`, `setTimeScale(x)` and `resetAll()`.

## The guided tour

The tour covers **T00–T73**: the directory board, every exhibit in order, a
mezzanine half-circle, all 30 stage views, a marble follow shot and the finale.
Exhibit stops dwell at least 6 s (12 s for showpieces) and orbit the plinth.
Stage stops dwell at least 5 s and wait up to 20 s for a marble in frame.
T72 follows the next marble to enter M01 until it returns from M30, for at
most 5 minutes. Before each stage the camera holds for the marble train; once a
hold has lasted one worst-case lap without an arrival, the circuit counts as
starved and later stops no longer hold, so the tour always finishes. Missing,
paused or failed subjects keep their full dwell with a **Not operating**
caption. The closing card reports how many exhibits and stages operated, and
`window.__museum.tour.log` records each stop's simulated start and end times
and whether its subject operated throughout. When the system asks for reduced
motion, the orbits become static shots.

## Code structure

| Path | Contents |
| --- | --- |
| `src/main.ts` | Entry point: boots the runtime with every `src/systems/*.ts` module and every `src/strings/*.ts` file |
| `src/catalog.ts`, `src/layout.ts` | The 70 items, and the building plan: halls, plinths, rotunda, mezzanine, stairs |
| `src/core/` | Runtime: fixed 120 Hz simulation, mechanism registry, seeded random streams, URL parameters, modes, units, strings, shortcuts, quality, lights, materials, loading screen and `window.__museum` |
| `src/systems/` | One module per system: building, player, exhibits, marble machine, display, interface, menu and tour |
| `src/building/` | Procedural building shell, fixtures, floor patterns, collision world and the walking visitor |
| `src/exhibits/` | The exhibit framework (host, panel, showpiece, hover) and one directory per exhibit, each with a DOM-free `model.ts` and its tests and a Three.js `view.ts` |
| `src/marble/` | The marble machine: Rapier world, stage contract, layout and ports, tracker, plates, and one directory per stage under `stages/` |
| `src/tour/` | Tour planner, camera geometry, fixed-step controller and UI |
| `src/interface/` | Inspect camera, minimap and lobby directory board |
| `src/ui/` | Menu, passport, About panel and help overlay |
| `src/audio/` | WebAudio engine with distance attenuation and the silent test backend |
| `src/lib/parts/` | Shared parts: involute gears, rods, springs, chains and live plots |
| `src/strings/` | All text: `ui.ts` plus one English and Spanish file per item |
| `tests/` | Exhibit conformance, the marble machine and full-tour integration runs, and the Playwright browser checks |

More detail is in [src/README.md](src/README.md), [src/exhibits/README.md](src/exhibits/README.md)
and [src/marble/README.md](src/marble/README.md).
