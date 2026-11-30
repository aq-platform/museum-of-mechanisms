import { EXHIBITS, STAGES } from "../catalog";
import type { Shortcuts } from "../core/shortcuts";
import type { Strings } from "../core/strings";
import { el } from "./dom";
import type { Passport } from "./passport";
import { PASSPORT_TOTAL } from "./passport";

const KEY_LABELS: Readonly<Record<string, string>> = { ArrowLeft: "←", ArrowRight: "→", ArrowUp: "↑", ArrowDown: "↓", Escape: "Esc" };

/** What the help overlay shows for a normalised key: letters in capitals, arrows as arrows. */
export function keyLabel(key: string): string {
  return KEY_LABELS[key] ?? (key.length === 1 ? key.toUpperCase() : key);
}

/** The help overlay body: every shortcut in the registry, reserved ones first (R11). */
export function helpContent(doc: Document, strings: Strings, shortcuts: Shortcuts): Node {
  const rows = shortcuts.list().map((s) => el(doc, "tr", {}, el(doc, "td", {}, el(doc, "kbd", {}, keyLabel(s.key))), el(doc, "td", {}, strings.ui(s.descriptionKey))));
  const head = el(doc, "tr", {}, el(doc, "th", { scope: "col" }, strings.ui("help.key")), el(doc, "th", { scope: "col" }, strings.ui("help.action")));
  return el(doc, "table", {}, el(doc, "thead", {}, head), el(doc, "tbody", {}, ...rows));
}

interface Listed {
  readonly id: string;
}

function section(doc: Document, heading: string, items: readonly Listed[], row: (id: string) => Node): Node[] {
  return [el(doc, "h3", {}, heading), el(doc, "ul", {}, ...items.map((i) => row(i.id)))];
}

/** The About body: all 70 items with their one-line summaries (R28). Summaries for items without a strings file live in the UI strings. */
export function aboutContent(doc: Document, strings: Strings): Node {
  const row = (id: string): Node =>
    el(
      doc,
      "li",
      { "data-item": id },
      el(doc, "span", { class: "mm-id" }, id),
      el(doc, "span", {}, el(doc, "strong", {}, strings.itemName(id)), " ", strings.has(id, "summary") ? strings.get(id, "summary") : strings.ui(`about.summary.${id}`)),
    );
  return el(
    doc,
    "div",
    {},
    el(doc, "p", {}, strings.ui("about.intro")),
    ...section(doc, strings.ui("about.exhibits"), EXHIBITS, row),
    ...section(doc, strings.ui("about.stages"), STAGES, row),
  );
}

/** The passport body: which of the 70 items have been inspected (R12). */
export function passportContent(doc: Document, strings: Strings, passport: Passport): Node {
  const row = (id: string): Node => {
    const stamped = passport.has(id);
    return el(
      doc,
      "li",
      { "data-item": id, "data-stamped": String(stamped) },
      el(doc, "span", { class: "mm-id" }, id),
      el(doc, "span", {}, strings.itemName(id)),
      el(doc, "span", { class: "mm-note" }, `${stamped ? "✓ " : ""}${strings.ui(stamped ? "passport.stamped" : "passport.notYet")}`),
    );
  };
  return el(
    doc,
    "div",
    {},
    el(doc, "p", { "data-progress": "" }, `${strings.ui("passport.progress")}: ${passport.count} / ${PASSPORT_TOTAL}`),
    ...section(doc, strings.ui("passport.exhibits"), EXHIBITS, row),
    ...section(doc, strings.ui("passport.stages"), STAGES, row),
  );
}
