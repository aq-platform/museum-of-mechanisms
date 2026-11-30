import { EXHIBITS, STAGES, isExhibitId } from "../catalog";
import type { ItemStatus } from "../core/registry";
import type { Runtime } from "../core/runtime";

/** The 70 items, exhibits first, then stages, each in catalog order. */
export const ITEM_IDS: readonly string[] = [...EXHIBITS.map((e) => e.id), ...STAGES.map((s) => s.id)];

export interface ItemRow {
  readonly id: string;
  readonly kind: "exhibit" | "stage";
  readonly name: string;
  /** The one-line description from the item's strings file (R28), or null while the item has no strings file. */
  readonly summary: string | null;
  readonly status: ItemStatus;
}

/** The registry-driven view of one item: an item that has not been built is `notOperating` and has no summary. */
export function itemRow(rt: Pick<Runtime, "registry" | "strings">, id: string): ItemRow {
  return {
    id,
    kind: isExhibitId(id) ? "exhibit" : "stage",
    name: rt.strings.itemName(id),
    summary: rt.strings.has(id, "summary") ? rt.strings.get(id, "summary") : null,
    status: rt.registry.status(id),
  };
}

/** All 70 items with their live status. Read it again whenever the status matters: nothing is cached. */
export function itemRows(rt: Pick<Runtime, "registry" | "strings">): ItemRow[] {
  return ITEM_IDS.map((id) => itemRow(rt, id));
}
