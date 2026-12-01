import { catalogName } from "../catalog";
import { Emitter } from "./emitter";

export type Lang = "en" | "es";
export const LANGS: readonly Lang[] = ["en", "es"];

export type StringTable = Readonly<Record<string, string>>;

/** The shape every file in src/strings/ exports. */
export interface StringModule {
  readonly en: StringTable;
  readonly es: StringTable;
}

export const UI_ID = "ui";

/** All text in the museum (R14). Files are `src/strings/<id>.ts`, where id is `ui`, an exhibit or a stage id. */
export class Strings {
  private readonly tables = new Map<string, StringModule>();
  private current: Lang;
  readonly changes = new Emitter<Lang>();

  /** `modules` maps a file path such as "../strings/E07.ts" to the module's exports. */
  constructor(modules: Readonly<Record<string, unknown>>, lang: Lang = "en") {
    this.current = lang;
    for (const [path, mod] of Object.entries(modules)) {
      const id = /([^/\\]+)\.ts$/.exec(path)?.[1];
      if (id === undefined) throw new Error(`Unrecognised strings path "${path}"`);
      const { en, es } = mod as Partial<StringModule>;
      if (en === undefined || es === undefined) throw new Error(`Strings file "${path}" must export en and es`);
      this.tables.set(id, { en, es });
    }
  }

  get lang(): Lang {
    return this.current;
  }

  setLang(lang: Lang): void {
    if (lang === this.current) return;
    this.current = lang;
    this.changes.emit(lang);
  }

  /** Ids that have a strings file. */
  ids(): string[] {
    return [...this.tables.keys()];
  }

  has(id: string, key: string): boolean {
    return this.tables.get(id)?.[this.current][key] !== undefined;
  }

  /** The text for `key` in item `id`. A missing key is a bug and throws. */
  get(id: string, key: string): string {
    const text = this.tables.get(id)?.[this.current][key];
    if (text === undefined) throw new Error(`Missing string ${id}.${key} (${this.current})`);
    return text;
  }

  /** Text from src/strings/ui.ts. */
  ui(key: string): string {
    return this.get(UI_ID, key);
  }

  /** The display name of an exhibit or stage: its translation if the item has one, else the catalog name. */
  itemName(id: string): string {
    return this.has(id, "name") ? this.get(id, "name") : (catalogName(id) ?? id);
  }
}

/** Keeps the page title and the document's `lang` attribute in the visitor's language (R14). */
export function bindDocumentLanguage(doc: Pick<Document, "title" | "documentElement">, strings: Strings): void {
  const apply = (): void => {
    doc.documentElement.lang = strings.lang;
    doc.title = strings.ui("loading.title");
  };
  apply();
  strings.changes.on(apply);
}
