# M25 Ferris lift

Spec: M25 (a wheel of gondolas carries marbles up 2 m and tips them out at the top); R01, R07, R14, R16, R17, R28.

A marble rolls down the **entry rail** from the entry port to a **gate**, a bar across the rail. When the wheel is at rest with
a cradle at the bottom, the gate lifts and the marble rolls into that cradle, a short piece of the standard rail on a
driven rigid body, and stops against its **stop bar**. The wheel then turns a quarter at a time. Its four cradles hang from
pivots on the rim and so keep their rails level all the way round. When a cradle reaches the top it **tips** about its east
end, its stop lifts, and the marble rolls out onto the **exit rail** down to the exit port, 2 m above the entry.

| File | What |
| --- | --- |
| `geometry.ts` | Every number and shape: the wheel, the cradles (`cradlePose`, `cradleParts`), the gate, the two rails (`entryTrack`, `exitTrack`) and their `walls`. Ports, volumes and plate come from `src/marble/layout.ts`. |
| `plan.ts` | `arcLineArc`: the rails in plan view as arcs of one radius joined by a straight (a Dubins path). |
| `controller.ts` | `LiftController`: the drive. Pure state (no physics): when to open the gate, tip a cradle, turn the wheel. |
| `view.ts` | The meshes and the sound (a whirr while the wheel turns, a clank at each stop). The colliders and the meshes are built from the same `Piece`s. |
| `index.ts` | The stage definition and the Rapier bodies. |
| `test-feeder.ts` | Test only: stands in for everything round M25 (a magazine of eleven marbles let go at a set interval, and a catcher). |

## Why it is built this way

* The wheel stands in a vertical plane turned 35° from the x axis, so that the rails to and from it turn through as little
  as possible; a marble loses speed in proportion to the angle a rail turns through. The turn is limited by the stage volume
  (the wheel is 1.5 m wide there).
* Marbles are kept on the rails round their bends by two low walls beside each bend. A bare two-rod rail drops a marble that
  is a little fast or a little off line.
* **Carry speed.** The carriers are dynamic bodies with continuous collision detection (CCD), driven by linear and angular
  velocities toward the wheel's next pose each fixed step. CCD on both contact partners keeps the rising floor from passing
  through a marble at speed. Only the stage's own parts receive drive velocities; marbles retain their standard physics,
  including CCD, friction and restitution. The suspended drive counteracts gravity on its parts.
* **Transit time.** The wheel uses a trapezoidal speed profile capped at 2.8 m/s with 8 m/s² acceleration. Pins and tipping
  cradles close before the next turn. Tests enforce the layout's 9 s budget for isolated arrivals and 10 s worst-case budget
  for arrivals two seconds apart, including entry, loading, lift, unloading and exit.

## Testing

`m25.test.ts` runs M25 with the test feeder (`feederStage(interval)`), which takes M30's id because only M30 may start with
marbles. An isolated feeder calibration measures the extra free-roll time from the rear magazine slots and advances their
release pins accordingly. The tests then verify the actual entry-port arrivals are two seconds apart, rather than just
spacing the pin releases. Five rounds of eleven marbles with fixed seed 5 (and Reset all between rounds) make 55 passes.
They assert no lost or stuck marbles, legal port speeds, the layout's transit limit, at least 2 m of measured rise per marble,
and CCD still enabled on every marble. They also enforce the 30 s wall-time limit for the 55-pass test.
`tests/circuit.test.ts` checks integration with the other real stages and the current fillers for five simulated minutes.
The local `circuit.test.ts` also runs M25 with fillers for every other stage for five simulated minutes at seed 1. It
checks that all twelve marbles circulate, every stage remains operating, none is lost or stuck, and M25's entry and exit
speeds meet the port standard. This separates M25's handoffs from the behavior of other built mechanisms; the shared
circuit test continues to check every port in the machine.
