/** Continuous route T00–T73, including live marble stops. */
import { Quaternion, Matrix4, Vector3 } from "three";
import { EXHIBITS } from "../catalog";
import { DIRECTORY_BOARD, PLINTHS } from "../layout";
import { clearSegment, distance, exhibitShot, frameExhibit, mix, type Point, type Shot } from "./geometry";
import { CAMERA_RING, STAGE_LAYOUT } from "../marble/layout";
import { stageShot, followShot } from "./marble";
import { groundPath } from "./path";

export interface Pose { position: Point; rotation: Quaternion; fov: number }
export interface Leg { from: Pose; to: Pose; duration: number }
export interface Stop {
  number: number;
  subject: string | null;
  dwell: number;
  shot(progress: number): Shot;
  legs: Leg[];
}
export const smooth = (t: number): number => t * t * (3 - 2 * t);
export function pose(shot: Shot): Pose {
  const matrix = new Matrix4().lookAt(new Vector3().copy(shot.position), new Vector3().copy(shot.target), new Vector3(0, 1, 0));
  return { position: shot.position, rotation: new Quaternion().setFromRotationMatrix(matrix), fov: shot.fov };
}
export function leg(from: Pose, to: Pose): Leg {
  // Smoothstep has a maximum derivative of 1.5; leave headroom below both specified limits.
  return { from, to, duration: Math.max(0.1, 1.5 * distance(from.position, to.position) / 3, 1.5 * from.rotation.angleTo(to.rotation) / (Math.PI / 4)) };
}
export function sampleLeg(l: Leg, t: number): Pose {
  const s = smooth(Math.min(1, Math.max(0, t / l.duration)));
  return { position: mix(l.from.position, l.to.position, s), rotation: l.from.rotation.clone().slerp(l.to.rotation, s), fov: l.from.fov + (l.to.fov - l.from.fov) * s };
}

/** Reach the balcony above its railing, ascending inside the opening rather than through its floor. */
function floorAccess(p: Point): Point[] {
  if (p.y < 6.5) return [p];
  const r = Math.hypot(p.x, p.z);
  const inner = { x: p.x * 12 / r, y: p.y, z: p.z * 12 / r };
  return [p, inner, { ...inner, y: 1.9 }];
}
export function transfer(from: Pose, to: Pose): Leg[] {
  let points: Point[];
  const onRing = (p: Point): boolean => Math.abs(Math.hypot(p.x, p.z) - CAMERA_RING.radius) < 0.01;
  if (onRing(from.position) && onRing(to.position)) {
    const a = Math.atan2(from.position.z, from.position.x);
    const b = Math.atan2(to.position.z, to.position.x);
    const turn = Math.atan2(Math.sin(b - a), Math.cos(b - a));
    const count = Math.max(1, Math.ceil(Math.abs(turn) / 0.15));
    const route: Leg[] = [];
    let previous = from;
    for (let i = 1; i <= count; i++) {
      const t = i / count, angle = a + turn * t;
      const next: Pose = {
        position: { x: CAMERA_RING.radius * Math.cos(angle), y: from.position.y + (to.position.y - from.position.y) * t, z: CAMERA_RING.radius * Math.sin(angle) },
        rotation: from.rotation.clone().slerp(to.rotation, t),
        fov: from.fov + (to.fov - from.fov) * t,
      };
      if (!clearSegment(previous.position, next.position)) throw new Error("Camera ring intersects geometry");
      route.push({ from: previous, to: next, duration: Math.max(0.1,
        1.5 * distance(previous.position, next.position) / 4,
        1.5 * previous.rotation.angleTo(next.rotation) / (Math.PI / 3)) });
      previous = next;
    }
    return route;
  }
  if (clearSegment(from.position, to.position)) points = [to.position];
  else {
    const exit = floorAccess(from.position), entry = floorAccess(to.position);
    points = [...exit.slice(1), ...groundPath(exit.at(-1)!, entry.at(-1)!), ...entry.slice(0, -1).reverse()];
  }
  const legs: Leg[] = [];
  let previous = from;
  for (let i = 0; i < points.length; i++) {
    const next: Pose = { position: points[i]!, rotation: i === points.length - 1 ? to.rotation : from.rotation, fov: i === points.length - 1 ? to.fov : from.fov };
    if (!clearSegment(previous.position, next.position)) throw new Error("Tour transfer intersects building geometry");
    legs.push(leg(previous, next));
    previous = next;
  }
  return legs;
}

export function planTour(initial: Pose, reduced: boolean): Stop[] {
  const board: Shot = { position: { x: -1, y: 2.3, z: 30 }, target: { x: DIRECTORY_BOARD.x, y: DIRECTORY_BOARD.centreY, z: DIRECTORY_BOARD.z }, fov: 60 };
  const stops: Stop[] = [{ number: 0, subject: null, dwell: 12, shot: () => board, legs: [] }];
  for (const [i, p] of PLINTHS.entries()) {
    const framed = frameExhibit(p);
    stops.push({ number: i + 1, subject: p.id, dwell: EXHIBITS[i]!.showpiece ? 12 : 6, shot: (t) => exhibitShot(framed, smooth(t), reduced), legs: [] });
  }
  stops.push({ number: 41, subject: null, dwell: 60, shot: (t) => overviewShot(t, reduced), legs: [] });
  for (const [i, stage] of STAGE_LAYOUT.entries()) {
    const shot = stageShot(stage);
    // The full lift view also paces the train before the shorter descent stages.
    stops.push({ number: 42 + i, subject: stage.id, dwell: i === 0 ? 20 : 5, shot: () => shot, legs: [] });
  }
  const follow = followShot(STAGE_LAYOUT[0]!.entry.position);
  stops.push({ number: 72, subject: null, dwell: 180, shot: () => follow, legs: [] });
  stops.push({ number: 73, subject: null, dwell: 12, shot: finaleShot, legs: [] });
  let previous = initial;
  for (const stop of stops) {
    stop.legs = transfer(previous, pose(stop.shot(0)));
    previous = pose(stop.shot(1));
  }
  const minimum = stops.reduce((sum, s) => sum + s.dwell + s.legs.reduce((n, l) => n + l.duration, 0), 0);
  const padded = stops.filter((s) => s.number <= 41 || s.number === 73);
  const padding = Math.max(0, (1080 - minimum) / padded.length);
  for (const stop of padded) stop.dwell += padding;
  return stops;
}

/** Wider overview lens contains the full 12 m machine from the mezzanine. */
export function overviewShot(t: number, reduced: boolean): Shot {
  const angle = reduced ? 0 : Math.PI * smooth(t);
  return { position: { x: 15.2 * Math.cos(angle), y: 6.7, z: 15.2 * Math.sin(angle) }, target: { x: 0, y: 6, z: 0 }, fov: 75 };
}

export function finaleShot(t: number): Shot {
  return { position: { x: -15.2 - 1.5 * smooth(t), y: 7 + smooth(t), z: 0 }, target: { x: 0, y: 6, z: 0 }, fov: 75 };
}
