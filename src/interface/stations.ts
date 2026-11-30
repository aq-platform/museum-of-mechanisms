import { STAGES } from "../catalog";
import { visitPoint } from "../building/graph";
import { MACHINE, plinthOf } from "../layout";
import type { Point2 } from "../layout";

/** Two rings on the rotunda floor, between the machine (radius 5 m) and the mezzanine railing (14 m). */
const STATION_RADII = [9.5, 12.5] as const;
/** Stage stations start toward the lobby (the +z direction) and go round in stage order. */
const STATION_START = Math.PI / 2;

/**
 * Where a visitor stands to look at a stage of the marble machine: on the rotunda floor, one station for each of the 30
 * stages, spread round the machine in stage order. The minimap draws a stage here and `walkTo` goes here.
 */
export function stageStation(id: string): Point2 | undefined {
  const index = STAGES.findIndex((s) => s.id === id);
  if (index < 0) return undefined;
  const angle = STATION_START + (index * 2 * Math.PI) / STAGES.length;
  const radius = STATION_RADII[index % STATION_RADII.length] as number;
  return { x: MACHINE.x + radius * Math.cos(angle), z: MACHINE.z + radius * Math.sin(angle) };
}

/** Where the visitor stands to look at exhibit or stage `id`, or undefined for an unknown id. */
export function stationOf(id: string): Point2 | undefined {
  const plinth = plinthOf(id);
  if (plinth !== undefined) {
    const p = visitPoint(plinth);
    return { x: p.x, z: p.z };
  }
  return stageStation(id);
}
