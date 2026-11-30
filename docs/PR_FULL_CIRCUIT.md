Release marbles trapped at M15's inlet bend (M15; section 5, R22, R27, R30).

A marble that has waited against the closed inlet gate can settle between the overlapping rod ends at the bend. Lowering the gate leaves that marble trapped. Once the first plate is ready and a marble remains stationary there for 0.2 seconds, the existing gate slides behind it and sweeps it onto the plate over 0.35 seconds. The gate's contact drives the marble, using the same kinematic body as the normal gate cycle. Reset clears the release mechanism's state.

The supplied tree matches main snapshot 736e6c4c1f36fe1315d09894f38a66b02ccd1ac1 before changes. The pipeline optimization, filler regression and canvas mock recorded for a1b2c3d4-0016 are present. Git ancestry is unavailable in this sandbox.

| Marble / report | Root-cause evidence and disposition |
| --- | --- |
| Marble 9, M09 circuit, stuck in M15 at 273.425 s | M09's recorded trace places it at (-2.580, 4.775, -0.375) after hitting the closed inlet gate. An isolated probe reproduced rest at that position with near-zero velocity for ten simulated seconds. The new stopped-marble regression fails with the original gate cycle. The release stroke physically clears that pocket and the regression checks the existing transit and exit-speed limits. |
| Historical M06 marble 1, last traced in M22 | The M06 task records this loss. M06's production module is absent here; this failure did not reproduce on the supplied main. Its cause remains unverified. |
| Historical M24 marble 7 | The assertion array `[7]` identifies marble 7, rather than seven lost marbles. M24's production module is absent here; this report did not reproduce. Its cause remains unverified. |
| Historical M11's seven lost marbles | Individual IDs and a causal trace were not supplied. M11's production module is absent here. These losses did not reproduce, so no per-marble cause is claimed. |
| Historical M26 marble 9 at M14/M27 | M26's production module is absent here. This failure did not reproduce and cannot be attributed to the M15 inlet trap without its failing stage combination. |

Production changes are confined to M15. Two regressions cover release from rest and deterministic Reset during a clearing stroke. Existing assertions and simulation budgets are retained. No stage branch was imported or implemented.

Validation:

- Baseline `npm test`: 116 files, 888 tests passed, including the full circuit.
- `npm test -- src/marble/stages/M15-stepped-lift/stage.test.ts -t 'restarts a marble' --reporter=verbose`: the regression failed with the original gate cycle; the marble remained at (-2.58005, 4.77497, -0.37502).
- Intermediate gate-relocation and downstream geometry experiments failed existing assertions. One intermediate `npm test` returned 888 passed, one failed in the M08 circuit fixture; a trace located its lost marble 4 in M18. Those source experiments were reverted before final validation.

- Final `npm test -- src/marble/stages/M15-stepped-lift/stage.test.ts src/marble/stages/M08-zigzag-ladder/M08.test.ts --reporter=verbose`: 2 files, 13 tests passed, including 200 arrivals across rolling/nonrolling and M16 handoff modes, the stopped-marble release, Reset during the release stroke, and the M08 circuit fixture.
- Final `npm test`: 116 files, 890 tests passed, exit 0 (261.08 s). The full circuit has no lost/stuck marbles or port violations. Every existing stage-local check passes.
- Final `npm run build -- --outDir /tmp/aq-dist --emptyOutDir`: exit 0. Vite's existing bundle-size warning remains.
- Reviewed the source diff against `/aq/main`; only M15, its two added regressions and this description differ. No existing assertion or timeout was weakened or skipped.

Dependencies and build output were moved to `/tmp`; no generated output remains in the worktree. Browser/GPU checks and the 30-minute production run were not run. This is a prepared PR description; no commit, push or remote PR was made. Root-cause coverage for the unreproduced historical stage combinations remains incomplete.
