Retry a hung Firefox screenshot page once on CI (R08, R17, R20; spec section 2).

Main has been red since 049b0f90 (merge of PR #92). The red checks are `screenshots (firefox, 7/10)` and the `browser-screenshots` aggregate, from merge-group run 46468262560. The push run for the same commit (46473844542) passed all 33 jobs. The first merge-group run of PR #92 (46461903586, 8c4c665a) also passed.

Root cause: an intermittent hang in a Firefox page process on the CI runner. It is not a code regression.

- In the failing shard, only `M06 day and night` failed. Its readiness wait (`page.waitForFunction(... ready ..., { timeout: 120_000 })`) ran for 603 s, until the 600 s test timeout. It did not stop at its own 120 s deadline, so Playwright got no answer from the page at all. Worker cleanup then took 30 s. The other six tests in the shard (M03–M05, M07–M09) passed every assertion, including the R20 console check.
- In the passing push run of the same commit, M06 was ready in 11.3 s. The shard passed in 8.5 min.
- PR #92 changed only `src/marble/stages/M15-stepped-lift/index.ts`, its stage test and `docs/PR_FULL_CIRCUIT.md`. The page's first frame runs no simulation steps (its frame time is 0). After that the fixed-step simulation is deterministic, so an app-side hang would repeat at the same simulated time on every page and every run. It does not.
- The Firefox WebGL warning fix from task 743dbec8 (`ClearedPMREMGenerator` in `src/core/environment.ts`, `BasicShadowMap` in `src/core/view.ts`) is intact. No Firefox console warning was reported. PR #92 did not regress it.

Change: on CI only (`process.env.CI`), the `firefox` Playwright project gets one retry. A failed test is rerun once in a fresh worker and browser, and every assertion still has to pass. The HTML report marks a test that needed the retry as flaky. Chromium and WebKit keep zero retries, and local runs keep zero retries for all browsers. Worst case for a shard: one 10-minute hang plus the retry, about 20 minutes, within the job's 45-minute limit.

Validation (in a sandbox copy of main 049b0f90 with this change):

- `npm run build`: passed. Vite's existing bundle-size warning remains.
- `npm test`: 116 files, 891 tests passed.
- `CI=1 xvfb-run -a npx playwright test --project=firefox --shard=7/10`: 7 passed in 4.6 min. On this Debian sandbox Firefox's content sandbox had to be disabled (`MOZ_DISABLE_CONTENT_SANDBOX=1`), because pages crashed at `newPage` without it.
- `npx playwright test --list --reporter=json`: firefox retries resolve to 1 with `CI=1` and to 0 without it. Chromium and WebKit resolve to 0 in both cases.
- Hang reproduction with a throwaway spec (not committed): on its first attempt, the spec blocked the page's main thread on `?stage=M06`. With `CI=1`, that attempt timed out, the retry passed, and the run reported `1 flaky` with exit 0. Without `CI` the same run failed (exit 1).

The Firefox hang itself was not reproduced locally. Shard 7 passed both times it was run, before and after the change. A further 30-second load of M03, M04, M07, M08 and M09 logged no console messages. The CI job log needs admin access, so the evidence is the run's Playwright report artifact. This CI-side cause in Firefox or Mesa is not removed; it is absorbed by the retry.
