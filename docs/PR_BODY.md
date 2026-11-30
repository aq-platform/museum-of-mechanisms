Fix `browser-smoke` readiness waits (R18, R20; spec section 2).

The production app reaches `window.__museum.ready` after its first complete frame. On a software WebGL runner, initial shader compilation can exceed the smoke test's five-second deadline even when boot succeeds without console errors. Allow up to 120 seconds for that condition and wait for animation frames instead of fixed delays. Keep console warnings, errors and uncaught exceptions as failures.

Run the same Chromium app, exhibit, stage, tour and inspection-hook checks on main, pull requests and merge groups. Preserve the full main-only three-browser suite and screenshot artifacts in the separate `browser-screenshots` job.

The exact required status check name is **`browser-smoke`**, from the `browser-smoke` job's explicit `name` in `.github/workflows/ci.yml` (workflow `ci`). After this change is green on main and the PR, the owner should require `browser-smoke` alongside `build and test`. Branch protection is an owner action; this patch does not change it.

Validation:

- The original five-second readiness check timed out in all five Chromium boot cases. A diagnostic against the production build reached ready in 49.5 seconds without console errors or warnings.
- `npm run build` passed (with the existing bundle-size warning).
- `npm test -- --cache=false`: 741 passed, one failed because `tests/circuit.test.ts` exceeded its existing 30-second limit. `npm test -- tests/circuit.test.ts --maxWorkers=1 --cache=false` reproduced that timeout; the test was left unchanged.
- `npm test -- src/core/loading-screen.test.ts --maxWorkers=1 --cache=false --reporter=verbose`: four passed.
- `PLAYWRIGHT_BROWSERS_PATH=/tmp/aq-playwright npx playwright test --project=chromium --grep "loads clean|hook shape"`: all five passed in 5.7 minutes, exit 0. An intermediate run started before the build finished timed out in the first case; this clean run started after the build and diagnostics had exited.
- Workflow YAML parsing and assertions confirmed identical boot checks for main, PRs and merge groups, retained main screenshot coverage, and the check name above.

GitHub runs on main and the PR must be confirmed before enabling the required check. This sandbox has no Git metadata or remote PR access, so this is a prepared PR body. The full three-browser screenshot suite was not run: browser dependency installation could not finish due to sandbox user/ownership restrictions, and a Firefox diagnostic crashed before opening a page. The existing screenshot day/night selector also does not match the building's toggle button; that separate issue is unchanged.
