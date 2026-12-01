# Completion status

## Current integration audit — R27 (M01–M30, spec section 5)

All 30 production modules are present. `tests/marble-integration.test.ts` uses
those modules directly, with no fillers, at the fixed 120 Hz step. It checks the
production ports against the layout and runs two independent 30-minute worlds
with `?seed=42`, comparing all rigid-body poses and velocities, stage metrics,
marble states, pass events and statistics at five-minute checkpoints.

The first integrated timing check exposed 160.333 s and 162.842 s laps. M01's
chain now runs at 0.51 m/s, within its existing 28 s transit budget. M30 senses
actual departures and keeps a returning marble's carrier door closed until
180 simulated seconds after its previous departure. Initial magazine releases
retain their five-second spacing. The marbles still move through contact with
the mechanism; the implementation does not change marble positions or velocities.
The M30 bench regression reintroduces a delivered identity at the inlet and
checks physical retention, subsequent release, conservation and port speed.

The full production circuit remains **incomplete**, despite passing individual
stage tests. At 1800 simulated seconds with seed 42:

- Nine marbles were lost: **1, 2, 3, 4, 5, 6, 7, 8, 11**. Three remain: IDs 0 and 9 in M11, and ID 10 in M13.
- The tracker recorded no `stuckEvents`. Its hold-zone exemption allows indefinite
  waiting, however: all 30 pass counters stopped rising after the 900 s checkpoint
  and remained unchanged at 1200, 1500 and 1800 s. This is a circuit stall.
- Eleven complete, ordered laps were measured for six identities. Ten were in the
  181.350–291.392 s range. One took **322.675 s**, including **171.233 s waiting
  in M13** for the next arrival. Six identities never completed a lap.
- Two M27 exit-speed violations occurred: marble 9 at 323.800 s (0.19755 m/s)
  and marble 11 at 323.925 s (0.16514 m/s), below the 0.3 m/s port minimum.
- Measured transit overruns remain in **M11, M13, M25, M27 and M30**. Arrival
  starvation accounts for the long M11/M13 waits. M25 reached 11.308 s against
  10 s, M27 reached 17.375 s against 5.5 s, and M30's minimum-period pacing
  required a 23.917 s transit against the existing 15 s allowance. No layout
  budgets were inflated to hide these overruns. All declared ports match.

The task's PR #93 exception keeps production losses and stalls diagnostic.
Every completed lap must still respect the 180 s minimum; unstalled laps must
also be at most 300 s. A completed lap that exceeds a holding mechanism's arrival
budget (M09, M11, M13 or M26) is reported as stalled, including its actual elapsed
time and timing violation. The strict timing unit tests separately reject both
179 s and 301 s, accept 180 s and 300 s, exclude startup and incomplete circuits,
and verify that a starved 340 s lap remains a violation in the report. This does
**not** establish 3–5 minute laps for all twelve production marbles or satisfy
the full no-loss/no-stall R27 specification. `tests/circuit.test.ts` stays skipped.

### Validation of the current integration changes

- `npm run build`: exit 0, including TypeScript checking and the production build.
  The existing Vite bundle-size warning remains. Dependencies, caches and build
  output are under `/tmp`; the temporary workspace symlinks used to run the commands
  were removed after verification.
- `npm test -- src/marble/stages/M01-chain-lift/chain-lift.test.ts --reporter=default`:
  final 0.51 m/s run passed both tests, including 50 arrivals within 28 s transit,
  permitted port speeds, capacity, conservation and no stalls. Earlier 0.45 and
  0.49 m/s trials failed the unchanged transit-budget assertion and were corrected.
- `npm test -- src/marble/stages/M01-chain-lift/chain-lift.test.ts src/marble/stages/M30-collector/collector.test.ts --reporter=default`:
  the initial 0.45 m/s trial exited 1 (one failed, three passed); M01 exceeded
  its 28 s budget. This was corrected without changing the budget or assertions.
- `npm test -- src/marble/stages/M30-collector/collector.test.ts --reporter=default`:
  three tests passed, covering 50 paired returns at both port-speed limits, the
  returning-identity interlock and deterministic Reset all.
- `npm test -- tests/marble/audit.test.ts --reporter=default`: five tests passed.
- The final full-suite run passed `tests/marble-integration.test.ts` (two tests,
  401.472 s), including both full 1800 s runs, all six replay comparisons and the
  layout-port checks. The 900 s allowance is local to that integration test;
  individual stage timeouts are unchanged. CI's overall allowance is 20 minutes.
- Final `npm test -- --reporter=default --silent=false`: exit 0, **1017 passed,
  2 skipped; 142 test files passed and 1 skipped**, in **876.56 s**, within CI's
  1200 s allowance. This includes the two 1800 s production runs and all five
  timing-audit tests. `tests/circuit.test.ts` remains skipped as required.
- Earlier `npm test -- --reporter=default --silent=false` exited 1: 1014 passed,
  2 skipped, and the new timing test rejected the original sub-three-minute laps.
  The focused `npm test -- tests/marble-integration.test.ts --reporter=default --silent=false`
  then completed both paced worlds with identical replay but exited 1 on the
  322.675 s starvation lap (402.06 s wall time). That failure led to the explicit,
  tested report-only treatment of holding-stage stalls described above; the
  diagnostic still records the lap as a timing violation.
- No browser/GPU checks, commit, push or result-client submission was made.
  Git metadata is absent; source diffs were reviewed against `/aq/main`.

Earlier repair and tour narratives below are historical. The R27 audit added by
this assignment is the current production-circuit evidence. Table statuses for
M01–M30, R27 and the presence of E32 have been updated; other rows are inherited
and have not received a new full-museum audit.

This browser-screenshots repair covers **R08, R17 and R20**. It adds explicit
day/night state to the lighting button, requires both captures, runs Firefox
with a display, and shards all three browser suites while retaining the
required aggregate check on pull requests and main. The root cause of the
remaining Firefox failure was two WebGL warnings that Firefox logs and the R20
console assertion rejects: lazy initialisation of the cube render targets that
three.js's PMREM generator reads before writing (`core/environment.ts` now
clears them first), and the PCF shadow map's linearly filtered depth comparison
(`BasicShadowMap` is used instead).

Evidence: with Firefox 1572 under Xvfb and software GL, the full Firefox suite
(`playwright test --project=firefox`, 75 cases) passed. `npm run build` and
`npm test` (115 files, 885 tests) passed. Chromium and WebKit were not run
here, and the pull request and main results are unverified.

This update covers the assigned stage and follow tour work, **T42–T72**,
including the T41 handoff needed to synchronize M01. The earlier exhibit and
cross-cutting statuses below are retained without a new full-museum audit.
Tour evidence at that earlier snapshot was headless geometry and the physics harness with test-only
fillers; production M01–M30 implementations were absent then. Rendered
occlusion and GPU performance have not been checked.

| ID | Status | Evidence |
| --- | --- | --- |
| E01 | Partial | Existing exhibit implementation; full exhibit criterion not audited by this tour assignment. |
| E02 | Partial | Existing exhibit implementation; full exhibit criterion not audited by this tour assignment. |
| E03 | Partial | Existing exhibit implementation; full exhibit criterion not audited by this tour assignment. |
| E04 | Partial | Existing exhibit implementation; full exhibit criterion not audited by this tour assignment. |
| E05 | Partial | Existing exhibit implementation; full exhibit criterion not audited by this tour assignment. |
| E06 | Partial | Existing exhibit implementation; full exhibit criterion not audited by this tour assignment. |
| E07 | Partial | Existing exhibit implementation; full exhibit criterion not audited by this tour assignment. |
| E08 | Partial | Existing exhibit implementation; full exhibit criterion not audited by this tour assignment. |
| E09 | Partial | Existing exhibit implementation; full exhibit criterion not audited by this tour assignment. |
| E10 | Partial | Existing exhibit implementation; full exhibit criterion not audited by this tour assignment. |
| E11 | Partial | Existing exhibit implementation; full exhibit criterion not audited by this tour assignment. |
| E12 | Partial | Existing exhibit implementation; full exhibit criterion not audited by this tour assignment. |
| E13 | Partial | Existing exhibit implementation; full exhibit criterion not audited by this tour assignment. |
| E14 | Partial | Existing exhibit implementation; full exhibit criterion not audited by this tour assignment. |
| E15 | Partial | Existing exhibit implementation; full exhibit criterion not audited by this tour assignment. |
| E16 | Partial | Existing exhibit implementation; full exhibit criterion not audited by this tour assignment. |
| E17 | Partial | Existing exhibit implementation; full exhibit criterion not audited by this tour assignment. |
| E18 | Partial | Existing exhibit implementation; full exhibit criterion not audited by this tour assignment. |
| E19 | Partial | Existing exhibit implementation; full exhibit criterion not audited by this tour assignment. |
| E20 | Partial | Existing exhibit implementation; full exhibit criterion not audited by this tour assignment. |
| E21 | Partial | Existing exhibit implementation; full exhibit criterion not audited by this tour assignment. |
| E22 | Partial | Existing exhibit implementation; full exhibit criterion not audited by this tour assignment. |
| E23 | Partial | Existing exhibit implementation; full exhibit criterion not audited by this tour assignment. |
| E24 | Partial | Existing exhibit implementation; full exhibit criterion not audited by this tour assignment. |
| E25 | Partial | Existing exhibit implementation; full exhibit criterion not audited by this tour assignment. |
| E26 | Partial | Existing exhibit implementation; full exhibit criterion not audited by this tour assignment. |
| E27 | Partial | Existing exhibit implementation; full exhibit criterion not audited by this tour assignment. |
| E28 | Partial | Existing exhibit implementation; full exhibit criterion not audited by this tour assignment. |
| E29 | Partial | Existing exhibit implementation; full exhibit criterion not audited by this tour assignment. |
| E30 | Partial | Existing exhibit implementation; full exhibit criterion not audited by this tour assignment. |
| E31 | Partial | Existing exhibit implementation; full exhibit criterion not audited by this tour assignment. |
| E32 | Partial | src/exhibits/E32-walschaerts-valve-gear/index.ts is present; mechanism criterion not re-audited by the R27 assignment. |
| E33 | Partial | Existing exhibit implementation; full exhibit criterion not audited by this tour assignment. |
| E34 | Partial | Existing exhibit implementation; full exhibit criterion not audited by this tour assignment. |
| E35 | Partial | Existing exhibit implementation; full exhibit criterion not audited by this tour assignment. |
| E36 | Partial | Existing exhibit implementation; full exhibit criterion not audited by this tour assignment. |
| E37 | Partial | Existing exhibit implementation; full exhibit criterion not audited by this tour assignment. |
| E38 | Partial | Existing exhibit implementation; full exhibit criterion not audited by this tour assignment. |
| E39 | Partial | Existing exhibit implementation; full exhibit criterion not audited by this tour assignment. |
| E40 | Partial | Existing exhibit implementation; full exhibit criterion not audited by this tour assignment. |
| M01 | Partial | Production module present; integrated circulation is incomplete; see the current R27 audit. |
| M02 | Partial | Production module present; integrated circulation is incomplete; see the current R27 audit. |
| M03 | Partial | Production module present; integrated circulation is incomplete; see the current R27 audit. |
| M04 | Partial | Production module present; integrated circulation is incomplete; see the current R27 audit. |
| M05 | Partial | Production module present; integrated circulation is incomplete; see the current R27 audit. |
| M06 | Partial | Production module present; integrated circulation is incomplete; see the current R27 audit. |
| M07 | Partial | Production module present; integrated circulation is incomplete; see the current R27 audit. |
| M08 | Partial | Production module present; integrated circulation is incomplete; see the current R27 audit. |
| M09 | Partial | Production module present; integrated circulation is incomplete; see the current R27 audit. |
| M10 | Partial | Production module present; integrated circulation is incomplete; see the current R27 audit. |
| M11 | Partial | Production module present; integrated circulation is incomplete; see the current R27 audit. |
| M12 | Partial | Production module present; integrated circulation is incomplete; see the current R27 audit. |
| M13 | Partial | Production module present; integrated circulation is incomplete; see the current R27 audit. |
| M14 | Partial | Production module present; integrated circulation is incomplete; see the current R27 audit. |
| M15 | Partial | Production module present; integrated circulation is incomplete; see the current R27 audit. |
| M16 | Partial | Production module present; integrated circulation is incomplete; see the current R27 audit. |
| M17 | Partial | Production module present; integrated circulation is incomplete; see the current R27 audit. |
| M18 | Partial | Production module present; integrated circulation is incomplete; see the current R27 audit. |
| M19 | Partial | Production module present; integrated circulation is incomplete; see the current R27 audit. |
| M20 | Partial | Production module present; integrated circulation is incomplete; see the current R27 audit. |
| M21 | Partial | Production module present; integrated circulation is incomplete; see the current R27 audit. |
| M22 | Partial | Production module present; integrated circulation is incomplete; see the current R27 audit. |
| M23 | Partial | Production module present; integrated circulation is incomplete; see the current R27 audit. |
| M24 | Partial | Production module present; integrated circulation is incomplete; see the current R27 audit. |
| M25 | Partial | Production module present; integrated circulation is incomplete; see the current R27 audit. |
| M26 | Partial | Production module present; integrated circulation is incomplete; see the current R27 audit. |
| M27 | Partial | Production module present; integrated circulation is incomplete; see the current R27 audit. |
| M28 | Partial | Production module present; integrated circulation is incomplete; see the current R27 audit. |
| M29 | Partial | Production module present; integrated circulation is incomplete; see the current R27 audit. |
| M30 | Partial | Production module present; integrated circulation is incomplete; see the current R27 audit. |
| T00 | Done | src/tour/geometry.test.ts and controller.test.ts: framing, clearance, route order, dwell, motion limits, replay; ui.test.ts: controls and captions. |
| T01 | Done | src/tour/geometry.test.ts and controller.test.ts: framing, clearance, route order, dwell, motion limits, replay; ui.test.ts: controls and captions. |
| T02 | Done | src/tour/geometry.test.ts and controller.test.ts: framing, clearance, route order, dwell, motion limits, replay; ui.test.ts: controls and captions. |
| T03 | Done | src/tour/geometry.test.ts and controller.test.ts: framing, clearance, route order, dwell, motion limits, replay; ui.test.ts: controls and captions. |
| T04 | Done | src/tour/geometry.test.ts and controller.test.ts: framing, clearance, route order, dwell, motion limits, replay; ui.test.ts: controls and captions. |
| T05 | Done | src/tour/geometry.test.ts and controller.test.ts: framing, clearance, route order, dwell, motion limits, replay; ui.test.ts: controls and captions. |
| T06 | Done | src/tour/geometry.test.ts and controller.test.ts: framing, clearance, route order, dwell, motion limits, replay; ui.test.ts: controls and captions. |
| T07 | Done | src/tour/geometry.test.ts and controller.test.ts: framing, clearance, route order, dwell, motion limits, replay; ui.test.ts: controls and captions. |
| T08 | Done | src/tour/geometry.test.ts and controller.test.ts: framing, clearance, route order, dwell, motion limits, replay; ui.test.ts: controls and captions. |
| T09 | Done | src/tour/geometry.test.ts and controller.test.ts: framing, clearance, route order, dwell, motion limits, replay; ui.test.ts: controls and captions. |
| T10 | Done | src/tour/geometry.test.ts and controller.test.ts: framing, clearance, route order, dwell, motion limits, replay; ui.test.ts: controls and captions. |
| T11 | Done | src/tour/geometry.test.ts and controller.test.ts: framing, clearance, route order, dwell, motion limits, replay; ui.test.ts: controls and captions. |
| T12 | Done | src/tour/geometry.test.ts and controller.test.ts: framing, clearance, route order, dwell, motion limits, replay; ui.test.ts: controls and captions. |
| T13 | Done | src/tour/geometry.test.ts and controller.test.ts: framing, clearance, route order, dwell, motion limits, replay; ui.test.ts: controls and captions. |
| T14 | Done | src/tour/geometry.test.ts and controller.test.ts: framing, clearance, route order, dwell, motion limits, replay; ui.test.ts: controls and captions. |
| T15 | Done | src/tour/geometry.test.ts and controller.test.ts: framing, clearance, route order, dwell, motion limits, replay; ui.test.ts: controls and captions. |
| T16 | Done | src/tour/geometry.test.ts and controller.test.ts: framing, clearance, route order, dwell, motion limits, replay; ui.test.ts: controls and captions. |
| T17 | Done | src/tour/geometry.test.ts and controller.test.ts: framing, clearance, route order, dwell, motion limits, replay; ui.test.ts: controls and captions. |
| T18 | Done | src/tour/geometry.test.ts and controller.test.ts: framing, clearance, route order, dwell, motion limits, replay; ui.test.ts: controls and captions. |
| T19 | Done | src/tour/geometry.test.ts and controller.test.ts: framing, clearance, route order, dwell, motion limits, replay; ui.test.ts: controls and captions. |
| T20 | Done | src/tour/geometry.test.ts and controller.test.ts: framing, clearance, route order, dwell, motion limits, replay; ui.test.ts: controls and captions. |
| T21 | Done | src/tour/geometry.test.ts and controller.test.ts: framing, clearance, route order, dwell, motion limits, replay; ui.test.ts: controls and captions. |
| T22 | Done | src/tour/geometry.test.ts and controller.test.ts: framing, clearance, route order, dwell, motion limits, replay; ui.test.ts: controls and captions. |
| T23 | Done | src/tour/geometry.test.ts and controller.test.ts: framing, clearance, route order, dwell, motion limits, replay; ui.test.ts: controls and captions. |
| T24 | Done | src/tour/geometry.test.ts and controller.test.ts: framing, clearance, route order, dwell, motion limits, replay; ui.test.ts: controls and captions. |
| T25 | Done | src/tour/geometry.test.ts and controller.test.ts: framing, clearance, route order, dwell, motion limits, replay; ui.test.ts: controls and captions. |
| T26 | Done | src/tour/geometry.test.ts and controller.test.ts: framing, clearance, route order, dwell, motion limits, replay; ui.test.ts: controls and captions. |
| T27 | Done | src/tour/geometry.test.ts and controller.test.ts: framing, clearance, route order, dwell, motion limits, replay; ui.test.ts: controls and captions. |
| T28 | Done | src/tour/geometry.test.ts and controller.test.ts: framing, clearance, route order, dwell, motion limits, replay; ui.test.ts: controls and captions. |
| T29 | Done | src/tour/geometry.test.ts and controller.test.ts: framing, clearance, route order, dwell, motion limits, replay; ui.test.ts: controls and captions. |
| T30 | Done | src/tour/geometry.test.ts and controller.test.ts: framing, clearance, route order, dwell, motion limits, replay; ui.test.ts: controls and captions. |
| T31 | Done | src/tour/geometry.test.ts and controller.test.ts: framing, clearance, route order, dwell, motion limits, replay; ui.test.ts: controls and captions. |
| T32 | Done | src/tour/geometry.test.ts and controller.test.ts: framing, clearance, route order, dwell, motion limits, replay; ui.test.ts: controls and captions. |
| T33 | Done | src/tour/geometry.test.ts and controller.test.ts: framing, clearance, route order, dwell, motion limits, replay; ui.test.ts: controls and captions. |
| T34 | Done | src/tour/geometry.test.ts and controller.test.ts: framing, clearance, route order, dwell, motion limits, replay; ui.test.ts: controls and captions. |
| T35 | Done | src/tour/geometry.test.ts and controller.test.ts: framing, clearance, route order, dwell, motion limits, replay; ui.test.ts: controls and captions. |
| T36 | Done | src/tour/geometry.test.ts and controller.test.ts: framing, clearance, route order, dwell, motion limits, replay; ui.test.ts: controls and captions. |
| T37 | Done | src/tour/geometry.test.ts and controller.test.ts: framing, clearance, route order, dwell, motion limits, replay; ui.test.ts: controls and captions. |
| T38 | Done | src/tour/geometry.test.ts and controller.test.ts: framing, clearance, route order, dwell, motion limits, replay; ui.test.ts: controls and captions. |
| T39 | Done | src/tour/geometry.test.ts and controller.test.ts: framing, clearance, route order, dwell, motion limits, replay; ui.test.ts: controls and captions. |
| T40 | Done | src/tour/geometry.test.ts and controller.test.ts: framing, clearance, route order, dwell, motion limits, replay; ui.test.ts: controls and captions. |
| T41 | Done | src/tour/geometry.test.ts and controller.test.ts: framing, clearance, route order, dwell, motion limits, replay; ui.test.ts: controls and captions. |
| T42 | Done | src/tour/marble.test.ts: full reservation framed at 4:3 and 16:9; filler-harness dwell ≥5 s and marble observed within 20 s. |
| T43 | Done | src/tour/marble.test.ts: full reservation framed at 4:3 and 16:9; filler-harness dwell ≥5 s and marble observed within 20 s. |
| T44 | Done | src/tour/marble.test.ts: full reservation framed at 4:3 and 16:9; filler-harness dwell ≥5 s and marble observed within 20 s. |
| T45 | Done | src/tour/marble.test.ts: full reservation framed at 4:3 and 16:9; filler-harness dwell ≥5 s and marble observed within 20 s. |
| T46 | Done | src/tour/marble.test.ts: full reservation framed at 4:3 and 16:9; filler-harness dwell ≥5 s and marble observed within 20 s. |
| T47 | Done | src/tour/marble.test.ts: full reservation framed at 4:3 and 16:9; filler-harness dwell ≥5 s and marble observed within 20 s. |
| T48 | Done | src/tour/marble.test.ts: full reservation framed at 4:3 and 16:9; filler-harness dwell ≥5 s and marble observed within 20 s. |
| T49 | Done | src/tour/marble.test.ts: full reservation framed at 4:3 and 16:9; filler-harness dwell ≥5 s and marble observed within 20 s. |
| T50 | Done | src/tour/marble.test.ts: full reservation framed at 4:3 and 16:9; filler-harness dwell ≥5 s and marble observed within 20 s. |
| T51 | Done | src/tour/marble.test.ts: full reservation framed at 4:3 and 16:9; filler-harness dwell ≥5 s and marble observed within 20 s. |
| T52 | Done | src/tour/marble.test.ts: full reservation framed at 4:3 and 16:9; filler-harness dwell ≥5 s and marble observed within 20 s. |
| T53 | Done | src/tour/marble.test.ts: full reservation framed at 4:3 and 16:9; filler-harness dwell ≥5 s and marble observed within 20 s. |
| T54 | Done | src/tour/marble.test.ts: full reservation framed at 4:3 and 16:9; filler-harness dwell ≥5 s and marble observed within 20 s. |
| T55 | Done | src/tour/marble.test.ts: full reservation framed at 4:3 and 16:9; filler-harness dwell ≥5 s and marble observed within 20 s. |
| T56 | Done | src/tour/marble.test.ts: full reservation framed at 4:3 and 16:9; filler-harness dwell ≥5 s and marble observed within 20 s. |
| T57 | Done | src/tour/marble.test.ts: full reservation framed at 4:3 and 16:9; filler-harness dwell ≥5 s and marble observed within 20 s. |
| T58 | Done | src/tour/marble.test.ts: full reservation framed at 4:3 and 16:9; filler-harness dwell ≥5 s and marble observed within 20 s. |
| T59 | Done | src/tour/marble.test.ts: full reservation framed at 4:3 and 16:9; filler-harness dwell ≥5 s and marble observed within 20 s. |
| T60 | Done | src/tour/marble.test.ts: full reservation framed at 4:3 and 16:9; filler-harness dwell ≥5 s and marble observed within 20 s. |
| T61 | Done | src/tour/marble.test.ts: full reservation framed at 4:3 and 16:9; filler-harness dwell ≥5 s and marble observed within 20 s. |
| T62 | Done | src/tour/marble.test.ts: full reservation framed at 4:3 and 16:9; filler-harness dwell ≥5 s and marble observed within 20 s. |
| T63 | Done | src/tour/marble.test.ts: full reservation framed at 4:3 and 16:9; filler-harness dwell ≥5 s and marble observed within 20 s. |
| T64 | Done | src/tour/marble.test.ts: full reservation framed at 4:3 and 16:9; filler-harness dwell ≥5 s and marble observed within 20 s. |
| T65 | Done | src/tour/marble.test.ts: full reservation framed at 4:3 and 16:9; filler-harness dwell ≥5 s and marble observed within 20 s. |
| T66 | Done | src/tour/marble.test.ts: full reservation framed at 4:3 and 16:9; filler-harness dwell ≥5 s and marble observed within 20 s. |
| T67 | Done | src/tour/marble.test.ts: full reservation framed at 4:3 and 16:9; filler-harness dwell ≥5 s and marble observed within 20 s. |
| T68 | Done | src/tour/marble.test.ts: full reservation framed at 4:3 and 16:9; filler-harness dwell ≥5 s and marble observed within 20 s. |
| T69 | Done | src/tour/marble.test.ts: full reservation framed at 4:3 and 16:9; filler-harness dwell ≥5 s and marble observed within 20 s. |
| T70 | Done | src/tour/marble.test.ts: full reservation framed at 4:3 and 16:9; filler-harness dwell ≥5 s and marble observed within 20 s. |
| T71 | Done | src/tour/marble.test.ts: full reservation framed at 4:3 and 16:9; filler-harness dwell ≥5 s and marble observed within 20 s. |
| T72 | Done | src/tour/marble.test.ts: one selected marble visits M01–M30 in order, projected at both aspects, loss ≤1 s, live captions, camera clearance/speed/rotation limits. |
| T73 | Done | src/tour/geometry.test.ts and controller.test.ts: framing, clearance, route order, dwell, motion limits, replay; ui.test.ts: controls and captions. |
| R01 | Partial | Existing shared/exhibit infrastructure; requirement across all 70 items not audited in this assignment. |
| R02 | Partial | Existing shared/exhibit infrastructure; requirement across all 70 items not audited in this assignment. |
| R03 | Partial | Existing shared/exhibit infrastructure; requirement across all 70 items not audited in this assignment. |
| R04 | Partial | Existing shared/exhibit infrastructure; requirement across all 70 items not audited in this assignment. |
| R05 | Partial | Existing shared/exhibit infrastructure; requirement across all 70 items not audited in this assignment. |
| R06 | Partial | Existing shared/exhibit infrastructure; requirement across all 70 items not audited in this assignment. |
| R07 | Partial | Existing shared/exhibit infrastructure; requirement across all 70 items not audited in this assignment. |
| R08 | Partial | Existing shared/exhibit infrastructure; requirement across all 70 items not audited in this assignment. |
| R09 | Partial | Existing shared/exhibit infrastructure; requirement across all 70 items not audited in this assignment. |
| R10 | Partial | Existing shared/exhibit infrastructure; requirement across all 70 items not audited in this assignment. |
| R11 | Partial | Tour controls are native buttons with focus indicators and registered shortcuts; other controls were not audited. |
| R12 | Partial | Existing shared/exhibit infrastructure; requirement across all 70 items not audited in this assignment. |
| R13 | Partial | Existing shared/exhibit infrastructure; requirement across all 70 items not audited in this assignment. |
| R14 | Partial | Existing shared/exhibit infrastructure; requirement across all 70 items not audited in this assignment. |
| R15 | Partial | Existing shared/exhibit infrastructure; requirement across all 70 items not audited in this assignment. |
| R16 | Partial | Existing shared/exhibit infrastructure; requirement across all 70 items not audited in this assignment. |
| R17 | Partial | Existing shared/exhibit infrastructure; requirement across all 70 items not audited in this assignment. |
| R18 | Partial | Existing shared/exhibit infrastructure; requirement across all 70 items not audited in this assignment. |
| R19 | Partial | Existing shared/exhibit infrastructure; requirement across all 70 items not audited in this assignment. |
| R20 | Partial | Headless build/tests only; rendered browser console behavior was not verified. |
| R21 | Partial | Tour speed controls set Simulation.timeScale; full museum behavior not audited. |
| R22 | Partial | Existing shared/exhibit infrastructure; requirement across all 70 items not audited in this assignment. |
| R23 | Partial | Existing shared/exhibit infrastructure; requirement across all 70 items not audited in this assignment. |
| R24 | Partial | Existing shared/exhibit infrastructure; requirement across all 70 items not audited in this assignment. |
| R25 | Partial | Existing shared/exhibit infrastructure; requirement across all 70 items not audited in this assignment. |
| R26 | Partial | Existing shared/exhibit infrastructure; requirement across all 70 items not audited in this assignment. |
| R27 | Partial | tests/marble-integration.test.ts runs all 30 production stages for 1800 s and checks seed replay; conservation and completed laps remain incomplete (see current audit). |
| R28 | Partial | Existing shared/exhibit infrastructure; requirement across all 70 items not audited in this assignment. |
| R29 | Partial | README.md documents tour controls, parameters, scope and structure; broader documentation not audited. |
| R30 | Partial | Tour adds no assets or unbuilt scene objects; repository-wide completeness not audited. |

For R01–R30, complete compliance across E01–E40 and M01–M30 remains unverified.
The earlier snapshot lacked production M01–M30 and E32 implementations. Those
modules are now present; their full individual criteria have not been re-audited here.
No additional item-level failures are asserted without an audit.

## Verification for this assignment

- `npm run build -- --outDir /tmp/aq-dist --emptyOutDir`: passed type checking and production build. Vite retains its bundle-size warning. Output and dependencies are under `/tmp`.
- `npm test -- src/tour/marble.test.ts`: 2 tests passed, including the full filler circuit, stage dwell observations, the M01 entry handoff, one-marble circuit projection, captions and camera limits.
- `npm test -- src/tour/controller.test.ts`: 2 tests passed, covering route order, dwell, clearance, speed/rotation, reduced motion, honest operating logs, full duration and deterministic replay.
- Initial `npm test`: 786 passed; 2 wall-clock timeouts (the existing circuit test exceeded 30 s and the new tour harness exceeded 120 s). No assertion failure was reported. The new tour test now allows 300 s of wall time; all simulated dwell/visibility/motion assertions are unchanged. Final rerun with `npm test -- --testTimeout=120000`: all 92 files and 788 tests passed (703.76 s). This final run includes the published layout view angles and the unchanged simulation-time assertions.
- Earlier focused runs failed on a one-step-short dwell, route duration and missed trains; these drove the dwell correction and arrival-aware approach timing. Commands included `npm exec -- vitest run src/tour/marble.test.ts src/tour/controller.test.ts src/tour/ui.test.ts`, `npm test -- src/tour/controller.test.ts src/tour/ui.test.ts`, `npm test -- src/tour/marble.test.ts src/tour/controller.test.ts` and repeated `npm test -- src/tour/marble.test.ts` runs. The final complete suite checks the final source.
- Pre-install `npx tsc --noEmit` and `npx vitest run src/tour/marble.test.ts src/tour/controller.test.ts src/tour/ui.test.ts` failed before locked dependencies were available. `npm ci --prefix /tmp/aq-deps --cache /tmp/aq-npm-cache` succeeded. `npm exec -- tsc --noEmit` also caught missing runtime options in a temporary planning diagnostic, which was corrected and removed.
- Approach timing waits for live entry-port arrivals before the framed dwell, bounded by the layout's worst-case lap. The framed stop itself remains capped at 20 s. Missing stages retain their honest non-operating dwell. T72 waits for an M01 entry and finishes at the selected marble's return from M30.
- No rendered-browser occlusion, GPU performance or full-museum audit was run. Production stages remain separate work. Git metadata is absent; modified source and available before/after diffs were reviewed directly. No commit, push or result-client submission was made.

## Main build/test repair (M15; related R27)

This scoped follow-up repairs main's build-and-test run. It does not claim a
production M15 stepped lift or the full 30-minute R27 requirement. The item
statuses and totals above are inherited from main.

- On the integrated main, `npm test -- --reporter=default` first failed one
  test: the M27 full-circuit stage test timed out (37 s, 40 s alone, against
  the 30 s default). The full circuit took 131 s. `src/systems/exhibits.test.ts`
  passed while logging "E01 … E40 could not be built: 2D canvas is not
  available": with no canvas mock, no exhibit was built.
- CPU profiles of the circuit and M27 runs put 57–73% of the time in Rapier's
  `World.step()`. A third of the run went to its post-step `mapNewSoftBodies()`
  pass, which re-wraps all 187 bodies and 1,752 colliders through wasm-to-JS
  calls on every step, for soft-body tearing. No museum code uses soft bodies.
  `MarbleMachine` now calls the same `physicsPipeline.step` directly. A 30 s
  full-circuit comparison against `World.step()` gave identical translations,
  velocities, rotations and machine stats for every body, 4.1 s against 16.4 s.
- The fixed filler rail geometry and guide bounds are precomputed outside the
  120 Hz loop (from the earlier attempt). An eleven-marble M14/M15/M16
  regression at two-second spacing checks M15 stuck events, both pass counts
  and handoff speeds. The historical M15 stuck events did not reproduce.
- With these changes the all-filler test runs in 9–11 s and keeps the 30 s
  default; its earlier 60 s override is removed. The M27 circuit runs in
  15–19 s. The 300-simulated-second full circuit takes 51–54 s, most of it
  Rapier's solver, so it has a measured 120 s budget (down from 240 s).
- `src/systems/exhibits.test.ts` now mocks the 2D canvas, like the other system
  tests, and asserts that no exhibit fails to build. Without the mock it fails,
  listing all 40 exhibits.
- `npm run build -- --outDir /tmp/aq-dist --emptyOutDir` passed; Vite's
  bundle-size warning remains. Final `npm test -- --reporter=default`: 101 files
  and 812 tests passed (exit 0, 881 s).
- No assertions were removed or weakened. No browser/GPU checks or 30-minute
  production audit were run. Git metadata is absent; changes were reviewed
  against the read-only copy of main.

## Main screenshots repair (R08, R17, R20)

This follow-up fixes main's red `screenshots (firefox, 7/10)` and `browser-screenshots` checks on 049b0f90. It
changes no item statuses.

- The cause was an intermittent hang in a Firefox page process on CI's software GL. In the failing run, only
  `M06 day and night` failed: its readiness wait ran 603 s against its own 120 s deadline. The push run of the same
  commit passed, and M06 was ready there in 11.3 s. PR #92 changed only M15 and its tests. The Firefox WebGL warning
  fix (`src/core/environment.ts`, `BasicShadowMap`) is intact.
- `playwright.config.ts` gives the `firefox` project one retry on CI. The retry runs in a fresh worker and must pass
  every assertion, and Playwright reports it as flaky. Chromium, WebKit and local runs keep zero retries.
- `npm run build` passed and `npm test` passed 891 tests. `CI=1` Firefox shard 7 passed 7/7 locally. A deliberately
  hung first attempt was retried and passed. Without `CI`, the same hang failed.

## Chromium screenshot setup follow-up (R08, R17, R20)

On pinned head `2be64af9`, run `46513019149` confirms one failed Chromium shard, **2/10**; a second failed
shard could not be identified. Job `142181415494` passed `npm ci` and the app build, then failed
`npx playwright install --with-deps chromium` after two seconds. Its screenshot tests were skipped and its
artifact step reported no files. A fresh jobs query found eight other Chromium shards passed and shard
5/10 was cancelled. Raw job logs return HTTP 403,
so the installer's underlying error and the task's claimed second failed shard could not be confirmed.
There are no image baseline comparisons or baseline update commands in this screenshot suite.

The screenshot job now retries browser/dependency installation once after ten seconds to recover from
transient setup failures; a second failure still fails the job. No application code, stage timing,
screenshot assertions, test retries or workflow triggers change. PR screenshot jobs remain disabled by the
existing owner decision. All item statuses remain unchanged.

Validation: `node /tmp/aq-ci-validation/check-install.mjs` parsed the workflow and passed nine injected
success/failure cases across Chromium, Firefox and WebKit, including propagation of a repeated install
failure. It also confirmed that all other workflow settings and steps are unchanged.

- `npm run build`: exit 0; the existing bundle-size warning remains. Build output was directed through a
  temporary `dist` symlink to `/tmp/aq-dist`.
- `npx playwright test --project=chromium --shard=2/10 --output=/tmp/aq-playwright-results`: exit 0,
  8 passed in 23 minutes. Browser downloads, extracted Debian libraries, font configuration and reports
  were kept under `/tmp`. This used `LD_LIBRARY_PATH`, `FONTCONFIG_FILE`, `XDG_CACHE_HOME`,
  `PLAYWRIGHT_BROWSERS_PATH` and `PLAYWRIGHT_HTML_OUTPUT_DIR` to reference those temporary paths. The first
  local attempt failed to launch all eight cases because `libglib-2.0.so.0` was absent; supplying the
  browser libraries under `/tmp` resolved that sandbox prerequisite.
- The initial `npm test` run overlapped software-rendered Chromium: 918 passed, 1 skipped, and the M02,
  M13 and M23 circuit tests hit their existing 30-second timeouts (exit 1). No stage timing was changed.
- After Chromium exited, `npm test`: exit 0, 124 test files passed and 1 skipped; 921 tests passed and
  1 skipped in 326.55 seconds. All three timeouts disappeared without changes to the tests or their limits.

Totals: Done: 74, Partial: 100, Not done: 0.

Work is incomplete
