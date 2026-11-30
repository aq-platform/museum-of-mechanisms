/** T42–T72: outside views of the stage reservations and a live marble tracking shot. */
import { PerspectiveCamera, Vector3 } from "three";
import type { MarbleInfo } from "../core/marble-state";
import { inBox } from "../marble/tracker";
import { CAMERA_RING, stageLayout, type StageLayout } from "../marble/layout";
import { distance, type Point, type Shot } from "./geometry";

export function stageShot(stage: StageLayout): Shot {
  const points = stage.volumes.flatMap((v) => {
    const out: Vector3[] = [];
    for (const x of [v.min.x, v.max.x]) for (const y of [v.min.y, v.max.y]) for (const z of [v.min.z, v.max.z]) out.push(new Vector3(x, y, z));
    return out;
  });
  const target = new Vector3();
  for (const p of points) target.add(p);
  target.divideScalar(points.length);
  const angle = stage.view.yaw;
  const position = { x: CAMERA_RING.radius * Math.cos(angle), y: Math.max(CAMERA_RING.minHeight, Math.min(CAMERA_RING.maxHeight, stage.view.height)), z: CAMERA_RING.radius * Math.sin(angle) };
  const camera = new PerspectiveCamera(90, 4 / 3, 0.1, 500);
  camera.position.copy(position);
  camera.lookAt(target);
  camera.updateMatrixWorld();
  const extent = Math.max(...points.map((p) => {
    const c = p.clone().project(camera);
    return Math.max(Math.abs(c.x), Math.abs(c.y));
  }));
  return { position, target, fov: Math.max(60, 2 * Math.atan(extent / 0.78) * 180 / Math.PI) };
}

/** A fixed azimuth avoids racing the camera around the inner stages; height follows the marble. */
export function followShot(point: Point): Shot {
  return {
    position: { x: CAMERA_RING.radius, y: Math.max(CAMERA_RING.minHeight, Math.min(CAMERA_RING.maxHeight, point.y)), z: 0 },
    target: point,
    fov: 110,
  };
}

/** Match the final approach and framed dwell to live marble positions, including shared port volumes. */
export function stageHasMarble(id: string, marbles: readonly MarbleInfo[]): boolean {
  const stage = stageLayout(id);
  return marbles.some((m) => stage.volumes.some((v) => inBox(m.position, v)));
}

/** The standard ports supply a useful early cue without predicting a holding stage's release. */
export function stageEntryNearby(id: string, marbles: readonly MarbleInfo[]): boolean {
  const entry = stageLayout(id).entry.position;
  return marbles.some((m) => distance(m.position, entry) <= 0.35);
}
