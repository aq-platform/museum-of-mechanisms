import { describe, expect, it } from "vitest";
import { collectExhibits } from "./discover";
import type { ExhibitDefinition } from "./types";

const def = (id: string): { exhibit: ExhibitDefinition } => ({ exhibit: { id, parts: [], readouts: [], create: () => { throw new Error("unused"); } } });

describe("collectExhibits", () => {
  it("returns the exhibits in id order, whatever order the files come in", () => {
    const found = collectExhibits({
      "../exhibits/E09-spur-gears/index.ts": def("E09"),
      "../exhibits/E02-verge-and-foliot/index.ts": def("E02"),
    });
    expect(found.map((d) => d.id)).toEqual(["E02", "E09"]);
  });

  it("finds nothing when no exhibit has been built", () => {
    expect(collectExhibits({})).toEqual([]);
  });

  it("refuses a directory whose name is not Exx-name", () => {
    expect(() => collectExhibits({ "../exhibits/spur/index.ts": def("E09") })).toThrow(/named Exx-name/);
    expect(() => collectExhibits({ "../exhibits/E99-nothing/index.ts": def("E99") })).toThrow(/named Exx-name/);
  });

  it("refuses a module without `exhibit`, a mismatched id, and a duplicate", () => {
    expect(() => collectExhibits({ "../exhibits/E01-a/index.ts": {} })).toThrow(/must export/);
    expect(() => collectExhibits({ "../exhibits/E01-a/index.ts": def("E02") })).toThrow(/directory is E01/);
    expect(() => collectExhibits({ "../exhibits/E01-a/index.ts": def("E01"), "../exhibits/E01-b/index.ts": def("E01") })).toThrow(/twice/);
  });
});
