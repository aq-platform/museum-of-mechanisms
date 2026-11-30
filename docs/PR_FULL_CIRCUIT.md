Release marbles trapped at M15's inlet bend (M15; section 5, R22, R27, R30).

A marble that has waited against the closed inlet gate can settle between the overlapping rod ends at the bend. Lowering the gate leaves that marble trapped. Once the first plate is ready and a marble remains stationary there for 0.2 seconds, the existing gate slides behind it and sweeps it onto the plate over 0.35 seconds. The gate's contact drives the marble, using the same kinematic body as the normal gate cycle. Reset clears the release mechanism's state.

AQ supplied retained task snapshot 1d4ea1573bfaa1b8b44e1d10db52b497add559a8 without integrating current main. There is no Git metadata in this sandbox, so main ancestry and inclusion of a1b2c3d4-0016 cannot be confirmed. Its recorded changes are present in the source: the direct Rapier pipeline step in `src/marble/machine.ts`, precomputed filler segments in `tests/fixtures/filler.ts`, the eleven-marble regression in `tests/filler.test.ts`, the 120-second full-circuit budget, and the canvas mock plus no-build-error assertion in `src/systems/exhibits.test.ts`.

| Marble / report | Root-cause evidence and disposition |
| --- | --- |
| Marble 9, M09 circuit, stuck in M15 at 273.425 s | M09's recorded trace places it at (-2.580, 4.775, -0.375) after hitting the closed inlet gate. Marbles 8 and 9 arrived about 1.5 seconds apart, leaving the first plate busy when marble 9 reached the gate. The overlapping capsule ends at the inlet bend form a pocket that holds the stopped marble even after the gate lowers. This is an M15 geometry/gate fault exposed by arrival timing, rather than a sleeping body or an M09 port-speed violation. The release stroke physically clears that pocket. |
| Historical M06 marble 1, last traced in M22 | The M06 task records this loss. M06's production module is absent here; this failure did not reproduce on the retained tree. Its cause remains unverified. |
| Historical M24 marble 7 | The assertion array `[7]` identifies marble 7, rather than seven lost marbles. M24's production module is absent here; this report did not reproduce. Its cause remains unverified. A separate M24 attempt traced marble 2's departure to the M23 filler; that does not establish the cause of marble 7's loss. |
| Historical M11's seven lost marbles | Individual IDs and a causal trace were not supplied. M11's production module is absent here. These losses did not reproduce, so no per-marble cause is claimed. |
| Historical M26 marble 9 at M14/M27 | M26's production module is absent here. This failure did not reproduce and cannot be attributed to the M15 inlet trap without its failing stage combination. |

The retained production fix is confined to M15. Regressions cover release from rest with the first plate ready or busy and deterministic Reset during a clearing stroke. The busy-plate case physically lifts marble 8 first, checks that the gate holds marble 9 while that plate is raised, and requires marble 9 to exit within the unchanged seven-second budget. Both stopped-marble cases check containment before exit, exit position, forward direction and the existing 0.3–0.8 m/s speed limits. Existing assertions and simulation budgets are retained. No stage branch was imported or implemented.

Historical evidence was re-read with `aq comment list --task <id> --limit 100 --json` for M09 (`3d32af8a-d885-5843-983f-8b999cce94df`), M24 (`8527042f-4af5-517c-8d47-ba11b652cb74`), M11 (`7fb027f8-481c-5698-81a4-0065460e53ab`) and the original fix (`a1b2c3d4-0016-4a00-8000-000000000016`). These are historical observations, not reproductions on this retained tree. In particular, the M11 records report seven losses without IDs or a causal trace. No cause is inferred from the M11 accumulator's batching behavior alone.

Validation:

- Baseline `npm test` on the retained implementation: 116 files, 890 tests passed, exit 0 (311.41 s), including the full circuit.
- `npm test -- src/marble/stages/M15-stepped-lift/stage.test.ts -t 'restarts a marble' --reporter=verbose`: both ready/busy cases passed. The seven other tests were excluded by this focused selection and are included in the full-suite run.
- Negative control with the release trigger temporarily disabled (`inletStall >= Infinity`): the same focused command exited 1 with both cases failing to exit. At seven seconds marble 9 remained at approximately (-2.58005, 4.77497, -0.37502), with speed below 0.00001 m/s. The production source was restored in a `finally` block; `cmp /tmp/aq-M15-index-before.ts src/marble/stages/M15-stepped-lift/index.ts` exited 0.
- The first version of the new containment assertion failed at a valid exit crossing just beyond x = -3. It was corrected to apply before exit; exit crossings are checked against the port position and speed limits.
- Final `npm test`: 116 files, 891 tests passed, exit 0 (309.27 s). This includes the unchanged full-circuit assertions for no lost or stuck marbles, no port violations, all stage pass counts and completed laps, plus every available stage-local test.
- Final `npm run build -- --outDir /tmp/aq-dist --emptyOutDir`: exit 0. Vite's existing bundle-size warning remains.

Diff review uses saved copies of the supplied files because Git and a main checkout are unavailable. This attempt changes only the M15 regression and this PR draft; the retained M15 production fix is unchanged. No existing assertion or timeout was weakened or skipped.

Dependencies, caches and build output are under `/tmp`. Browser/GPU checks and the 30-minute production run were not run. This is a prepared PR description; no commit, push or remote PR was made. Root-cause coverage for the unreproduced historical stage combinations remains incomplete, and passing this retained tree does not verify current main or the absent production modules M06, M09, M11, M24 and M26.
