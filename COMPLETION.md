# Completion report

Final verification of the whole museum against docs/SPEC.md sections 7 and 8, on 2026-12-01. Every row below was
re-audited for this report. Evidence is a test name (file and `it(...)` title), a measured value from the production
runs below, or what was observed. Earlier per-task narratives were replaced by this report.

## How this was verified

- `npm run build`: exit 0 (TypeScript check and Vite build). Vite's existing warning about the single 5.8 MB chunk remains.
- `npm test`: exit 0. 144 files passed and 1 skipped; 1021 tests passed and 2 skipped; 1037 s (17.3 min) on 8 CPUs. The two skips are `tests/circuit.test.ts` and the M08 handoff test. After a final edit to `tests/tour-full.test.ts`, the touched files were re-run (9 files, 118 tests passed).
- `tests/marble-integration.test.ts` (R27) runs all 30 production stages, no fillers, for 30 simulated minutes, twice
  with `?seed=42`, and checks that the replay is identical at every 5-minute checkpoint. Lost and stuck marbles are
  printed, not asserted (owner decision, PR #93). `tests/circuit.test.ts` stays skipped.
- `tests/tour-full.test.ts` (new) plays the guided tour T00–T73 headless over the 40 production exhibits and the
  production marble machine with `?tour=1&seed=42`. Every 0.1 s it checks speed ≤ 4 m/s, rotation ≤ 60°/s and
  0.3 m clearance. It asserts stop order, minimum dwells, that every subject operates, the closing card, and that
  nothing is logged through `console.error` or `console.warn`. It prints the marble observations and the tour length.
- `tests/offscreen.test.ts` (new, R23) runs two copies of all 40 real exhibits for 10 s, one entirely out of view.
- Browser, Chromium headless shell 159 with SwiftShader in this sandbox, `npx playwright test --project=chromium`:
  the 4 "loads clean and ready" tests, "hook shape" and the new "free roam stays clean" passed, with no console error, warning or page error. The new "guided tour stays clean while it plays" also passed: 5 minutes of `?tour=1&seed=42` at 4×, console clean. A run to the end of the tour reached only T33 in 38 minutes of SwiftShader rendering and timed out, so the complete tour has not been watched in a browser. Firefox and WebKit were not run here.
- Exhibits E01–E40 and stages M01–M30 were audited by reading each `model.ts`/stage module against its criterion and
  running its tests (`npx vitest run src/exhibits`: all pass; `npx vitest run src/marble/stages`: all criterion tests pass).

## Production marble circuit (R27, section 5)

Seed 42, all 30 production stages, 1800 simulated seconds (`tests/marble-integration.test.ts` diagnostic):

- **Lost: 9 of 12 marbles** (IDs 1, 2, 3, 4, 5, 6, 7, 8, 11); `lostCount` is 9, not 0. Where they left the
  machine (a separate 900 s trace with the same seed): marbles 1, 3, 4, 11, 8 and 5 from **M30** (162–693 s), 6 from
  **M19** (130 s), 7 from **M22** (155 s) and 2 from **M28** (364 s).
- **Stuck: no `stuckEvents`**, but the circuit stalls. The three remaining marbles wait in holding stages (IDs 0 and
  9 in M11, which needs three marbles to tip, and ID 10 in M13). No stage's `passCount` rises after the 900 s
  checkpoint. Final pass counts are 18–23 per stage.
- Port violations: M27 exit speed 0.198 m/s (marble 9, 323.8 s) and 0.165 m/s (marble 11, 323.9 s), below 0.3 m/s.
- Laps: 11 completed by six marbles, 181.3–322.7 s; one (marble 0, 322.7 s) exceeds 5 minutes after waiting in
  M13. Six marbles never complete a lap. Transit budget overruns in M11, M13, M25, M27 and M30.
- Replay with the same seed is identical at all six checkpoints.

Section 5's "no marble is lost or stuck over 30 minutes" therefore does **not** hold, and every M row is Partial.

## Production guided tour (T00–T73)

Seed 42, `tests/tour-full.test.ts`: the tour plays all 74 stops in order and finishes, with all 40 exhibits and
all 30 stages operating ("40/40 exhibits and 30/30 stages" on the closing card), and nothing logged as an error
or warning. Motion and clearance limits hold throughout. The tour takes **1673 simulated seconds (27.9 min)**,
over the 22-minute maximum. The circuit is starved: T41 waits one worst-case lap (281.5 s) for an M01 entry, and
25 stage stops wait their full 20 s. Only T42, T43, T44, T52 and T54 saw a marble during the dwell. In T72 no
marble entered M01, so no marble was followed. The 14–22 minute length is met with a working circuit
(`src/tour/controller.test.ts`) but not with the production one.

Fixed in this change: before, the tour could not finish over the production machine. It held up to one
worst-case lap before each stage, and waited without limit at T41 for an M01 entry and at T72 for the followed
marble. The first run stopped at T48 after 1800 s. Now, once one wait has lasted a whole worst-case lap, later
stops no longer hold for arrivals. The follow shot ends after 5 minutes. `src/tour/controller.test.ts`
"still finishes every stop when the marble machine is stalled…" covers this. With the fix disabled it fails at T41.

## Performance and platform targets (section 2)

| Target | Status | Evidence |
| --- | --- | --- |
| 30 fps (60 target) at 1920×1080, integrated GPU, medium | Not verified | No GPU in this sandbox; SwiftShader frame rates are not representative. Per-exhibit step cost is bounded by `tests/exhibits/check.ts` ("step() costs"). |
| Initial load under 5 s served locally | Not verified | No GPU here. With SwiftShader, `ready` took 43–125 s per page; the bundle is 5.8 MB (2.1 MB gzip) in one chunk. |
| Fixed 120 Hz step; same seed gives the same machine and tour | Done | `src/core/sim.test.ts`; `tests/marble-integration.test.ts` replay at 6 checkpoints; `src/tour/controller.test.ts` replay of path and log. |
| Chrome, Firefox and Safari | Partial | Chromium verified here. Firefox and WebKit run only in main's CI screenshot suite, which checks load and day/night for every item; no free-roam or tour run in those browsers. |
| `npm install && npm run dev`, `npm run build`, `npm test` | Done | Build and test results above; `npx vite --port 5173 --strictPort` (the `dev` script) served `/` and `/src/main.ts` with HTTP 200. |
| URL parameters and `window.__museum` | Done | `src/core/params.test.ts`, `src/core/runtime.test.ts` hook shape/goTo; smoke "hook shape". |

## Items

| ID | Status | Evidence |
| --- | --- | --- |
| E01 | Done | `E01 model.test.ts` "keeps its period and one tooth per period at ${length} m on ${body}" (4 lengths incl. limits); metrics `periodError`, `teethPerPeriod`. |
| E02 | Done | "beats slower the further out the foliot weights sit" and "…the pallets alternate at every setting"; metrics `beatRate`, `weightRadius`, `alternates`. |
| E03 | Done | "engages and releases both pallets without sliding or free running" (3 settings); metrics `slideEvents`, `freeRunEvents`. |
| E04 | Done | "keeps the torque within 5 % through a full run-down … while a plain drum sags"; metrics `maxTorqueDeviation`, `plainTorque`; plain-drum curve plotted in the view. |
| E05 | Done | "takes the ratios from the tooth counts of the wheels" and "…hand ratios hold over 60 simulated seconds, measured from the moving hands"; tooth counts labelled on the wheels. |
| E06 | Done | "every hour from 1 to 12 strikes its own number" and "strikes through the Advance button…"; metrics `strikeCountByHour`, `mismatches`. |
| E07 | Done | "the cage turns once in 60 s while the balance oscillates, over 130 simulated seconds"; metrics `cagePeriod`, `balanceFrequency`. |
| E08 | Done | "keeps every period ratio within 1% of the real one" (default, fastest, slowest) and "measures the ratios from the gears' angles"; exploded view (12 parts) and 3 steps (conformance). |
| E09 | Done | "keeps the speed ratio at the inverse tooth ratio and the teeth apart" (overlap checked from involute outlines); four tooth-count sliders. |
| E10 | Done | "holds the ring/sun/carrier …" (Willis equation checked every step); metrics `ratioSunLocked`, `ratioRingLocked`, `ratioCarrierLocked`. |
| E11 | Done | "keeps the mean of the wheel speeds at the cage speed for 60 s" and "turns the free wheel at twice the cage speed when the left wheel is stopped". |
| E12 | Done | "reduces by wheel teeth over starts" and "does not turn the worm when the wheel is driven"; metrics `measuredReduction`, `selfLocking`. |
| E13 | Done | "advances 60° per input turn and locks in dwell at ${speed} rad/s" (3 speeds); metrics `lastTurnAdvance`, `locked`, `maxDwellDrift`. |
| E14 | Done | "reduces by flex teeth over the tooth difference … and the flex spline visibly deforms" (≥2 mm deflection); metric `reduction`. |
| E15 | Done | "output ratio matches the engaged pair and synchros match speeds" (1–5 and R through the shifter); exploded view (16 parts) and 3 steps. |
| E16 | Done | "sweeps the ratio from 0.5 to 2 continuously … while the belt keeps its length"; metric `maxBeltLengthError`. |
| E17 | Done | "class, motion, closure and trace hold over 60 simulated seconds" and "refuses lengths that cannot close…"; metrics `grashofClass`, `refusals`. |
| E18 | Done | "the rhombus draws a line within 0.1% of travel over 60 simulated seconds" (Watt deviation plotted beside it); metrics `peaucellierDeviationRatio`, `wattDeviation`. |
| E19 | Done | "stance feet slip under 2% of body speed over 60 simulated seconds" (also checks the link lengths) and "…reports twelve legs"; exploded view and 3 steps. |
| E20 | Done | "keeps the yoke curve a pure sinusoid and the slider curve distorted" (4 settings); metrics `yokeDeviation`, `sliderDeviation`; both curves plotted. |
| E21 | Done | "the single joint fluctuates as plotted and the correctly phased double joint cancels it" (deviation <0.5% at every step, 3 settings). |
| E22 | Done | "copies the traced drawing at %s× over 60 s" (2, 3, 5) and "measures the copy ratio from traced lengths on a visitor path". |
| E23 | Done | "every follower diagram matches its cam profile over 60 simulated seconds" against closed forms in the test; metric `maxLiftError`. |
| E24 | Done | "expands at least ${RATIO_GOAL}x with every joint connected" and "closes every bar at every hub radius"; metrics `radiusRatio`, `maxJointGap`. |
| E25 | Done | "settles within 5% after a load change" (3 settings) and "raises the balls with speed and closes the throttle". |
| E26 | Done | "turns the camshaft at half crank speed", "fires in the order 1-3-4-2", "keeps every stroke, valve, piston and spark consistent at every step". |
| E27 | Done | "keeps the displacer 90° ahead and closes the loop" and "agrees with an independent area of the recorded loop"; live P–V plot. |
| E28 | Done | "turns the rotor at one third of the shaft speed" and "keeps all three apexes on the housing wall within 0.5% of the rotor radius"; exploded view (9 parts), 3 steps. |
| E29 | Done | "is linear for ${name}" (6 crank speeds × 3 settings, particle water, no loss); metrics `flowRate`, `rotationSpeed`. |
| E30 | Done | "multiplies force by the area ratio and divides travel by it" (3 settings, areas changed mid-run); metrics `forceRatio`, `displacementRatio`. |
| E31 | Done | "strikes once per lobe every turn" (3 settings) and "is turned by the weight of the water in its buckets"; metric `strikesPerTurn`. |
| E32 | Done | "the reverser lever reverses the direction of travel", "cut-off is adjustable…", "wheels, rods and valve gear move together…"; exploded view (14 parts), 3 steps. |
| E33 | Done | "rolls every wheel on 999999 + 1 and stays correct for 60 s" and "adds a series of visitor-entered numbers … carries across every wheel". |
| E34 | Done | "tabulates the default quadratic correctly for 60 s", "…negative quadratic…", "…changed mid-run and a linear one"; metric `wrongValues`. |
| E35 | Done | "shows 235 months for one Metonic dial cycle", "shows 223 months on the Saros dial", "makes the Moon's speed vary by the pin and slot geometry", lunar phase test; exploded view, 3 steps. |
| E36 | Done | "weaves the pattern as punched" (3 settings incl. an edited pattern), "generates each card from its row", "lifts exactly the hooks…"; exploded view, 3 steps. |
| E37 | Done | "sounds at least 16 notes in one turn, and the list changes when a pin moves"; editable pin grid. Originality of the melody and audible output are not machine-checkable. |
| E38 | Done | "adds correctly for all 256 input pairs" and "ripples a carry through every rocker, one chute at a time". |
| E39 | Done | "encrypts AAAAA to BDZGO from AAA with rotors I-II-III and reflector B (R26)" and the double-step test ADU→ADV→AEW→BFX. |
| E40 | Done | "writes ${setting.label} within … mm of the target strokes in 60 s" (3 settings) and "cuts new cams for a typed word"; exploded view (9 parts), 3 steps. |
| M01 | Partial | Stage test passes: `chain-lift.test.ts` "carries 50 floor arrivals in buckets to the top". Integrated circuit (seed 42): passCount 23 at 1800 s, no rise after 900 s. Only the exit chime is heard (R07). |
| M02 | Partial | Stage test passes: `M02.test.ts` "passes at least 50 marbles" (≥3 turns, never leaves the rail). Integrated circuit (seed 42): passCount 23 at 1800 s, no rise after 900 s. |
| M03 | Partial | Stage test passes: `stage.test.ts` "sends 50 … alternately left/right and rejoins". Integrated circuit (seed 42): passCount 23 at 1800 s, no rise after 900 s. |
| M04 | Partial | Stage test passes: `M04.test.ts` eight bars, ascending scale, all eight sounding for 50 marbles. Integrated circuit (seed 42): passCount 23 at 1800 s, no rise after 900 s. |
| M05 | Partial | Stage test passes: `loop.test.ts` "passes 50 … in continuous loop contact". Integrated circuit (seed 42): passCount 23 at 1800 s, no rise after 900 s. A kinematic lug pushes each marble round the loop. Only the exit chime is heard (R07). |
| M06 | Partial | Stage test passes: `galton.test.ts` 9 rows, 10 bins, histogram sums to 50. Integrated circuit (seed 42): passCount 23 at 1800 s, no rise after 900 s. |
| M07 | Partial | Stage test passes: `M07.test.ts` "makes every marble orbit at least three times". Integrated circuit (seed 42): passCount 23 at 1800 s, no rise after 900 s. |
| M08 | Partial | Stage test passes: `M08.test.ts` six ramps, `rampsRun` = 50 each. Integrated circuit (seed 42): passCount 23 at 1800 s, no rise after 900 s. |
| M09 | Partial | Stage test passes: `M09.test.ts` three pendulums, no blocked crossings, queueing observed. Integrated circuit (seed 42): passCount 23 at 1800 s, no rise after 900 s. |
| M10 | Partial | Stage test passes: `stage.test.ts` 50 queued arrivals raised ≥1.5 m. Integrated circuit (seed 42): passCount 23 at 1800 s, no rise after 900 s. |
| M11 | Partial | Stage test passes: `seesaw.test.ts` holds two, tips for three, releases in triples, resets. Integrated circuit (seed 42): passCount 21 at 1800 s, no rise after 900 s. |
| M12 | Partial | Stage test passes: `trampolines.test.ts` 54 marbles cross three drums in order into the cup. Integrated circuit (seed 42): passCount 21 at 1800 s, no rise after 900 s. |
| M13 | Partial | Stage test passes: `relay.test.ts` relays 54 arrivals, `farHits` 54, returns to ready. Integrated circuit (seed 42): passCount 21 at 1800 s, no rise after 900 s. The waiting marble is gripped by a carrier on a fixed path and carried out, not knocked onward by the far ball. |
| M14 | Partial | Stage test passes: `wave-track.test.ts` five crests, ≥50 marbles pass. Integrated circuit (seed 42): passCount 21 at 1800 s, no rise after 900 s. `index.ts` overwrites the velocity of marbles above 0.7 m/s (scripted motion). |
| M15 | Partial | Stage test passes: `stage.test.ts` walks 50 arrivals up 1 m. Integrated circuit (seed 42): passCount 21 at 1800 s, no rise after 900 s. |
| M16 | Partial | Stage test passes: `stage.test.ts` 55 arrivals counted modulo 8 on rockers and display. Integrated circuit (seed 42): passCount 20 at 1800 s, no rise after 900 s. A hidden carriage pushes each marble at constant speed; the rockers only follow a software count. |
| M17 | Partial | Stage test passes: `stage.test.ts` 60 marbles, a quarter turn per delivery. Integrated circuit (seed 42): passCount 20 at 1800 s, no rise after 900 s. |
| M18 | Partial | Stage test passes: `jump.test.ts` 50 arrivals cross the 30 cm gap with no contact in flight. Integrated circuit (seed 42): passCount 20 at 1800 s, no rise after 900 s. Only the exit chime is heard (R07). |
| M19 | Partial | Stage test passes: `stage.test.ts` 50 marbles through all four banked turns. Integrated circuit (seed 42): passCount 20 at 1800 s, no rise after 900 s; marble 6 lost here at 130 s. Only the framework's exit chime; no sound from the rails. |
| M20 | Partial | Stage test passes: `M20.test.ts` 20 dominoes, all down at each release, row stands again. Integrated circuit (seed 42): passCount 20 at 1800 s, no rise after 900 s. |
| M21 | Partial | Stage test passes: `conformance.test.ts` 52 throws cup → flight → net; `catapult.test.ts` self-reset. Integrated circuit (seed 42): passCount 20 at 1800 s, no rise after 900 s. |
| M22 | Partial | Stage test passes: `bell-tree.test.ts` 50 marbles, 300 bell tones, 50 per bell. Integrated circuit (seed 42): passCount 19 at 1800 s, no rise after 900 s; marble 7 lost here at 155 s. |
| M23 | Partial | Stage test passes: `stage.test.ts` 50 marbles raised by helix contact. Integrated circuit (seed 42): passCount 19 at 1800 s, no rise after 900 s. Only the exit chime is heard (R07). |
| M24 | Partial | Stage test passes: `pinball.test.ts` four bumpers, two flippers, 50 worst-pattern arrivals drain. Integrated circuit (seed 42): passCount 19 at 1800 s, no rise after 900 s. |
| M25 | Partial | Stage test passes: `geometry.test.ts` 2 m lift; `m25.test.ts` ≥50 marbles. Integrated circuit (seed 42): passCount 19 at 1800 s, no rise after 900 s. |
| M26 | Partial | Stage test passes: `index.test.ts` the cycloid wins every race and the winner is displayed. Integrated circuit (seed 42): passCount 19 at 1800 s, no rise after 900 s. An "eddy-current brake" zeroes marble spin and applies impulses directly. |
| M27 | Partial | Stage test passes: `stage.test.ts` 50 paired arrivals through the baffles. Integrated circuit (seed 42): passCount 19 at 1800 s, no rise after 900 s. Marbles follow one fixed rail driven by rollers; the drum's baffles do not touch them, so it is not a maze. Only the exit chime is heard (R07). |
| M28 | Partial | Stage test passes: `switchyard.test.ts` ≥50 marbles in rotation 18/17/17. Integrated circuit (seed 42): passCount 18 at 1800 s, no rise after 900 s; marble 2 lost here at 364 s. A hidden shuttle cages each marble and carries it at fixed speed rather than a rail switch. |
| M29 | Partial | Stage test passes: `M29.test.ts` 50 marbles each trip the hammer; gong sounds. Integrated circuit (seed 42): passCount 18 at 1800 s, no rise after 900 s. A governor applies braking impulses directly to marbles above 0.95 m/s. |
| M30 | Partial | Stage test passes: `collector.test.ts` magazine feeds M01, laps counted (61). Integrated circuit (seed 42): passCount 23 at 1800 s, no rise after 900 s; marbles 1, 3, 4, 11, 8 and 5 lost here between 162 s and 693 s. Laps are shown only on the shared pass counter; 6 of the 9 lost marbles leave the machine at M30. |
| T00 | Done | `tests/tour-full.test.ts` (production museum): logged first, ≥12 s dwell on the directory board, then flies on; motion limits and clearance checked every 0.1 s. |
| T01 | Done | `tests/tour-full.test.ts`: E01 operating for its whole dwell, dwell ≥6 s; framing and ≥30° orbit in `src/tour/geometry.test.ts`; caption in `src/tour/ui.test.ts`. |
| T02 | Done | `tests/tour-full.test.ts`: E02 operating for its whole dwell, dwell ≥6 s; framing and ≥30° orbit in `src/tour/geometry.test.ts`; caption in `src/tour/ui.test.ts`. |
| T03 | Done | `tests/tour-full.test.ts`: E03 operating for its whole dwell, dwell ≥6 s; framing and ≥30° orbit in `src/tour/geometry.test.ts`; caption in `src/tour/ui.test.ts`. |
| T04 | Done | `tests/tour-full.test.ts`: E04 operating for its whole dwell, dwell ≥6 s; framing and ≥30° orbit in `src/tour/geometry.test.ts`; caption in `src/tour/ui.test.ts`. |
| T05 | Done | `tests/tour-full.test.ts`: E05 operating for its whole dwell, dwell ≥6 s; framing and ≥30° orbit in `src/tour/geometry.test.ts`; caption in `src/tour/ui.test.ts`. |
| T06 | Done | `tests/tour-full.test.ts`: E06 operating for its whole dwell, dwell ≥6 s; framing and ≥30° orbit in `src/tour/geometry.test.ts`; caption in `src/tour/ui.test.ts`. |
| T07 | Done | `tests/tour-full.test.ts`: E07 operating for its whole dwell, dwell ≥6 s; framing and ≥30° orbit in `src/tour/geometry.test.ts`; caption in `src/tour/ui.test.ts`. |
| T08 | Done | `tests/tour-full.test.ts`: E08 operating for its whole dwell, dwell ≥12 s; framing and ≥30° orbit in `src/tour/geometry.test.ts`; caption in `src/tour/ui.test.ts`; exploded view played once (`ui.test.ts`). |
| T09 | Done | `tests/tour-full.test.ts`: E09 operating for its whole dwell, dwell ≥6 s; framing and ≥30° orbit in `src/tour/geometry.test.ts`; caption in `src/tour/ui.test.ts`. |
| T10 | Done | `tests/tour-full.test.ts`: E10 operating for its whole dwell, dwell ≥6 s; framing and ≥30° orbit in `src/tour/geometry.test.ts`; caption in `src/tour/ui.test.ts`. |
| T11 | Done | `tests/tour-full.test.ts`: E11 operating for its whole dwell, dwell ≥6 s; framing and ≥30° orbit in `src/tour/geometry.test.ts`; caption in `src/tour/ui.test.ts`. |
| T12 | Done | `tests/tour-full.test.ts`: E12 operating for its whole dwell, dwell ≥6 s; framing and ≥30° orbit in `src/tour/geometry.test.ts`; caption in `src/tour/ui.test.ts`. |
| T13 | Done | `tests/tour-full.test.ts`: E13 operating for its whole dwell, dwell ≥6 s; framing and ≥30° orbit in `src/tour/geometry.test.ts`; caption in `src/tour/ui.test.ts`. |
| T14 | Done | `tests/tour-full.test.ts`: E14 operating for its whole dwell, dwell ≥6 s; framing and ≥30° orbit in `src/tour/geometry.test.ts`; caption in `src/tour/ui.test.ts`. |
| T15 | Done | `tests/tour-full.test.ts`: E15 operating for its whole dwell, dwell ≥12 s; framing and ≥30° orbit in `src/tour/geometry.test.ts`; caption in `src/tour/ui.test.ts`; exploded view played once (`ui.test.ts`). |
| T16 | Done | `tests/tour-full.test.ts`: E16 operating for its whole dwell, dwell ≥6 s; framing and ≥30° orbit in `src/tour/geometry.test.ts`; caption in `src/tour/ui.test.ts`. |
| T17 | Done | `tests/tour-full.test.ts`: E17 operating for its whole dwell, dwell ≥6 s; framing and ≥30° orbit in `src/tour/geometry.test.ts`; caption in `src/tour/ui.test.ts`. |
| T18 | Done | `tests/tour-full.test.ts`: E18 operating for its whole dwell, dwell ≥6 s; framing and ≥30° orbit in `src/tour/geometry.test.ts`; caption in `src/tour/ui.test.ts`. |
| T19 | Done | `tests/tour-full.test.ts`: E19 operating for its whole dwell, dwell ≥12 s; framing and ≥30° orbit in `src/tour/geometry.test.ts`; caption in `src/tour/ui.test.ts`; exploded view played once (`ui.test.ts`). |
| T20 | Done | `tests/tour-full.test.ts`: E20 operating for its whole dwell, dwell ≥6 s; framing and ≥30° orbit in `src/tour/geometry.test.ts`; caption in `src/tour/ui.test.ts`. |
| T21 | Done | `tests/tour-full.test.ts`: E21 operating for its whole dwell, dwell ≥6 s; framing and ≥30° orbit in `src/tour/geometry.test.ts`; caption in `src/tour/ui.test.ts`. |
| T22 | Done | `tests/tour-full.test.ts`: E22 operating for its whole dwell, dwell ≥6 s; framing and ≥30° orbit in `src/tour/geometry.test.ts`; caption in `src/tour/ui.test.ts`. |
| T23 | Done | `tests/tour-full.test.ts`: E23 operating for its whole dwell, dwell ≥6 s; framing and ≥30° orbit in `src/tour/geometry.test.ts`; caption in `src/tour/ui.test.ts`. |
| T24 | Done | `tests/tour-full.test.ts`: E24 operating for its whole dwell, dwell ≥6 s; framing and ≥30° orbit in `src/tour/geometry.test.ts`; caption in `src/tour/ui.test.ts`. |
| T25 | Done | `tests/tour-full.test.ts`: E25 operating for its whole dwell, dwell ≥6 s; framing and ≥30° orbit in `src/tour/geometry.test.ts`; caption in `src/tour/ui.test.ts`. |
| T26 | Done | `tests/tour-full.test.ts`: E26 operating for its whole dwell, dwell ≥6 s; framing and ≥30° orbit in `src/tour/geometry.test.ts`; caption in `src/tour/ui.test.ts`. |
| T27 | Done | `tests/tour-full.test.ts`: E27 operating for its whole dwell, dwell ≥6 s; framing and ≥30° orbit in `src/tour/geometry.test.ts`; caption in `src/tour/ui.test.ts`. |
| T28 | Done | `tests/tour-full.test.ts`: E28 operating for its whole dwell, dwell ≥12 s; framing and ≥30° orbit in `src/tour/geometry.test.ts`; caption in `src/tour/ui.test.ts`; exploded view played once (`ui.test.ts`). |
| T29 | Done | `tests/tour-full.test.ts`: E29 operating for its whole dwell, dwell ≥6 s; framing and ≥30° orbit in `src/tour/geometry.test.ts`; caption in `src/tour/ui.test.ts`. |
| T30 | Done | `tests/tour-full.test.ts`: E30 operating for its whole dwell, dwell ≥6 s; framing and ≥30° orbit in `src/tour/geometry.test.ts`; caption in `src/tour/ui.test.ts`. |
| T31 | Done | `tests/tour-full.test.ts`: E31 operating for its whole dwell, dwell ≥6 s; framing and ≥30° orbit in `src/tour/geometry.test.ts`; caption in `src/tour/ui.test.ts`. |
| T32 | Done | `tests/tour-full.test.ts`: E32 operating for its whole dwell, dwell ≥12 s; framing and ≥30° orbit in `src/tour/geometry.test.ts`; caption in `src/tour/ui.test.ts`; exploded view played once (`ui.test.ts`). |
| T33 | Done | `tests/tour-full.test.ts`: E33 operating for its whole dwell, dwell ≥6 s; framing and ≥30° orbit in `src/tour/geometry.test.ts`; caption in `src/tour/ui.test.ts`. |
| T34 | Done | `tests/tour-full.test.ts`: E34 operating for its whole dwell, dwell ≥6 s; framing and ≥30° orbit in `src/tour/geometry.test.ts`; caption in `src/tour/ui.test.ts`. |
| T35 | Done | `tests/tour-full.test.ts`: E35 operating for its whole dwell, dwell ≥12 s; framing and ≥30° orbit in `src/tour/geometry.test.ts`; caption in `src/tour/ui.test.ts`; exploded view played once (`ui.test.ts`). |
| T36 | Done | `tests/tour-full.test.ts`: E36 operating for its whole dwell, dwell ≥12 s; framing and ≥30° orbit in `src/tour/geometry.test.ts`; caption in `src/tour/ui.test.ts`; exploded view played once (`ui.test.ts`). |
| T37 | Done | `tests/tour-full.test.ts`: E37 operating for its whole dwell, dwell ≥6 s; framing and ≥30° orbit in `src/tour/geometry.test.ts`; caption in `src/tour/ui.test.ts`. |
| T38 | Done | `tests/tour-full.test.ts`: E38 operating for its whole dwell, dwell ≥6 s; framing and ≥30° orbit in `src/tour/geometry.test.ts`; caption in `src/tour/ui.test.ts`. |
| T39 | Done | `tests/tour-full.test.ts`: E39 operating for its whole dwell, dwell ≥6 s; framing and ≥30° orbit in `src/tour/geometry.test.ts`; caption in `src/tour/ui.test.ts`. |
| T40 | Done | `tests/tour-full.test.ts`: E40 operating for its whole dwell, dwell ≥12 s; framing and ≥30° orbit in `src/tour/geometry.test.ts`; caption in `src/tour/ui.test.ts`; exploded view played once (`ui.test.ts`). |
| T41 | Done | `src/tour/geometry.test.ts` "keeps the whole machine in the overview and finale…"; production tour logs T41 at 639 s, half-circle from the mezzanine. |
| T42 | Done | `tests/tour-full.test.ts`: M01 framed (`src/tour/marble.test.ts` at 4:3 and 16:9), dwell 5–20 s, a production marble in the stage during the dwell, caption with pass count. |
| T43 | Done | `tests/tour-full.test.ts`: M02 framed (`src/tour/marble.test.ts` at 4:3 and 16:9), dwell 5–20 s, a production marble in the stage during the dwell, caption with pass count. |
| T44 | Done | `tests/tour-full.test.ts`: M03 framed (`src/tour/marble.test.ts` at 4:3 and 16:9), dwell 5–20 s, a production marble in the stage during the dwell, caption with pass count. |
| T45 | Partial | Stop, framing and 5–20 s dwell verified, but in the production tour (seed 42) no marble passed M04 during the dwell because the circuit had lost 9 of 12 marbles; met on the filler circuit (`src/tour/marble.test.ts`). |
| T46 | Partial | Stop, framing and 5–20 s dwell verified, but in the production tour (seed 42) no marble passed M05 during the dwell because the circuit had lost 9 of 12 marbles; met on the filler circuit (`src/tour/marble.test.ts`). |
| T47 | Partial | Stop, framing and 5–20 s dwell verified, but in the production tour (seed 42) no marble passed M06 during the dwell because the circuit had lost 9 of 12 marbles; met on the filler circuit (`src/tour/marble.test.ts`). |
| T48 | Partial | Stop, framing and 5–20 s dwell verified, but in the production tour (seed 42) no marble passed M07 during the dwell because the circuit had lost 9 of 12 marbles; met on the filler circuit (`src/tour/marble.test.ts`). |
| T49 | Partial | Stop, framing and 5–20 s dwell verified, but in the production tour (seed 42) no marble passed M08 during the dwell because the circuit had lost 9 of 12 marbles; met on the filler circuit (`src/tour/marble.test.ts`). |
| T50 | Partial | Stop, framing and 5–20 s dwell verified, but in the production tour (seed 42) no marble passed M09 during the dwell because the circuit had lost 9 of 12 marbles; met on the filler circuit (`src/tour/marble.test.ts`). |
| T51 | Partial | Stop, framing and 5–20 s dwell verified, but in the production tour (seed 42) no marble passed M10 during the dwell because the circuit had lost 9 of 12 marbles; met on the filler circuit (`src/tour/marble.test.ts`). |
| T52 | Done | `tests/tour-full.test.ts`: M11 framed (`src/tour/marble.test.ts` at 4:3 and 16:9), dwell 5–20 s, a production marble in the stage during the dwell, caption with pass count. |
| T53 | Partial | Stop, framing and 5–20 s dwell verified, but in the production tour (seed 42) no marble passed M12 during the dwell because the circuit had lost 9 of 12 marbles; met on the filler circuit (`src/tour/marble.test.ts`). |
| T54 | Done | `tests/tour-full.test.ts`: M13 framed (`src/tour/marble.test.ts` at 4:3 and 16:9), dwell 5–20 s, a production marble in the stage during the dwell, caption with pass count. |
| T55 | Partial | Stop, framing and 5–20 s dwell verified, but in the production tour (seed 42) no marble passed M14 during the dwell because the circuit had lost 9 of 12 marbles; met on the filler circuit (`src/tour/marble.test.ts`). |
| T56 | Partial | Stop, framing and 5–20 s dwell verified, but in the production tour (seed 42) no marble passed M15 during the dwell because the circuit had lost 9 of 12 marbles; met on the filler circuit (`src/tour/marble.test.ts`). |
| T57 | Partial | Stop, framing and 5–20 s dwell verified, but in the production tour (seed 42) no marble passed M16 during the dwell because the circuit had lost 9 of 12 marbles; met on the filler circuit (`src/tour/marble.test.ts`). |
| T58 | Partial | Stop, framing and 5–20 s dwell verified, but in the production tour (seed 42) no marble passed M17 during the dwell because the circuit had lost 9 of 12 marbles; met on the filler circuit (`src/tour/marble.test.ts`). |
| T59 | Partial | Stop, framing and 5–20 s dwell verified, but in the production tour (seed 42) no marble passed M18 during the dwell because the circuit had lost 9 of 12 marbles; met on the filler circuit (`src/tour/marble.test.ts`). |
| T60 | Partial | Stop, framing and 5–20 s dwell verified, but in the production tour (seed 42) no marble passed M19 during the dwell because the circuit had lost 9 of 12 marbles; met on the filler circuit (`src/tour/marble.test.ts`). |
| T61 | Partial | Stop, framing and 5–20 s dwell verified, but in the production tour (seed 42) no marble passed M20 during the dwell because the circuit had lost 9 of 12 marbles; met on the filler circuit (`src/tour/marble.test.ts`). |
| T62 | Partial | Stop, framing and 5–20 s dwell verified, but in the production tour (seed 42) no marble passed M21 during the dwell because the circuit had lost 9 of 12 marbles; met on the filler circuit (`src/tour/marble.test.ts`). |
| T63 | Partial | Stop, framing and 5–20 s dwell verified, but in the production tour (seed 42) no marble passed M22 during the dwell because the circuit had lost 9 of 12 marbles; met on the filler circuit (`src/tour/marble.test.ts`). |
| T64 | Partial | Stop, framing and 5–20 s dwell verified, but in the production tour (seed 42) no marble passed M23 during the dwell because the circuit had lost 9 of 12 marbles; met on the filler circuit (`src/tour/marble.test.ts`). |
| T65 | Partial | Stop, framing and 5–20 s dwell verified, but in the production tour (seed 42) no marble passed M24 during the dwell because the circuit had lost 9 of 12 marbles; met on the filler circuit (`src/tour/marble.test.ts`). |
| T66 | Partial | Stop, framing and 5–20 s dwell verified, but in the production tour (seed 42) no marble passed M25 during the dwell because the circuit had lost 9 of 12 marbles; met on the filler circuit (`src/tour/marble.test.ts`). |
| T67 | Partial | Stop, framing and 5–20 s dwell verified, but in the production tour (seed 42) no marble passed M26 during the dwell because the circuit had lost 9 of 12 marbles; met on the filler circuit (`src/tour/marble.test.ts`). |
| T68 | Partial | Stop, framing and 5–20 s dwell verified, but in the production tour (seed 42) no marble passed M27 during the dwell because the circuit had lost 9 of 12 marbles; met on the filler circuit (`src/tour/marble.test.ts`). |
| T69 | Partial | Stop, framing and 5–20 s dwell verified, but in the production tour (seed 42) no marble passed M28 during the dwell because the circuit had lost 9 of 12 marbles; met on the filler circuit (`src/tour/marble.test.ts`). |
| T70 | Partial | Stop, framing and 5–20 s dwell verified, but in the production tour (seed 42) no marble passed M29 during the dwell because the circuit had lost 9 of 12 marbles; met on the filler circuit (`src/tour/marble.test.ts`). |
| T71 | Partial | Stop, framing and 5–20 s dwell verified, but in the production tour (seed 42) no marble passed M30 during the dwell because the circuit had lost 9 of 12 marbles; met on the filler circuit (`src/tour/marble.test.ts`). |
| T72 | Partial | Follow logic verified on the filler circuit (`src/tour/marble.test.ts`: one marble, M01–M30, loss ≤1 s, live captions). In the production tour no marble entered M01 after the circuit was starved, so the shot ended after 20 s with no marble followed. |
| T73 | Done | `tests/tour-full.test.ts`: finale logged and the closing card reads "40/40 exhibits and 30/30 stages operating"; finale framing in `src/tour/geometry.test.ts`. |
| R01 | Done | `src/core/strings.test.ts` "…valid placards" (40–80 words, en and es) and "has a strings file for each of the 70 items…"; exhibit origin/era checked by `tests/exhibits/check.ts`. Every placard counts 50–80 words. |
| R02 | Done | `tests/exhibits/check.ts` panel checks for all 40 (`conformance.test.ts`); `framework.test.ts` "has Play/Pause, a 0.1-4 speed slider, Reset and the cutaway". |
| R03 | Done | `tests/exhibits/check.ts` "no control changes the model's behaviour" check passes for all 40 exhibits. |
| R04 | Partial | Readouts with units checked by `tests/exhibits/check.ts`; E06 and E33 show only dimensionless counts/ratios. |
| R05 | Done | `tests/exhibits/check.ts` (≥5 named parts, each with a mesh, en and es); `framework.test.ts` "highlights the part…". |
| R06 | Done | `tests/exhibits/check.ts` "the cutaway reveals nothing" / restore checks pass for all 40. |
| R07 | Partial | Exhibits: `check.ts` sound within 20 s; `src/audio/audio.test.ts` distance attenuation and mute. M01, M05, M18, M19, M23 and M27 have only the exit chime. |
| R08 | Partial | Day/night screenshots of all 70 items are attached by `tests/browser/smoke.spec.ts` on main CI; they were not reviewed in this audit. |
| R09 | Done | `src/systems/interface.test.ts` "shows 40 exhibits, 30 stages and the visitor", "walks the visitor to the marker that is clicked…". |
| R10 | Done | `src/systems/interface.test.ts` "lists all 70 items…", "updates a row when an item is built, paused…". |
| R11 | Done | `src/ui/menu.test.ts` "opens on ? and lists every shortcut…", "makes every control a native, focusable element…"; `check.ts` interactive checks. |
| R12 | Partial | `src/ui/menu.test.ts` passport persistence and clearing tests pass, but free roam has no control that enters Inspect; items are recorded only via `?exhibit=`, `?stage=` or `__museum.goTo`. |
| R13 | Partial | `src/core/units.test.ts`, `framework.test.ts` unit toggle; E20 plot axis (m), E23 lift plot (mm) and E27 hot-temperature control (K) do not switch. |
| R14 | Partial | `src/core/strings.test.ts`, `menu.test.ts` "language: switches every string…"; page title and `lang` now follow the language. `catalog.ts` still holds English item names as a fallback. |
| R15 | Done | `src/core/quality.test.ts` "low disables shadows…"; `runtime.test.ts` "casts no shadows at low quality". |
| R16 | Partial | Meshes cast shadows (`check.ts`, stage contract tests), but only 3 spotlights cast shadows and they follow the nearest exhibit plinths: stages M01–M30 never get a shadow, and in a hall only the 3 nearest exhibits do. |
| R17 | Partial | `src/core/materials.test.ts`, `src/building/build.test.ts` and `check.ts` material checks pass; rendered look not reviewed in this audit. |
| R18 | Done | `src/core/loading-screen.test.ts` (4 tests); `boot.ts` draws the first frame before removing the cover and setting `ready`. |
| R19 | Partial | `src/core/viewport.test.ts` renderer sizing to 3840×2160; DOM panels use fixed pixel sizes, and only 1280×720 was exercised in a browser. |
| R20 | Partial | No error or warning in `tests/tour-full.test.ts` (whole headless production tour) or in Chromium for load (4 URLs), free roam and 5 minutes of the tour (`tests/browser/smoke.spec.ts`); a complete tour was not run in a browser. |
| R21 | Done | `src/core/sim.test.ts` "time scale changes the number of steps, never dt", clamp to 0.25–4; `framework.test.ts`, `machine.test.ts`, `menu.test.ts`. |
| R22 | Done | `src/ui/menu.test.ts` "Reset all returns every mechanism and the clock to the start" (incl. visitor); `runtime.test.ts`; `machine.test.ts` "Reset all rebuilds the world…". |
| R23 | Done | `src/core/sim.test.ts` "off-screen throttling (R23)"; new `tests/offscreen.test.ts`: all 40 real exhibits, 10 s out of view, metrics equal to an always-visible copy and views equal within 1 s. |
| R24 | Done | `src/systems/display.test.ts` "F toggles an fps counter…", "P captures the view and saves a PNG…". |
| R25 | Done | Metric names compared against all 40 criteria by this audit; every exhibit's metrics carry the criterion's quantities (table above). |
| R26 | Done | Every exhibit has a `model.test.ts` testing its criterion (table above); E38 "adds correctly for all 256 input pairs"; E39 "encrypts AAAAA to BDZGO…". |
| R27 | Partial | `tests/marble-integration.test.ts` runs the production machine 2 × 30 simulated minutes in `npm test`, but 9 of 12 marbles are lost and the no-loss check is report-only (PR #93). |
| R28 | Done | `src/ui/menu.test.ts` "lists all 70 items with a one-line summary from the strings, in either language". |
| R29 | Done | `README.md` covers run commands, controls, URL parameters, the hook, the tour and the code structure. |
| R30 | Partial | No TODO markers remain and the dead About fallback was removed; two conservation tests stay skipped by owner decision (PR #93). |

## Cross-cutting exceptions

Where each requirement does not yet hold. "None" means it holds for every exhibit and stage it names.

- **R01**: none.
- **R02**: none.
- **R03**: none.
- **R04**: E06 and E33 have only dimensionless counts or ratios. They show no readout of a measured quantity with a unit.
- **R05**: none.
- **R06**: none.
- **R07**: M01, M05, M18, M19, M23 and M27 make only the framework's exit chime when a marble leaves. M01's moving chain and the other mechanisms are silent. Exhibits: none.
- **R08**: not verified for any item. The screenshots exist as CI artifacts on main but were not reviewed. Stage plates are tone-mapped, while exhibit placards are not.
- **R09**: none.
- **R10**: none. Statuses come from the registry: stages that the starved circuit no longer feeds still read "running".
- **R11**: none. The quality `<select>` relies on the browser's default focus ring.
- **R12**: all 70 items. Free roam has no control that enters Inspect, so the passport records items only from `?exhibit=`, `?stage=` or `window.__museum.goTo`.
- **R13**: E20 (the plot axis is labelled in m), E23 (the lift plot is in mm) and E27 (the hot-temperature control shows K in both systems).
- **R14**: English item names are duplicated in `src/catalog.ts` as a fallback for items without a strings file. Fixed here: the 31 duplicated `about.summary.*` keys per language were removed, and the page title and `lang` now follow the language.
- **R15**: none.
- **R16**: M01–M30 never cast a shadow, because no shadow-casting light covers the rotunda. In each hall only the three exhibits nearest the visitor get one of the three shadow spotlights.
- **R17**: not verified visually for any item; the material checks in the tests pass.
- **R18**: none.
- **R19**: all DOM panels (exhibit panel, minimap, directory, menu, tour bar) use fixed pixel sizes. Only 1280×720 was exercised in a browser.
- **R20**: No error or warning anywhere it was checked: the whole headless production tour, and in Chromium the load of 4 URLs, free roam and the first 5 minutes of the tour. A complete tour has not been watched in any browser, and free roam and the tour have not been run in Firefox or WebKit. Main's CI checks load and day/night for every item in all three browsers.
- **R21**: none.
- **R22**: none.
- **R23**: none. E02's crown wheel and E37's comb tines ease towards the model state when they come back into view; the model state itself is continuous.
- **R24**: none.
- **R25**: none.
- **R26**: none.
- **R27**: M01–M30 as a whole. 9 of 12 marbles are lost in 30 minutes (6 at M30, 1 each at M19, M22 and M28), the circuit stalls after 900 s, and M27 has two exit-speed violations. The test reports these instead of failing, by owner decision (PR #93).
- **R28**: none.
- **R29**: none.
- **R30**: `tests/circuit.test.ts` and the M08 handoff test in `src/marble/stages/M08-zigzag-ladder/M08.test.ts` are skipped by owner decision (PR #93), because both still lose marbles. `tests/circuit.test.ts` keeps a filler path for unbuilt stages that is no longer used, since all 30 stages are built. Fixed here: the TODO marker in M08 and the dead About-summary fallback.

## Stage gaps against section 5 beyond conservation

The section 5 rule "a marble is never teleported or moved along a scripted path" does not hold in:

- **M13**: a gripping carrier moves along a fixed path.
- **M14**: a velocity overwrite.
- **M16**: a carriage pushes marbles at constant speed.
- **M26**: a brake applies impulses and spin resets directly to marbles.
- **M27**: a fixed rail with drive rollers.
- **M28**: a shuttle carries marbles at fixed speed.
- **M29**: a governor applies impulses directly to marbles.

M05 uses a kinematic lug, but it acts on the marble through contact. M30's display of total laps is the shared pass-counter plate rather than a dedicated display.

## Totals

| Status | Count |
| --- | --- |
| Done | 106 |
| Partial | 68 |
| Not done | 0 |
| **Total** | **174** |

Work is incomplete
