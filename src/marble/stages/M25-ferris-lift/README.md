# M25 Ferris lift

Spec: M25 (a wheel of gondolas carries marbles up 2 m and tips them out at the top); R01, R07, R14, R16, R17, R28.

A marble rolls down the **entry rail** from the entry port to a **gate**, a bar across the rail. When the wheel is at rest with
a cradle at the bottom, the gate lifts and the marble rolls into that cradle, a short piece of the standard rail on a
kinematic body, and stops against its **stop bar**. The wheel then turns a quarter at a time. Its four cradles hang from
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
* **Carry speed.** Rapier's continuous collision detection, which every marble has, pushes a marble through a kinematic rail
  that moves it faster than about 0.75 m/s (it then sinks through the rods, a thick floor and walls alike). The wheel
  therefore never carries a marble faster than 0.7 m/s (`TIMING.carry`), with a trapezoidal profile. A lift of 2 m on a wheel
  of 1.12 m radius is 3.5 m of travel, so the carry alone is about 5.5 s.
* **Transit time.** A marble takes about 13 s from the entry port to the exit port when it comes alone and 14 to 18 s when
  marbles come every 2 s. The layout budgets M25 9 s (10 s at worst); that cannot be met by this design without switching
  the marbles' continuous collision detection off while they are aboard, which the framework's marble contract does not
  allow. The tests bound the transit at `TRANSIT_LIMIT` in `m25.test.ts`.
* **Capacity.** At one marble every 2 s and a transit of 14 s about 7 marbles are in the stage at once; the layout rates it for 5.

## Testing

`m25.test.ts` runs M25 with the test feeder (`feederStage(interval)`), which takes M30's id because only M30 may start with
marbles. Five rounds of eleven marbles at the layout's worst-case spacing (with Reset all between them) make 55 passes.
`tests/circuit.test.ts` puts M25 between the stock ring fillers, whose ports are 2 m below M25's; the filler beside it cannot
climb that, so that test fails while M24 and M26 are fillers.
