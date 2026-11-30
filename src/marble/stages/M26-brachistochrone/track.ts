import type { Vec3Like } from "../../../audio/types";
import { MARBLE } from "../../constants";
import { stageLayout } from "../../layout";

/**
 * The geometry of the Brachistochrone race (M26), all in metres on the stage's slot in the machine plan (`layout.ts`).
 *
 * A marble comes in on the entry port and rolls down a feed that runs round the north-east edge of the slot, through an
 * entry gate that lets one marble at a time on to a switch tongue. The tongue sends the first marble of a pair to the cycloid
 * lane and the second to the straight lane. Each waits in its pocket on the steep start of its lane, held by a plate; when
 * both are there the plates lift together and the pair is off.
 *
 * The two lanes join the same two points: the start S0 (the pockets) and the finish F, `drop` lower. The cycloid is the
 * cycloid of a wheel of radius `RADIUS` rolled from the start's phase `PHASE` to the bottom of its arch (where it is
 * horizontal at F); the straight lane is the chord from S0 to F, rounded off at F. The lanes run side by side, 7 cm apart,
 * in the same vertical plane, then both end on a tray whose walls close in on the run-out. Eddy-current brakes slow the
 * marbles on the feed, on the lips and after the finish, where they are let go at port speed.
 *
 * Every run is polished (see `index.ts`) and made of segments of at least `MIN_RUN`; guard rods stand either side of it.
 */

const layout = stageLayout("M26");

/** Radius of the wheel that draws the cycloid (m). */
const RADIUS = 0.3;
/** Wheel phase (rad) of the start: the cycloid starts there, 44 degrees steep, rather than at the vertical cusp. */
const PHASE = 1.6;
/** Radius of the convex lip that carries each lane over its crest (m) and of the round-off at the finish. */
const LIP = 0.15;
const ROUND = 0.4;
/** Radius of the feed's bends (m). */
const BEND = 0.25;
/** Gradient of the bends (rise over run): steeper and a marble leaves the rail on the outside. */
const BEND_SLOPE = 0.3;
/** Gradient of the tongue and the branches. */
const SWITCH_SLOPE = 0.09;
/** The feed is level for this far (m) from the port and from the switch. */
const LEAD = 0.15;
/** Switch tongue: length (m) and the angle it swings to each side (rad). */
export const TONGUE = { length: 0.16, swing: (8 * Math.PI) / 180 } as const;
/** Radius of the bends that turn each branch to the south. */
const BRANCH_BEND = 0.2;
/** The stop plate at each pocket, half-sizes (m): across the lane, up the face and thick, and how far its centre sits above the marble's. */
export const PLATE = { half: 0.014, height: 0.01, thickness: 0.0025, offset: 0.004 } as const;
/** The eddy-current brake: how close to a rail a marble is braked (m), and the speed and rate (per second) of each brake. */
export const BRAKE_TUBE = 0.04;
/** The brake starts this far (m) along the feed from the entry port. */
const BRAKE_AFTER_ENTRY = 0.12;
/** How far the tray's top stands above the underside of a marble riding the rails (m), and the rounding of its edges. */
export const TRAY_RISE = 0.001;
export const TRAY_EDGE = 0.0015;
const BRAKE = {
  /** On the feed and the run-out marbles are slowed to port speed. */
  run: { speed: 0.5, rate: 30 },
  /**
   * After the finish the cycloid's marble is let go at the top of the port range and the straight lane's near the bottom
   * (rails and the run-out cost a marble about 0.05 m/s, so it still leaves above 0.3), so that the winner pulls ahead
   * before the lanes merge: the pair leaves about 0.7 s apart, which the switchyard downstream needs to take them one by one.
   */
  fast: { speed: 0.8, rate: 30 },
  slow: { speed: 0.39, rate: 30 },
  /** On the lips marbles are slowed to a crawl so that the stop plates need not catch a falling marble. */
  lip: { speed: 0.2, rate: 120 },
} as const;

/** Lane positions (x) of the cycloid and straight lanes and of the run-out. */
export const LANE_X = { cycloid: 1.94, straight: 2.01, run: 1.975 } as const;
const PIVOT = { x: 2.85, z: -3.2 } as const;
/** The entry gate stands here (z) on the feed's north-going leg. */
const GATE_Z = -2.7;
/** Dense plan points are thinned to polylines turning by at most this angle, or running this far (m). */
const MAX_TURN = (3 * Math.PI) / 180;
const MAX_RUN = 0.3;
/** Rails are made of segments no shorter than this (m): a marble crossing joints closer together than that loses speed at each. */
const MIN_RUN = 0.03;

/** Start height of both lanes and their start z (the pin positions). */
const START = { y: layout.exit.position.y + RADIUS * (1 + Math.cos(PHASE)), z: -2.75 } as const;

interface PlanPoint {
  readonly x: number;
  readonly z: number;
  /** True on a bend: rails are level where they turn. */
  readonly bend: boolean;
}

interface Plan {
  x: number;
  z: number;
  h: number;
  readonly pts: PlanPoint[];
}

const begin = (x: number, z: number, h: number): Plan => ({ x, z, h, pts: [{ x, z, bend: false }] });

function forward(p: Plan, d: number): void {
  const n = Math.max(1, Math.ceil(d / 0.01));
  const x0 = p.x;
  const z0 = p.z;
  for (let i = 1; i <= n; i++) p.pts.push({ x: x0 + (d * i * Math.cos(p.h)) / n, z: z0 + (d * i * Math.sin(p.h)) / n, bend: false });
  p.x = x0 + d * Math.cos(p.h);
  p.z = z0 + d * Math.sin(p.h);
}

/** Turns by `dh` (positive: towards +z from east) along a circle of radius `radius`. */
function turn(p: Plan, dh: number, radius: number): void {
  const sign = Math.sign(dh);
  const cx = p.x + sign * radius * -Math.sin(p.h);
  const cz = p.z + sign * radius * Math.cos(p.h);
  const n = Math.max(2, Math.ceil((Math.abs(dh) * radius) / 0.01));
  for (let i = 1; i <= n; i++) {
    const h = p.h + (dh * i) / n;
    p.pts.push({ x: cx + sign * radius * Math.sin(h), z: cz - sign * radius * Math.cos(h), bend: true });
  }
  const end = p.pts[p.pts.length - 1] as PlanPoint;
  p.x = end.x;
  p.z = end.z;
  p.h += dh;
}

/** Dense plan points to 3D points with the height `y(s)` at distance s along the path. */
function lift(pts: readonly { x: number; z: number }[], y: (s: number, i: number) => number): Vec3Like[] {
  let s = 0;
  return pts.map((p, i) => {
    const q = pts[i - 1];
    if (q !== undefined) s += Math.hypot(p.x - q.x, p.z - q.z);
    return { x: p.x, y: y(s, i), z: p.z };
  });
}

/**
 * Thins a dense polyline to the points that keep its shape: one is kept where the polyline has turned by MAX_TURN since the
 * last kept one, or has run MAX_RUN, but never closer than `minRun` to the last. The first and last points are always kept.
 */
function thin(dense: readonly Vec3Like[], minRun: number = MIN_RUN): Vec3Like[] {
  const out: Vec3Like[] = [dense[0] as Vec3Like];
  let anchor = 0;
  let heading: [number, number, number] | null = null;
  for (let i = 1; i < dense.length; i++) {
    const a = dense[i - 1] as Vec3Like;
    const b = dense[i] as Vec3Like;
    const len = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
    if (len < 1e-9) continue;
    const step: [number, number, number] = [(b.x - a.x) / len, (b.y - a.y) / len, (b.z - a.z) / len];
    heading ??= step;
    const turned = Math.acos(Math.min(1, heading[0] * step[0] + heading[1] * step[1] + heading[2] * step[2]));
    const anchorPoint = dense[anchor] as Vec3Like;
    const run = Math.hypot(b.x - anchorPoint.x, b.y - anchorPoint.y, b.z - anchorPoint.z);
    if (i === dense.length - 1 || (run >= minRun && turned >= MAX_TURN) || run >= MAX_RUN) {
      out.push(b);
      anchor = i;
      heading = null;
    }
  }
  // A last segment shorter than minRun would put two joints close together: drop the point before it.
  const last = out[out.length - 1] as Vec3Like;
  const before = out[out.length - 2] as Vec3Like | undefined;
  if (before !== undefined && out.length > 2 && Math.hypot(last.x - before.x, last.y - before.y, last.z - before.z) < minRun * 0.6) out.splice(out.length - 2, 1);
  return out;
}

/** Distance of a guard rod from the rail's centre line, and its radius (m). */
export const GUARD = { offset: 0.0175, radius: 0.003 } as const;

/** Guard rods along `path` on the given sides: +1 is the left of the direction of travel as seen from above, -1 the right. */
function guardsAlong(path: readonly Vec3Like[], sides: readonly number[]): Guard[] {
  const out: Guard[] = [];
  for (let i = 0; i + 1 < path.length; i++) {
    const a = path[i] as Vec3Like;
    const b = path[i + 1] as Vec3Like;
    const length = Math.hypot(b.x - a.x, b.y - a.y, b.z - a.z);
    const d = { x: (b.x - a.x) / length, y: (b.y - a.y) / length, z: (b.z - a.z) / length };
    // The sideways direction is horizontal, perpendicular to the direction of travel: up x d.
    const norm = Math.hypot(d.z, d.x);
    const side = { x: d.z / norm, z: -d.x / norm };
    for (const sign of sides) {
      const o = sign * GUARD.offset;
      out.push({ from: { x: a.x + side.x * o, y: a.y, z: a.z + side.z * o }, to: { x: b.x + side.x * o, y: b.y, z: b.z + side.z * o } });
    }
  }
  return out;
}

const smooth = (t: number): number => (t <= 0 ? 0 : t >= 1 ? 1 : t * t * (3 - 2 * t));

export type Lane = "cycloid" | "straight";

/** One guard rod: a segment at the height of the marble's centre, just clear of the marble on one side of a rail. */
export interface Guard {
  readonly from: Vec3Like;
  readonly to: Vec3Like;
}

export interface Brake {
  readonly path: readonly Vec3Like[];
  /** Marbles are slowed to this speed (m/s), at this rate per second, and never sped up. */
  readonly speed: number;
  readonly rate: number;
  /** True for a brake that works only while the stop plates are in the way. */
  readonly whileHeld: boolean;
}

/** A stop: where a marble rests against a plate on a rail that falls away. The pockets of the lanes and the entry gate are stops. */
export interface Stop {
  /** Marble centre at rest. */
  readonly rest: Vec3Like;
  /** Unit vector along the rail, the way the marble goes. */
  readonly down: Vec3Like;
  /** Centre of the stop plate when it is in the marble's way. */
  readonly pin: Vec3Like;
  /** Unit vector away from the rails: the way the plate lifts. */
  readonly up: Vec3Like;
}

export interface Track {
  /** Marble-centre lines of every rail. */
  readonly feed: readonly Vec3Like[];
  readonly branchCycloid: readonly Vec3Like[];
  readonly branchStraight: readonly Vec3Like[];
  readonly laneCycloid: readonly Vec3Like[];
  readonly laneStraight: readonly Vec3Like[];
  readonly runOut: readonly Vec3Like[];
  /** Where the tongue pivots, and its rail in the tongue's own frame (pointing west from the pivot). */
  readonly pivot: Vec3Like;
  readonly tongue: readonly Vec3Like[];
  /** Yaw of the tongue (rad about the vertical, as THREE and Rapier) for each branch. */
  readonly tongueYaw: { readonly cycloid: number; readonly straight: number };
  readonly pockets: { readonly cycloid: Stop; readonly straight: Stop };
  /** The entry gate on the feed's north-going leg: it lets marbles on to the switch one at a time. */
  readonly gate: Stop;
  /** A marble that crosses this z has finished the race. */
  readonly finishZ: number;
  /** The tray where the two lanes end: a flat floor between the lanes' last rails and the run-out, narrowing into it (z range, x range of its wide end, height of its top). */
  readonly tray: { readonly from: number; readonly to: number; readonly left: number; readonly right: number; readonly y: number };
  /** Rods that keep a marble on its rail: on both sides of every run, and the walls of the funnel that gathers the lanes. */
  readonly guards: readonly Guard[];
  /** Where the brake works: the chute, the branches and the run-out, and (while the stop plates are down) the lips. */
  readonly brakes: readonly Brake[];
  /** Height of the approach rails and of the finish. */
  readonly approachY: number;
  readonly finishY: number;
}

function cycloidLane(): { points: Vec3Like[]; startSlope: number } {
  const { y, z } = START;
  const points: Vec3Like[] = [];
  const step = 0.004;
  for (let theta = PHASE; ; theta += step) {
    const t = Math.min(theta, Math.PI);
    points.push({
      x: LANE_X.cycloid,
      y: y + RADIUS * (Math.cos(t) - Math.cos(PHASE)),
      z: z + RADIUS * (t - Math.sin(t) - (PHASE - Math.sin(PHASE))),
    });
    if (t >= Math.PI) break;
  }
  return { points: thin(points, 0.06), startSlope: Math.atan(1 / Math.tan(PHASE / 2)) };
}

/** A convex arc from a horizontal approach at (z, y) round to `angle` below horizontal, starting at the approach. */
function lip(x: number, z: number, y: number, angle: number): Vec3Like[] {
  const n = Math.ceil(angle / 0.01);
  const dense = Array.from({ length: n + 1 }, (_, i) => {
    const b = (angle * i) / n;
    return { x, y: y - LIP * (1 - Math.cos(b)), z: z + LIP * Math.sin(b) };
  });
  return thin(dense, 0.04);
}

export function buildTrack(): Track {
  const entry = layout.entry.position;
  const exit = layout.exit.position;
  const finishY = exit.y;
  const cycloid = cycloidLane();
  const startSlope = cycloid.startSlope;
  const drop = RADIUS * (1 + Math.cos(PHASE));
  const run = RADIUS * (Math.PI - PHASE + Math.sin(PHASE));
  const finishZ = START.z + run;
  const chordSlope = Math.atan2(drop, run);
  const approachY = START.y + LIP * (1 - Math.cos(startSlope));

  const lipStartCycloid = START.z - LIP * Math.sin(startSlope);
  const lipStartStraight =
    START.z - LIP * Math.sin(chordSlope) - (approachY - LIP * (1 - Math.cos(chordSlope)) - START.y) / Math.tan(chordSlope);

  // The switch: a short rail from the pivot to a tip on either side, then a branch to each lane. The tongue and branches fall
  // gently, so that a marble that has lost speed on the bends still arrives at the lips.
  const swing = TONGUE.swing;
  const branchPlan = (side: Lane): Plan => {
    const sign = side === "cycloid" ? -1 : 1;
    const h = -Math.PI + sign * -swing;
    const tip = { x: PIVOT.x + TONGUE.length * Math.cos(h), z: PIVOT.z + TONGUE.length * Math.sin(h) };
    const p = begin(tip.x, tip.z, h);
    // After a lead d and a bend to the south the branch ends at x = x_tip + d cos h + R sin h - R.
    const lead = (LANE_X[side] - tip.x - BRANCH_BEND * Math.sin(h) + BRANCH_BEND) / Math.cos(h);
    forward(p, lead);
    turn(p, -Math.PI / 2 - (h + Math.PI), BRANCH_BEND);
    forward(p, (side === "cycloid" ? lipStartCycloid : lipStartStraight) - p.z);
    return p;
  };
  const planLength = (p: Plan): number => p.pts.reduce((sum, q, i, all) => (i === 0 ? 0 : sum + Math.hypot(q.x - (all[i - 1] as PlanPoint).x, q.z - (all[i - 1] as PlanPoint).z)), 0);
  const plans = { cycloid: branchPlan("cycloid"), straight: branchPlan("straight") };
  const pivotY = approachY + SWITCH_SLOPE * (TONGUE.length + Math.max(planLength(plans.cycloid), planLength(plans.straight)));
  const tipY = pivotY - SWITCH_SLOPE * TONGUE.length;
  const branch = (side: Lane): Vec3Like[] => {
    const length = planLength(plans[side]);
    return thin(lift(plans[side].pts, (s) => tipY - ((tipY - approachY) * s) / length));
  };
  const branchCycloid = branch("cycloid");
  const branchStraight = branch("straight");

  // The feed: east along the entry line, north up the east side, west along the north side to the switch pivot.
  const feedPlan = begin(entry.x, entry.z, layout.entry.heading);
  forward(feedPlan, 3.0 - entry.x);
  turn(feedPlan, -Math.PI / 2, BEND);
  forward(feedPlan, feedPlan.z - (PIVOT.z + BEND));
  turn(feedPlan, -Math.PI / 2, BEND);
  forward(feedPlan, feedPlan.x - PIVOT.x);
  // The rail falls gently on the bends, where a marble loses speed and may not climb out, and steeply on the straights; it
  // is level at the port and at the switch.
  const along = feedPlan.pts.map((p, i, all) => (i === 0 ? 0 : Math.hypot(p.x - (all[i - 1] as PlanPoint).x, p.z - (all[i - 1] as PlanPoint).z)));
  const station: number[] = [];
  along.reduce((s, d) => {
    station.push(s + d);
    return s + d;
  }, 0);
  const feedLength = station[station.length - 1] as number;
  const legs: { from: number; to: number }[] = [];
  feedPlan.pts.forEach((p, i) => {
    if (p.bend) return;
    const last = legs[legs.length - 1];
    if (i > 0 && !(feedPlan.pts[i - 1] as PlanPoint).bend && last !== undefined) last.to = station[i] as number;
    else legs.push({ from: station[i - 1] ?? 0, to: station[i] as number });
  });
  const ease = 0.2;
  const straightness = (s: number): number => {
    const leg = legs.find((l) => s >= l.from && s <= l.to);
    return leg === undefined ? 0 : Math.min(smooth((s - leg.from) / ease), smooth((leg.to - s) / ease));
  };
  const level = (s: number): number => smooth((s - LEAD) / ease) * smooth((feedLength - LEAD - s) / ease);
  let bendFall = 0;
  let legFall = 0;
  station.forEach((s, i) => {
    bendFall += level(s) * (along[i] as number);
    legFall += level(s) * straightness(s) * (along[i] as number);
  });
  const legSlope = (entry.y - pivotY - BEND_SLOPE * (bendFall - legFall)) / legFall;
  const fall: number[] = [];
  station.forEach((s, i) => {
    const slope = level(s) * (BEND_SLOPE + (legSlope - BEND_SLOPE) * straightness(s));
    fall.push((fall[i - 1] ?? 0) + slope * (along[i] as number));
  });
  const heightAt = (_s: number, i: number): number => entry.y - (fall[i] as number);
  const feed = thin(lift(feedPlan.pts, heightAt));


  // The cycloid lane: lip, then the cycloid, then straight on to the tray that gathers both lanes.
  const mergeStart = finishZ + 0.17;
  const mergeLength = 0.16;
  // The tray's top stands a millimetre above where a marble's underside rides on the rails, so that a marble that rolls on
  // to it is eased up its rounded edge and one that rolls off it drops on to the run-out rails instead of meeting their ends.
  const trayY = finishY - MARBLE.radius + TRAY_RISE;
  const lipPoints = {
    cycloid: lip(LANE_X.cycloid, lipStartCycloid, approachY, startSlope),
    straight: lip(LANE_X.straight, lipStartStraight, approachY, chordSlope),
  };
  const laneCycloid = [
    ...lipPoints.cycloid,
    ...cycloid.points.slice(1),
    { x: LANE_X.cycloid, y: finishY, z: mergeStart },
  ];

  // The straight lane: lip, the chord through S0 to F, rounded off, then straight on to the merge.
  const roundTan = ROUND * Math.tan(chordSlope / 2);
  const chordEnd = { x: LANE_X.straight, z: finishZ - roundTan * Math.cos(chordSlope), y: finishY + roundTan * Math.sin(chordSlope) };
  const roundCentre = { z: finishZ + roundTan, y: finishY + ROUND };
  const round = thin(
    Array.from({ length: 41 }, (_, i) => {
      const b = chordSlope * (1 - i / 40);
      return { x: LANE_X.straight, y: roundCentre.y - ROUND * Math.cos(b), z: roundCentre.z - ROUND * Math.sin(b) };
    }),
    0.04,
  ).slice(1);
  const laneStraight = [
    ...lipPoints.straight,
    chordEnd,
    ...round,
    { x: LANE_X.straight, y: finishY, z: mergeStart },
  ];

  const runOut = [
    { x: LANE_X.run, y: finishY, z: mergeStart + mergeLength },
    { x: exit.x, y: exit.y, z: exit.z },
  ];

  /** A stop at `rest` on a rail running in direction `down` in a plane of constant x. */
  const stopAt = (rest: Vec3Like, down: Vec3Like): Stop => {
    const sign = Math.sign(down.z);
    const up = { x: 0, y: down.z * sign, z: -down.y * sign };
    // The plate stands against the marble's front and reaches from just above the rods to above the marble's top.
    const gap = MARBLE.radius + PLATE.thickness;
    return { rest, down, up, pin: { x: rest.x + down.x * gap, y: rest.y + down.y * gap + up.y * PLATE.offset, z: rest.z + down.z * gap + up.z * PLATE.offset } };
  };
  const pocket = (x: number, slope: number): Stop =>
    stopAt({ x, y: START.y, z: START.z }, { x: 0, y: -Math.sin(slope), z: Math.cos(slope) });

  const pockets = { cycloid: pocket(LANE_X.cycloid, startSlope), straight: pocket(LANE_X.straight, chordSlope) };
  // The entry gate stands on the straight that runs north up the east side, a little before the bends to the switch.
  const gateStop = ((): Stop => {
    const z = GATE_Z;
    for (let i = 0; i + 1 < feed.length; i++) {
      const a = feed[i] as Vec3Like;
      const b = feed[i + 1] as Vec3Like;
      if (Math.abs(a.x - b.x) < 1e-6 && a.z >= z && b.z <= z && a.z > b.z) {
        const f = (a.z - z) / (a.z - b.z);
        const length = Math.hypot(b.y - a.y, b.z - a.z);
        return stopAt({ x: a.x, y: a.y + (b.y - a.y) * f, z }, { x: 0, y: (b.y - a.y) / length, z: (b.z - a.z) / length });
      }
    }
    throw new Error("the feed has no straight at the gate");
  })();
  // Beyond the lanes the guards close in on the run-out: the outer guard of each lane carries on as a wall of the funnel.
  const wall = (side: number): Guard => {
    const lane = side < 0 ? LANE_X.cycloid : LANE_X.straight;
    return {
      from: { x: lane + side * GUARD.offset, y: finishY, z: mergeStart },
      to: { x: LANE_X.run + side * GUARD.offset, y: finishY, z: mergeStart + mergeLength },
    };
  };
  const guards = [
    ...guardsAlong(feed.slice(1), [1, -1]),
    ...guardsAlong(branchCycloid, [1, -1]),
    ...guardsAlong(branchStraight, [1, -1]),
    ...guardsAlong(laneCycloid, [1, -1]),
    ...guardsAlong(laneStraight, [1, -1]),
    wall(-1),
    wall(1),
    ...guardsAlong([runOut[0] as Vec3Like, { ...exit, z: exit.z - 0.03 }], [1, -1]),
  ];
  const pivot = { x: PIVOT.x, y: pivotY, z: PIVOT.z };
  return {
    feed,
    branchCycloid,
    branchStraight,
    laneCycloid,
    laneStraight,
    runOut,
    pivot,
    tongue: [
      { x: 0, y: 0, z: 0 },
      { x: -TONGUE.length, y: -SWITCH_SLOPE * TONGUE.length, z: 0 },
    ],
    tongueYaw: { cycloid: -swing, straight: swing },
    pockets,
    gate: gateStop,
    finishZ,
    tray: { from: mergeStart, to: mergeStart + mergeLength, left: LANE_X.cycloid - GUARD.offset, right: LANE_X.straight + GUARD.offset, y: trayY },
    guards,
    brakes: [
      // The first stretch of the feed is not braked: the marble is still rolling off the previous stage's rail.
      ...[feed.filter((p) => p.x >= entry.x + BRAKE_AFTER_ENTRY), branchCycloid, branchStraight].map((path): Brake => ({ path, ...BRAKE.run, whileHeld: false })),
      {
        path: [{ x: LANE_X.cycloid, y: finishY, z: finishZ }, ...laneCycloid.filter((p) => p.z > finishZ + 1e-6), { x: LANE_X.run, y: finishY, z: mergeStart + mergeLength }],
        ...BRAKE.fast,
        whileHeld: false,
      },
      {
        path: [{ x: LANE_X.straight, y: finishY, z: finishZ }, ...laneStraight.filter((p) => p.z > finishZ + 1e-6), { x: LANE_X.run, y: finishY, z: mergeStart + mergeLength }],
        ...BRAKE.slow,
        whileHeld: false,
      },
      { path: runOut, ...BRAKE.fast, whileHeld: false },
      ...(["cycloid", "straight"] as const).map(
        (lane): Brake => ({
          path: [...lipPoints[lane], pockets[lane].rest],
          ...BRAKE.lip,
          whileHeld: true,
        }),
      ),
    ],
    approachY,
    finishY,
  };
}
