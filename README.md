# The Museum of Mechanisms

A walkable 3D museum of 40 working mechanical exhibits arranged around a
30-stage marble machine, with an automatic guided tour. TypeScript, Three.js
and Vite; every mechanism is simulated, and every asset is procedural.

The full requirements are in [docs/SPEC.md](docs/SPEC.md).

```sh
npm install && npm run dev   # http://localhost:5173
npm run build                # static dist/
npm test                     # unit tests
```

The guided tour covers **T00–T73**: the directory, every exhibit in order,
a mezzanine half-circle, all 30 stage views, a marble follow shot, and the finale.
T41 reaches the M01 view before synchronizing T42 with a marble entry.
Approaches wait for an arrival near the stage entry before starting the framed
dwell; the approach stops waiting after one worst-case lap if arrivals cease.
Stage views dwell at least five seconds and wait up to twenty seconds for a
marble in frame.
T72 selects the next marble entering M01 and tracks it until it returns from
M30, updating the caption at each stage. Cameras stay outside the reserved
machine volume. The stage/follow behavior is tested with the headless filler
circuit; production stages still require their own implementations.

Start from **Guided tour** in the menu or beside the lobby directory, or load
`?tour=1&seed=42`. Add `&record=1` to retain only captions. Space pauses or
resumes; Left/Right selects the previous/next stop; 1/2/4 sets the
global simulation speed; Escape hands the current view to free roam. Controls
also work with Tab and native button activation. Reduced-motion preferences
replace exhibit and overview orbits with static views. Missing, paused or
failed exhibits and stages retain their full dwell with a **Not operating** caption.
The final card reports operating exhibit and stage counts, and
`window.__museum.tour.log` records dwell timestamps in simulated seconds and
whether each subject operated for the whole dwell.

`src/tour/` contains the camera geometry, deterministic clearance-aware planner,
fixed-step controller and accessible UI. Headless tests check both viewport
ratios, size limits, route clearance, motion limits, timing and replay. The
planner pads dwells to approximately 18 minutes at 1×. Tour presentation runs
on the simulation clock; other modes retain their existing presentation timing.
