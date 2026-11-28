import { STAGES, isStageId } from "../catalog";
import { MACHINE } from "../layout";
import { HOLD_ZONE_STAGES, MAGAZINE_MARBLES, SEATED_MARBLES } from "./constants";
import { inBox } from "./tracker";
import type { Box3, Port, StageDefinition } from "./types";

/** Adjacent stages must agree on their shared port to within this (m, radians). */
export const PORT_MATCH = { distance: 0.02, heading: 0.05 } as const;

const INITIAL_MARBLES: Readonly<Record<string, number>> = { M13: SEATED_MARBLES, M30: MAGAZINE_MARBLES };

function checkBox(id: string, what: string, box: Box3): void {
  const { min, max } = box;
  if (min.x > max.x || min.y > max.y || min.z > max.z) throw new Error(`${id}: ${what} has min above max`);
  if (min.y < 0 || max.y > MACHINE.height) throw new Error(`${id}: ${what} leaves the machine height 0-${MACHINE.height} m`);
  for (const x of [min.x, max.x]) {
    for (const z of [min.z, max.z]) {
      if (Math.hypot(x - MACHINE.x, z - MACHINE.z) > MACHINE.radius + 1e-9) {
        throw new Error(`${id}: ${what} leaves the machine radius of ${MACHINE.radius} m`);
      }
    }
  }
}

const near = (a: Port, b: Port): boolean => {
  const turn = Math.atan2(Math.sin(a.heading - b.heading), Math.cos(a.heading - b.heading));
  return (
    Math.hypot(a.position.x - b.position.x, a.position.y - b.position.y, a.position.z - b.position.z) <= PORT_MATCH.distance &&
    Math.abs(turn) <= PORT_MATCH.heading
  );
};

/**
 * Checks the stage contract and throws on the first breach: a known unique id, volumes inside the reserved machine
 * cylinder, hold zones only where allowed, initial marbles only in M13 (1) and M30 (11), ports inside the stage's volumes,
 * and the exit of every stage matching the entry of the next one that is present (M30 feeds M01).
 */
export function validateStages(defs: readonly StageDefinition[]): void {
  const seen = new Set<string>();
  for (const d of defs) {
    if (!isStageId(d.id)) throw new Error(`"${d.id}" is not a marble machine stage id`);
    if (seen.has(d.id)) throw new Error(`${d.id} is defined twice`);
    seen.add(d.id);
    if (d.volumes.length === 0) throw new Error(`${d.id}: a stage needs at least one volume`);
    d.volumes.forEach((v, i) => {
      checkBox(d.id, `volume ${i}`, v);
    });
    const holds = d.holdZones ?? [];
    if (holds.length > 0 && !HOLD_ZONE_STAGES.includes(d.id)) {
      throw new Error(`${d.id}: only ${HOLD_ZONE_STAGES.join(", ")} may declare hold zones`);
    }
    holds.forEach((h, i) => {
      checkBox(d.id, `hold zone ${i}`, h);
    });
    const marbles = d.initialMarbles ?? [];
    const expected = INITIAL_MARBLES[d.id] ?? 0;
    if (marbles.length !== expected) throw new Error(`${d.id}: expected ${expected} initial marbles, got ${marbles.length}`);
    for (const m of marbles) {
      if (!d.volumes.some((v) => inBox(m, v))) throw new Error(`${d.id}: an initial marble is outside the stage volumes`);
      if (!holds.some((h) => inBox(m, h))) throw new Error(`${d.id}: an initial marble is outside the hold zones`);
    }
    for (const [name, port] of [
      ["entry", d.entry],
      ["exit", d.exit],
    ] as const) {
      if (!d.volumes.some((v) => inBox(port.position, v))) throw new Error(`${d.id}: the ${name} port is outside the stage volumes`);
    }
  }
  const ids = STAGES.map((s) => s.id);
  const present = ids.filter((id) => seen.has(id));
  present.forEach((id, i) => {
    const next = present[(i + 1) % present.length] as string;
    const a = defs.find((d) => d.id === id) as StageDefinition;
    const b = defs.find((d) => d.id === next) as StageDefinition;
    const adjacent = ids.indexOf(next) === (ids.indexOf(id) + 1) % ids.length;
    if (adjacent && !near(a.exit, b.entry)) {
      throw new Error(`${id} exit and ${next} entry are not the same port (within ${PORT_MATCH.distance} m and ${PORT_MATCH.heading} rad)`);
    }
  });
}
