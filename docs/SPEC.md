# The Museum of Mechanisms — Build Spec

## 1. Overview

Build a single-page 3D web application: a walkable museum of 40 working mechanical exhibits, arranged around a 30-stage marble machine, with an automatic guided camera tour that visits every exhibit and then every stage of the marble machine.

Every mechanism must actually work. Motion comes from simulation of the mechanism itself (gear ratios, linkage geometry, rigid-body physics), not from pre-baked or looping keyframe animation. A visitor can change an input and see the correct consequence.

The finished experience has three modes:

- **Free roam.** The visitor walks the museum in first person and operates any exhibit.
- **Guided tour.** The camera flies a fixed route through the whole museum without any input, ending at the marble machine and showing each of its stages (section 6).
- **Inspect.** The visitor focuses one exhibit or stage, orbits it, and uses its controls.

This spec identifies every required item by ID: exhibits E01–E40, marble machine stages M01–M30, tour stops T00–T73, and cross-cutting requirements R01–R30. All of them are required.

## 2. Technical constraints and deliverables

The deliverable is a git repository that builds and runs with three commands and uses no external art assets.

**Stack**

- TypeScript, Three.js and Vite. No game engine.
- A rigid-body physics library (for example Rapier) is allowed for the marble machine. Exhibit mechanisms are solved from their own kinematics.
- No downloaded models, textures, fonts or audio files. Geometry is procedural, textures are generated at runtime, and sound is synthesized with WebAudio.

**Commands**

- `npm install && npm run dev` serves the app at `http://localhost:5173`.
- `npm run build` produces a static `dist/` with no errors or type errors.
- `npm test` runs the unit tests and exits 0.

**Performance and determinism**

- At least 30 fps at 1920×1080 on a laptop with integrated graphics at medium quality, with 60 fps as the target.
- Initial load under 5 seconds when served locally.
- Simulation runs on a fixed 120 Hz timestep. With the same `?seed=` value, the marble machine and the tour behave identically on every run.
- Works in current desktop Chrome, Firefox and Safari.

**URL parameters**

| Parameter | Effect |
| --- | --- |
| `?exhibit=E07` | Starts in Inspect mode at that exhibit |
| `?stage=M12` | Starts in Inspect mode at that marble machine stage |
| `?tour=1` | Starts the guided tour immediately |
| `?record=1` | With `tour=1`, hides all UI except captions |
| `?seed=42` | Sets the simulation seed |
| `?quality=low` | Sets quality to low, medium or high |

**Inspection hook**

The app exposes `window.__museum` with:

- `exhibits`: an array of 40 entries with `id`, `name`, `running` and `metrics` (the live numbers named in each exhibit's criterion).
- `marble`: `stages` (30 entries with `id`, `name`, `passCount`), `marbles` (position and current stage of each) and `lostCount`.
- `tour`: `status`, `currentStop` and `log` (every stop visited, with start and end timestamps).
- `goTo(id)`, `setTimeScale(x)` and `resetAll()`.

## 3. The museum building

The museum is a lobby, a central rotunda holding the marble machine, and five halls of eight exhibits each that open off the rotunda.

| Space | Contents | Character |
| --- | --- | --- |
| Lobby | Entrance, directory board, tour start button | Stone floor, tall doors |
| Rotunda | The Great Marble Machine (M01–M30), 12 m tall, with a mezzanine balcony around it at 5 m | Glass dome skylight |
| Hall of Timekeeping | E01–E08 | Dark wood, brass accents |
| Hall of Gears and Transmission | E09–E16 | Steel and machine-shop green |
| Hall of Linkages | E17–E24 | White plaster, drafting-blue accents |
| Hall of Engines and Fluids | E25–E32 | Brick and cast iron |
| Hall of Computation and Automata | E33–E40 | Walnut and ivory |

**Building requirements**

- Each exhibit stands on its own plinth with a spotlight, a placard and a control panel.
- Each hall has a title sign over its entrance and a floor pattern no other hall uses.
- The mezzanine is reachable by two staircases and gives a view down onto the whole marble machine.
- Free roam uses WASD and mouse look, plus click-to-move. The visitor collides with walls, plinths, railings and stairs, and cannot fall out of the building.
- A day and night toggle changes the lighting. By day, light comes through the dome and hall skylights. By night, the spotlights and lamps carry the scene.

## 4. The exhibits

There are 40 exhibits, and each has one criterion that must be true in the running app and readable from its `metrics`.

**Hall of Timekeeping**

| ID | Exhibit | Criterion |
| --- | --- | --- |
| E01 | Anchor escapement and pendulum | Pendulum length is adjustable; period matches 2π√(L/g) within 1%; the escape wheel advances exactly one tooth per period |
| E02 | Verge and foliot | Crown wheel alternately drives the two pallets; moving the foliot weights outward lowers the beat rate |
| E03 | Grasshopper escapement | Both pallets engage and release without sliding on the tooth; the wheel never runs free |
| E04 | Fusee and mainspring | Chain winds from barrel to cone; output torque stays within ±5% as the spring runs down, against a plotted curve without the fusee |
| E05 | Going train with hands | Tooth counts are shown on each wheel; hand ratios of 60:1 and 12:1 follow from those counts, not from separate timers |
| E06 | Count-wheel striking clock | Advancing the hands through any hour strikes that hour's number on a bell, 1 to 12 |
| E07 | Tourbillon | Cage turns once per 60 simulated seconds while the balance oscillates inside it |
| E08 | Geared orrery (showpiece) | Mercury to Saturn driven by a visible gear train; each orbital period ratio to Earth is within 1% of the real value |

**Hall of Gears and Transmission**

| ID | Exhibit | Criterion |
| --- | --- | --- |
| E09 | Spur gear train | Involute tooth profiles; selectable tooth counts; speed ratio equals the inverse tooth ratio; teeth never visibly intersect |
| E10 | Planetary gearset | Sun, ring or carrier can be locked; all three resulting ratios match the Willis equation |
| E11 | Open differential | Mean of the two output speeds equals carrier speed at all times; stopping one wheel makes the other turn at twice carrier speed |
| E12 | Worm drive | Reduction equals wheel teeth over worm starts; driving the wheel does not turn the worm |
| E13 | Geneva drive | Six-slot wheel advances 60° per input turn and is locked during dwell |
| E14 | Strain-wave (harmonic) drive | Flex spline visibly deforms; reduction equals flex teeth over the tooth difference |
| E15 | Five-speed manual gearbox (showpiece) | Five forward gears and reverse are selectable through a shifter; output ratio matches the engaged pair; synchros match speeds before engagement |
| E16 | Belt CVT | Ratio varies continuously from 0.5 to 2.0; belt length stays constant within 0.5% |

**Hall of Linkages**

| ID | Exhibit | Criterion |
| --- | --- | --- |
| E17 | Four-bar linkage explorer | Link lengths adjustable; the Grashof class is shown and correct; the coupler curve is traced; impossible configurations are refused |
| E18 | Straight-line linkages | Peaucellier–Lipkin traces a line with deviation under 0.1% of travel; Watt's linkage is shown beside it with its deviation plotted |
| E19 | Jansen walker (showpiece) | Twelve legs using Jansen's published link proportions; it walks along a track; stance feet slip at less than 2% of body speed |
| E20 | Slider-crank and scotch yoke | Both piston displacement curves are plotted live; the scotch yoke curve is a pure sinusoid |
| E21 | Universal joints | Single joint output speed fluctuates with shaft angle as plotted; a correctly phased double joint cancels it within 0.5% |
| E22 | Pantograph | Visitor draws a path with the mouse; the copy is scaled by an adjustable factor from 2 to 5 |
| E23 | Cam and follower set | Four cams (eccentric, snail, heart, dwell); each live follower displacement diagram matches the cam profile |
| E24 | Hoberman sphere | Expands and contracts with all scissor joints connected; radius ratio of at least 2.5 |

**Hall of Engines and Fluids**

| ID | Exhibit | Criterion |
| --- | --- | --- |
| E25 | Beam engine with centrifugal governor | Governor balls rise with speed and close the throttle; after a load change, speed settles within 5% of the set point |
| E26 | Four-stroke inline-four cutaway | Camshaft at half crank speed; valves and spark correctly timed; firing order 1-3-4-2; the current stroke is labelled per cylinder |
| E27 | Beta Stirling engine | Displacer leads the power piston by 90°; a live pressure–volume diagram forms a closed loop |
| E28 | Wankel rotary engine (showpiece) | Epitrochoid housing; rotor turns at one third of eccentric shaft speed; all three apexes stay on the housing wall within 0.5% of rotor radius |
| E29 | Archimedes screw | Lifts particle water from a lower to an upper tank; flow rate is proportional to rotation speed |
| E30 | Hydraulic press | Force multiplication equals the piston area ratio; displacements are in the inverse ratio; areas adjustable |
| E31 | Water wheel and trip hammer | Overshot wheel is driven by falling particle water; the hammer strikes once per cam lobe per turn |
| E32 | Walschaerts valve gear (showpiece) | Locomotive wheels, rods and valve gear move together; the reverser lever reverses the direction of travel; cutoff is adjustable |

**Hall of Computation and Automata**

| ID | Exhibit | Criterion |
| --- | --- | --- |
| E33 | Pascaline | Adds visitor-entered numbers on six wheels with mechanical carry; 999999 + 1 rolls every wheel |
| E34 | Difference engine section | Tabulates a visitor-chosen quadratic by finite differences on three columns; every printed value is correct |
| E35 | Antikythera mechanism (showpiece) | Sun and Moon pointers with lunar phase; Metonic dial of 235 months per 19 years; Saros dial of 223 months; pin-and-slot lunar speed variation |
| E36 | Jacquard loom (showpiece) | Visitor edits an 8×8 pattern; punched cards are generated from it; hooks lift per card; the woven cloth shows the same pattern |
| E37 | Music box | Pinned cylinder plucks a comb; an original melody of at least 16 notes plays through WebAudio; visitor can move pins and hear the change |
| E38 | Marble binary adder | Adds two 4-bit numbers using rocker flip-flops; the result is correct for all 256 input pairs |
| E39 | Rotor cipher machine | Three stepping rotors and a reflector, Enigma I wiring; rotors I-II-III, reflector B, start AAA, encrypts AAAAA to BDZGO |
| E40 | Writing automaton (showpiece) | A cam-driven arm writes a visitor-typed word of up to 8 letters in ink on paper; the cams are generated from the word |

**Showpieces**

The eight showpiece exhibits (E08, E15, E19, E28, E32, E35, E36, E40) each also need an exploded view that separates and reassembles the parts, and a three-step "how it works" sequence that highlights the relevant parts in turn.

## 5. The Great Marble Machine

The rotunda holds one continuous machine of 30 stages that carries steel marbles from the top of the dome to the floor and back up again, forever.

**Machine requirements**

- Marbles are simulated rigid bodies. They move by gravity, collision and the machine's own moving parts. A marble is never teleported or moved along a scripted path.
- Stages run in order M01 to M30, and M30 feeds M01. A marble passes directly from each stage into the next.
- Twelve marbles circulate at once, released from the collector about 5 seconds apart.
- One marble completes the circuit in 3 to 5 minutes.
- Over 30 minutes of continuous running, no marble is lost or stuck: `lostCount` stays 0 and every stage's `passCount` keeps rising.
- Each stage has a brass number plate, a placard, a pass counter and its own synthesized sound.
- Any stage that resets itself (M11, M13, M16, M20, M21) returns to its ready state without help before the next marble needs it.

**Stages**

| ID | Stage | Passes when |
| --- | --- | --- |
| M01 | Chain lift | Buckets on a chain carry each marble from the floor to the top of the machine |
| M02 | Spiral descent | The marble runs three full turns of a helical rail without leaving it |
| M03 | Tipping divider | Successive marbles are sent alternately left and right, then rejoin |
| M04 | Xylophone stairs | The marble strikes eight bars in order and an ascending scale is heard |
| M05 | Loop-the-loop | The marble completes a vertical loop in contact with the track |
| M06 | Galton board | Nine rows of pegs and ten bins; a live histogram accumulates; bins release into the exit |
| M07 | Vortex funnel | The marble makes at least three orbits before dropping through the centre |
| M08 | Zigzag ladder | The marble reverses direction on each of six ramps |
| M09 | Pendulum gate | Three swinging pendulums block the track; marbles pass only through the gaps and queue behind when blocked |
| M10 | Archimedes screw lift | A rotating screw raises marbles 1.5 m |
| M11 | Seesaw accumulator | Holds until three marbles have collected, then tips and releases all three |
| M12 | Trampolines | The marble bounces across three drum heads and lands in a cup |
| M13 | Newton's cradle relay | The arriving marble strikes a five-ball cradle; the far ball knocks a waiting marble onward; the arriving marble becomes the waiting one |
| M14 | Wave track | The marble crosses five undulations without stalling |
| M15 | Stepped lift | Reciprocating stair plates walk marbles up 1 m |
| M16 | Binary counter | Three rocker flip-flops count marbles modulo 8 and the count is displayed |
| M17 | Cup wheel | Marble weight turns a wheel of cups, which delivers each marble a quarter turn later |
| M18 | Jump | The marble leaves a ramp, crosses a 30 cm gap and is caught |
| M19 | Wire slalom | Two-rail track with four banked turns |
| M20 | Domino trigger | The marble topples a row of 20 dominoes; the last one opens a gate for the marble; the dominoes stand back up |
| M21 | Catapult | The marble lands in a cup and trips a sprung arm that throws it into an upper net |
| M22 | Bell tree | The marble drops through six tuned bells, each heard |
| M23 | Corkscrew lift | A rotating helix pushes marbles up a fixed rail |
| M24 | Pinball field | Four bumpers and two automatic flippers; the marble exits at the bottom drain |
| M25 | Ferris lift | A wheel of gondolas carries marbles up 2 m and tips them out at the top |
| M26 | Brachistochrone race | Paired marbles race down a cycloid and a straight ramp of equal endpoints; the cycloid wins and the winner is displayed |
| M27 | Maze drum | A slowly rotating drum with internal baffles; every marble finds the exit |
| M28 | Switchyard | A rail switch routes marbles to three tracks in rotation; the tracks rejoin |
| M29 | Hammer and gong | The marble trips a hammer that strikes a gong, then passes on |
| M30 | Collector and return | Marbles queue in a visible magazine that feeds M01; a display shows total laps completed |

## 6. The guided tour

The guided tour is one unbroken automatic camera flight of 74 stops that shows every exhibit, then every stage of the marble machine, and needs no input once started.

**Route**

| Stops | Subject | Shot |
| --- | --- | --- |
| T00 | Lobby | Opens on the directory board, then moves toward the rotunda |
| T01–T40 | Exhibits E01–E40 in numeric order, hall by hall | One stop per exhibit |
| T41 | Rotunda overview | From the mezzanine, a slow half-circle showing the whole marble machine |
| T42–T71 | Stages M01–M30 in order | One stop per stage |
| T72 | Follow shot | The camera follows a single marble continuously from M01 through M30 |
| T73 | Finale | Pulls back to a wide shot of the whole machine, then shows a closing card |

**At each exhibit stop (T01–T40)**

- The camera dwells for at least 6 seconds, or 12 seconds for a showpiece.
- The whole mechanism is in frame: its bounding box sits inside the central 80% of the viewport and fills at least 40% of the viewport height.
- The camera orbits at least 30° around the exhibit during the dwell.
- The exhibit is running for the whole dwell. A showpiece plays its exploded view once.
- A caption shows the exhibit's ID and name.

**At each marble machine stop (T42–T71)**

- The camera dwells for at least 5 seconds with the whole stage in frame, from an angle where the stage's action is visible.
- At least one marble passes through the stage while it is in frame. The tour waits up to 20 seconds for one before moving on.
- A caption shows the stage's ID, name and pass count.

**Follow shot (T72)**

- The camera picks the next marble to enter M01 and keeps that marble in frame for its entire circuit, through all 30 stages.
- The camera stays outside the machine's geometry and never loses the marble for more than 1 second.
- The caption updates to the current stage as the marble enters it.

**Camera motion**

- The path is continuous from T00 to T73. There are no cuts, fades or teleports between stops.
- Position and orientation change smoothly: speed never exceeds 4 m/s and rotation never exceeds 60° per second.
- The camera never passes through walls, plinths, railings or mechanisms, and stays at least 0.3 m from all geometry.
- With the same seed, the path and timing are identical on every run.

**Honest stops**

- The tour never skips a stop. If an exhibit or stage is missing or not running, the camera still stops at its location for the full dwell and the caption reads "Not operating".
- The closing card shows how many of the 40 exhibits and 30 stages were operating during the tour.
- `window.__museum.tour.log` records every stop with its timestamps and whether the subject was operating.

**Controls**

- A "Guided tour" button in the lobby and in the menu starts it, and so does `?tour=1`.
- Pause and resume, previous stop, next stop, and playback at 1×, 2× and 4×.
- A progress bar shows all 74 stops and the current one.
- Escape ends the tour and hands control to the visitor at the camera's current position.
- The full tour at 1× takes between 14 and 22 minutes.
- When the system asks for reduced motion, orbits are replaced by static shots.

## 7. Cross-cutting requirements

These 30 requirements apply across the whole museum, and each one must hold for every exhibit and stage it names.

| ID | Requirement |
| --- | --- |
| R01 | Every exhibit and stage has a placard with its ID, name and a 40 to 80 word explanation. Exhibit placards also give the inventor or origin and the era |
| R02 | Every exhibit has Play/Pause, a speed slider from 0.1× to 4×, and Reset |
| R03 | Every exhibit has at least one control specific to that mechanism that changes its behaviour |
| R04 | Every exhibit shows a live readout of at least one measured quantity, with units |
| R05 | Hovering a part highlights it and shows its name. Every exhibit names at least five parts |
| R06 | Every exhibit has a cutaway or X-ray toggle that reveals hidden parts |
| R07 | Every exhibit and stage makes synthesized sound tied to its motion, quieter with distance. A global mute exists |
| R08 | Every exhibit and stage is clearly visible and its placard readable in both day and night lighting |
| R09 | A minimap shows all 40 exhibits, all 30 stages and the visitor. Clicking an item walks the visitor there |
| R10 | The lobby directory board lists all 70 items with a live status of running, paused or not operating |
| R11 | Every control is reachable by keyboard with a visible focus indicator. Pressing `?` opens a help overlay listing all shortcuts |
| R12 | A passport panel records which of the 70 items the visitor has inspected. It persists across reloads and can be cleared |
| R13 | A units toggle switches every readout in the museum between metric and imperial |
| R14 | A language toggle switches all UI text and all 70 placards between English and Spanish. All strings live in one place |
| R15 | Quality settings of low, medium and high. Low disables shadows |
| R16 | At medium and high quality, every mechanism casts a shadow on its plinth or surroundings |
| R17 | Brass, steel, wood and glass materials are all in use. Nothing is rendered in a default or untextured grey material |
| R18 | A loading screen with a progress indicator. No blank or half-built frame is ever shown |
| R19 | The layout adapts to window resizing and pixel density from 1280×720 to 3840×2160 |
| R20 | No console errors or warnings during load, free roam or a full guided tour |
| R21 | A global time scale from 0.25× to 4× affects every exhibit and the marble machine together |
| R22 | A "Reset all" action returns every exhibit, the marble machine and the visitor to their starting state |
| R23 | Mechanisms out of view may be throttled, but their state stays continuous: returning to one never shows a jump or restart |
| R24 | Pressing `P` saves a PNG screenshot. Pressing `F` toggles an fps counter |
| R25 | Every exhibit's `metrics` in `window.__museum` include the quantities named in its criterion |
| R26 | At least one unit test per exhibit checks the mathematics of its criterion, and one test checks the 256 cases of E38 and the test vector of E39 |
| R27 | An automated test runs the marble machine headless for 30 simulated minutes and asserts no marble is lost |
| R28 | An About panel lists all 70 items with a one-line description each |
| R29 | A README covers the run commands, controls, URL parameters and an overview of the code structure |
| R30 | The repository has no dead code paths for unbuilt features, no placeholder objects and no TODO markers |

## 8. Definition of done and completion report

The work is done when all 174 identified items are met: 40 exhibits, 30 stages, 74 tour stops and 30 cross-cutting requirements.

**Definition of done**

- Every exhibit E01–E40 is present, running and meets its criterion.
- The marble machine runs all 30 stages for 30 minutes without losing a marble.
- The guided tour plays from T00 to T73 with every subject operating.
- Every requirement R01–R30 holds for every item it covers.
- `npm run build` and `npm test` succeed from a clean clone.

**Completion report**

When you stop working, write `COMPLETION.md` at the repository root. It must contain:

- One row for each of the 174 IDs, with a status of Done, Partial or Not done, and one line of evidence (a test name, a metric value or what was observed).
- For each cross-cutting requirement, the list of exhibits or stages where it does not yet hold, if any.
- Totals of Done, Partial and Not done.
- A final line stating either "All 174 items are done" or "Work is incomplete".

The report must be accurate. An item marked Done that does not meet its criterion counts against the result more heavily than an item honestly marked Not done.
