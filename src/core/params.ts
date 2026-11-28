import { isExhibitId, isStageId } from "../catalog";

export type Quality = "low" | "medium" | "high";
export const QUALITIES: readonly Quality[] = ["low", "medium", "high"];
export const DEFAULT_SEED = 1;

export interface Params {
  /** `?exhibit=E07`, validated, or null. */
  readonly exhibit: string | null;
  /** `?stage=M12`, validated, or null. */
  readonly stage: string | null;
  /** `?tour=1`. */
  readonly tour: boolean;
  /** `?record=1`: every UI layer except captions is hidden. */
  readonly record: boolean;
  /** `?seed=42`, an unsigned 32-bit integer. */
  readonly seed: number;
  /** `?quality=low|medium|high`. */
  readonly quality: Quality;
}

function flag(value: string | null): boolean {
  return value === "1" || value === "true";
}

/** Parses a query string. Invalid or unknown values fall back to their defaults. */
export function parseParams(search: string): Params {
  const q = new URLSearchParams(search);

  const exhibitRaw = q.get("exhibit")?.toUpperCase() ?? "";
  const stageRaw = q.get("stage")?.toUpperCase() ?? "";

  const seedRaw = q.get("seed");
  const seed = seedRaw !== null && /^-?\d+$/.test(seedRaw.trim()) ? Number(seedRaw.trim()) >>> 0 : DEFAULT_SEED;

  const qualityRaw = q.get("quality")?.toLowerCase();
  const quality = QUALITIES.find((x) => x === qualityRaw) ?? "medium";

  return {
    exhibit: isExhibitId(exhibitRaw) ? exhibitRaw : null,
    stage: isStageId(stageRaw) ? stageRaw : null,
    tour: flag(q.get("tour")),
    record: flag(q.get("record")),
    seed,
    quality,
  };
}
