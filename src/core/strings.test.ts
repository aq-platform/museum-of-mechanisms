import { describe, expect, it } from "vitest";
import { EXHIBITS, isExhibitId, isStageId, STAGES } from "../catalog";
import { bindDocumentLanguage, LANGS, Strings } from "./strings";
import type { StringModule } from "./strings";

const real = import.meta.glob(["../strings/*.ts"], { eager: true }) as Record<string, StringModule>;

const words = (text: string): number => text.split(/\s+/).filter((w) => w.length > 0).length;
const idOf = (path: string): string => /([^/]+)\.ts$/.exec(path)?.[1] ?? path;

/** Every problem in a set of strings modules, as readable lines. */
function problems(modules: Record<string, StringModule>): string[] {
  const out: string[] = [];
  for (const [path, mod] of Object.entries(modules)) {
    const id = idOf(path);
    const isItem = isExhibitId(id) || isStageId(id);
    if (id !== "ui" && !isItem) out.push(`${path}: file name must be ui or an exhibit or stage id`);
    const en = Object.keys(mod.en ?? {}).sort();
    const es = Object.keys(mod.es ?? {}).sort();
    for (const k of en) if (!es.includes(k)) out.push(`${id}: "${k}" is missing in es`);
    for (const k of es) if (!en.includes(k)) out.push(`${id}: "${k}" is missing in en`);
    for (const lang of LANGS) {
      const table = mod[lang] ?? {};
      for (const [k, v] of Object.entries(table)) if (v.trim() === "") out.push(`${id}.${k} (${lang}) is empty`);
      if (!isItem) continue;
      const required = isExhibitId(id) ? ["name", "placard", "origin", "era"] : ["name", "placard"];
      for (const k of required) if (table[k] === undefined) out.push(`${id}: "${k}" is missing in ${lang}`);
      const n = words(table["placard"] ?? "");
      if (table["placard"] !== undefined && (n < 40 || n > 80)) out.push(`${id} placard (${lang}) has ${n} words, need 40-80`);
    }
  }
  return out;
}

const filler = (n: number): string => Array.from({ length: n }, (_, i) => `word${i}`).join(" ");
const item = (placard: string, extra: Record<string, string> = {}): StringModule => ({
  en: { name: "n", placard, origin: "o", era: "e", ...extra },
  es: { name: "n", placard, origin: "o", era: "e", ...extra },
});

describe("strings (R14)", () => {
  it("every file in src/strings has the same keys in en and es, and valid placards", () => {
    expect(Object.keys(real)).toContain("../strings/ui.ts");
    expect(problems(real)).toEqual([]);
  });

  it("the checker flags a missing key, a short placard and a long placard", () => {
    const bad = {
      "../strings/E01.ts": { en: { ...item(filler(40)).en, extra: "x" }, es: item(filler(40)).es },
      "../strings/E02.ts": item(filler(39)),
      "../strings/M03.ts": item(filler(81)),
      "../strings/E04.ts": item(filler(80)),
      "../strings/X.ts": item(filler(50)),
    };
    const found = problems(bad);
    expect(found).toContain('E01: "extra" is missing in es');
    expect(found.some((l) => l.startsWith("E02 placard (en) has 39 words"))).toBe(true);
    expect(found.some((l) => l.startsWith("M03 placard (es) has 81 words"))).toBe(true);
    expect(found.some((l) => l.startsWith("E04"))).toBe(false);
    expect(found.some((l) => l.includes("X.ts"))).toBe(true);
  });

  it("looks up text by id and key in the current language", () => {
    const s = new Strings({ "../strings/ui.ts": { en: { hi: "Hello" }, es: { hi: "Hola" } } });
    expect(s.ui("hi")).toBe("Hello");
    s.setLang("es");
    expect(s.ui("hi")).toBe("Hola");
    expect(() => s.get("ui", "missing")).toThrow(/Missing string/);
  });

  it("tells listeners about a language change, and names items from the catalog when untranslated", () => {
    const s = new Strings({ "../strings/E01.ts": { en: { name: "Anchor" }, es: { name: "Áncora" } } });
    const seen: string[] = [];
    s.changes.on((l) => seen.push(l));
    s.setLang("es");
    s.setLang("es");
    expect(seen).toEqual(["es"]);
    expect(s.itemName("E01")).toBe("Áncora");
    expect(s.itemName("E02")).toBe("Verge and foliot");
    expect(s.itemName("M30")).toBe("Collector and return");
  });

  it("has a strings file for each of the 70 items and the UI, and keeps the page title and lang in the chosen language", () => {
    expect(Object.keys(real).map(idOf).sort()).toEqual(["ui", ...EXHIBITS.map((e) => e.id), ...STAGES.map((m) => m.id)].sort());
    const s = new Strings(real);
    const doc = { title: "", documentElement: { lang: "" } } as unknown as Document;
    bindDocumentLanguage(doc, s);
    expect([doc.title, doc.documentElement.lang]).toEqual(["The Museum of Mechanisms", "en"]);
    s.setLang("es");
    expect([doc.title, doc.documentElement.lang]).toEqual(["El Museo de los Mecanismos", "es"]);
  });

  it("rejects a module without both languages", () => {
    expect(() => new Strings({ "../strings/ui.ts": { en: {} } })).toThrow();
  });
});
