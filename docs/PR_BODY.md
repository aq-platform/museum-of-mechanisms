Final verification and COMPLETION.md (spec sections 7 and 8; covers R14, R20, R23, R26, R27, R29, R30, T41–T73 and the section 2 performance targets).

Rewrites `COMPLETION.md` from a fresh audit of all 174 items. It has one row per ID with evidence, the exceptions for every cross-cutting requirement, the production marble circuit and tour results, the performance targets, and the totals: 106 Done, 68 Partial, 0 Not done. It ends with "Work is incomplete".

Changes:

- `tests/tour-full.test.ts` (new, in `npm test`) plays T00–T73 headless over the 40 production exhibits and the production marble machine. It checks motion, clearance, order, dwells, operating subjects, the closing card and the console (R20, headless part). It reports marble observations and the tour length.
- Tour fix (T41, T42–T71, T72): over the production circuit, which loses 9 of 12 marbles, the tour never finished. Now, once one wait has lasted a whole worst-case lap, later stops stop holding for arrivals. The T72 follow shot ends after 5 minutes. The new test in `src/tour/controller.test.ts` fails without the fix.
- `tests/offscreen.test.ts` (new, R23): all 40 real exhibits run out of view and match an always-visible copy.
- R20: browser checks for free roam and 5 minutes of the guided tour (`tests/browser/smoke.spec.ts`).
- R29: `README.md` now covers the run commands, controls, URL parameters, the hook and the code structure.
- R30/R14:
  - removed the M08 TODO marker and the dead `about.summary.*` fallback (31 duplicated keys per language);
  - the page title and `lang` follow the language;
  - the conformance test asserts that all 40 exhibits are present;
  - the strings test asserts all 70 item files.

The 30-minute production run (R27) shows 9 lost marbles: 6 at M30, and one each at M19, M22 and M28. The circuit stalls after 900 s. These are reported, not failed (PR #93), and `tests/circuit.test.ts` stays skipped.

Validation:

- `npm run build`: exit 0.
- `npm test`: 1021 passed and 2 skipped, in 1037 s.
- Chromium, Playwright: load, hook, free roam and the tour for 5 minutes, all passed.

🤖 Generated with [Claude Code](https://claude.com/claude-code)
