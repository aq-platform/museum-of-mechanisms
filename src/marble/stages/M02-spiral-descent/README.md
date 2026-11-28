# M02 Spiral descent

A marble arrives at the top of the machine (11.5 m) on the standard rail, runs the rail's 3 3/4 turns round a vertical axis while the
rail falls 1.4 m, and leaves at 10.1 m. It passes when it has made three full turns without leaving the rail (spec section 5).

| File | What |
| --- | --- |
| `index.ts` | The stage definition: rails, cage, brass mast and boom, the sound. |
| `geometry.ts` | The numbers: radius, slopes, overlaps, and the finished rail (`TRACK`) and cage (`CAGE`). |
| `helix.ts` | Pure geometry: the plan (feed, S bend, helix, exit run), the height profile, the banking, the cage line. |
| `M02.test.ts` | The rig and the tests. |

## The track

From the entry port: a straight feed west, an S bend onto the helix, 3 3/4 turns (the helix is 0.1 m in radius; its axis is 0.5 m north
of the exit port, so that it leaves the helix heading south on the tangent), then a straight exit run to the exit port. The rail is level
at both ports and carries on, level, 0.12 m past each so that it overlaps the neighbour's rail. The rail is banked into the curves
for a marble at 0.9 m/s.

An upper pair of rods, built with the same `addRail` helper on a centre line raised by two rail seats and 3 mm, closes the rail into a cage
from 0.2 m after the entry port to the exit port.

## Why it looks like this (found with the headless harness)

* **A ball cannot go faster than about 1 m/s on the standard rail.** Rapier caps a body's angular velocity at 30 pi rad/s, and a marble on
  the rods rolls on a lever arm of about 10 mm. Steeper rails only make it slip. The plan gives M02 8 s for 1.4 m and three turns, so
  the helix has to be tight (0.1 m radius). At a radius of 0.2 m the stage takes about 12 s, at 0.3 m about 20 s.
* **Joints between rail segments eject fast marbles.** Each joint is a new contact for the ball; above about 0.8 m/s it hops, and on a
  banked curve a hop becomes a lateral kick that a marble with more than about 0.2 m/s sideways does not recover from. Open rail with many
  joints (a helix needs one every 6 degrees) cannot hold a marble at the speed the slope gives it, so the cage closes it in.
  A trimesh tube per rod removes the joints, but a mesh fine enough for a tight curve makes the marble crawl.
* **The exit speed has to be made.** The marble leaves the helix at about 1 m/s and the port range is 0.3 to 0.8 m/s. On a straight run
  with a joint every 0.05 m the joint losses bring a marble from any speed between 0.4 and 1 m/s to 0.5 to 0.6 m/s within 0.4 m, whatever the slope
  between 0.06 and 0.14; the exit run is that, then 0.15 m of level rail in one piece so that the marble reaches the port with no joint
  under it. Marbles leave at 0.37 to 0.53 m/s.
* **Hand-over.** The cage ends at the exit port, because a marble let out of it into open rail with a few hundredths of a metre
  per second of side spin climbs off the rods. The overlap puts the joint with the next stage's rail under a marble that is already
  settled. Where the next stage's rail is not level and straight for the first 0.12 m the overlap is a short level stub in its way;
  `OVERLAP` in `geometry.ts` sets its length.

## The rig

`M02.test.ts` puts M02 between a feed (the filler for M30, which lets eleven marbles go 5 s apart) and a catch (the filler for M03). The rig
parks each marble after it has left M02 and feeds it back 5 s after the previous one, which is the worst arrival the plan allows
(`arrival.spacing`). It also sets the speed of each marble as it reaches the entry port, cycling through 0.3, 0.55 and 0.8 m/s. It is the only
thing that moves a marble by hand.

Measured in the rig over 262 s (51 marbles, entry speeds 0.3, 0.55 and 0.8 m/s): transit 7.8 to 8.7 s (mean 8.3 s; the plan budgets 8 s and
allows 9 s at worst), at least 4 turns of the helix by every marble, never more than 5 mm from the centre line of the rail, none lost or stuck.
