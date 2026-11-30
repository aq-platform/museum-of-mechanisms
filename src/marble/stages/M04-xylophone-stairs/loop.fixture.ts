import { fillerStage, fillerStrings } from "../../../../tests/fixtures/filler";
import type { Port, StageDefinition } from "../../types";
import { stage } from "./index";

/**
 * A test-only loop that carries marbles through M04: the real stage, and fillers that take marbles from its exit round a
 * rounded rectangle about the machine and back to its entry. The ring of `fillerCircuit` is flat, which no real stage's
 * ports fit, so this loop rises 0.6 m from M04's exit up to its entry. M30 holds the eleven marbles and M13 the twelfth,
 * as in the machine, and a lap takes about a minute so that the magazine has emptied before the first marble comes round.
 *
 * Every filler is a straight run or at most a 30 degree bend, so that each stays smooth enough to hold a marble.
 */

const deg = (d: number): number => (d * Math.PI) / 180;
const SOUTH = deg(90);

type Piece = { straight: number } | { turn: number; radius: number; step?: number };

/** Corner radius of the rectangle, and where its east side runs (x, m). */
const CORNER = 0.8;
const EAST = 3.8;
const HAIRPIN = (EAST - stage.entry.position.x) / 2;

/** The track as pieces from M04's exit: right turns have positive angles (degrees). */
const PIECES: readonly Piece[] = [
  { straight: 2.6 },
  { turn: 90, radius: CORNER },
  { straight: stage.exit.position.x - CORNER + 3 - CORNER },
  { turn: 90, radius: CORNER },
  { straight: 4.6 },
  { turn: 90, radius: CORNER },
  { straight: EAST - CORNER + 3 - CORNER },
  { turn: 90, radius: CORNER },
  { straight: 3 },
  { turn: 180, radius: HAIRPIN, step: 45 },
  { straight: 1 },
];

/** Ports along the track at most `step` degrees or `maxRun` metres apart, from M04's exit to its entry. */
function ports(): Port[] {
  const out: { x: number; z: number; heading: number }[] = [{ x: stage.exit.position.x, z: stage.exit.position.z, heading: stage.exit.heading }];
  for (const piece of PIECES) {
    const from = out[out.length - 1] as { x: number; z: number; heading: number };
    if ("straight" in piece) {
      const n = Math.ceil(piece.straight / 9);
      for (let k = 1; k <= n; k++) {
        const d = (piece.straight * k) / n;
        out.push({ x: from.x + d * Math.cos(from.heading), z: from.z + d * Math.sin(from.heading), heading: from.heading });
      }
    } else {
      const n = Math.ceil(piece.turn / (piece.step ?? 45));
      const cx = from.x + piece.radius * Math.cos(from.heading + SOUTH);
      const cz = from.z + piece.radius * Math.sin(from.heading + SOUTH);
      for (let k = 1; k <= n; k++) {
        const heading = from.heading + deg((piece.turn * k) / n);
        out.push({ x: cx + piece.radius * Math.cos(heading - SOUTH), z: cz + piece.radius * Math.sin(heading - SOUTH), heading });
      }
    }
  }
  const total = out.reduce((sum, p, i) => (i === 0 ? 0 : sum + Math.hypot(p.x - (out[i - 1] as { x: number }).x, p.z - (out[i - 1] as { z: number }).z)), 0);
  let run = 0;
  return out.map((p, i) => {
    if (i > 0) run += Math.hypot(p.x - (out[i - 1] as { x: number }).x, p.z - (out[i - 1] as { z: number }).z);
    const y = stage.exit.position.y + ((stage.entry.position.y - stage.exit.position.y) * run) / total;
    return { position: { x: p.x, y, z: p.z }, heading: p.heading };
  });
}

/** Stage ids of the fillers in loop order, the first one taking marbles from M04: M13 and M30 are among them. */
export const LOOP_IDS = [
  ...Array.from({ length: 17 }, (_, k) => `M${String(5 + k).padStart(2, "0")}`),
  "M30",
] as const;

export function loopStages(): StageDefinition[] {
  const chain = ports();
  if (chain.length !== LOOP_IDS.length + 1) throw new Error(`the loop has ${chain.length - 1} pieces for ${LOOP_IDS.length} fillers`);
  chain[0] = stage.exit;
  chain[chain.length - 1] = stage.entry;
  return [stage, ...LOOP_IDS.map((id, k) => fillerStage(id, { entry: chain[k] as Port, exit: chain[k + 1] as Port }))];
}

export function loopStrings(real: Record<string, unknown>): Record<string, unknown> {
  return { ...fillerStrings(LOOP_IDS), ...real };
}
