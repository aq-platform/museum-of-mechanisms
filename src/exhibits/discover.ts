import { isExhibitId } from "../catalog";
import type { ExhibitDefinition } from "./types";

/** `src/exhibits/E07-tourbillon/index.ts` */
const PATH = /(?:^|\/)(E\d\d)-[a-z0-9]+(?:-[a-z0-9]+)*\/index\.ts$/;

/**
 * Picks the `exhibit` exported by each `src/exhibits/Exx-name/index.ts`, in exhibit order.
 * `modules` is `import.meta.glob("../exhibits/*\/index.ts", { eager: true })`.
 */
export function collectExhibits(modules: Readonly<Record<string, unknown>>): ExhibitDefinition[] {
  const found = new Map<string, ExhibitDefinition>();
  for (const [path, mod] of Object.entries(modules)) {
    const dirId = PATH.exec(path)?.[1];
    if (dirId === undefined || !isExhibitId(dirId)) throw new Error(`${path}: exhibit directories are named Exx-name`);
    const def = (mod as { exhibit?: ExhibitDefinition }).exhibit;
    if (def === undefined || typeof def.create !== "function") throw new Error(`${path} must export \`exhibit\` from defineExhibit`);
    if (def.id !== dirId) throw new Error(`${path} defines ${def.id}, but its directory is ${dirId}`);
    if (found.has(def.id)) throw new Error(`${def.id} is defined twice`);
    found.set(def.id, def);
  }
  return [...found.values()].sort((a, b) => (a.id < b.id ? -1 : 1));
}
