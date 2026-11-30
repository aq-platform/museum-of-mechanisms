/** Small DOM helpers shared by the interface panels. */

export type Child = Node | string;

export function el<K extends keyof HTMLElementTagNameMap>(
  doc: Document,
  tag: K,
  props: Readonly<Record<string, string>> = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const node = doc.createElement(tag);
  for (const [k, v] of Object.entries(props)) node.setAttribute(k, v);
  node.append(...children);
  return node;
}

/** Adds a `<style>` once per document, under `id`. */
export function ensureStyle(doc: Document, id: string, css: string): void {
  if (doc.getElementById(id) !== null) return;
  const style = doc.createElement("style");
  style.id = id;
  style.textContent = css;
  doc.head.appendChild(style);
}

/** The colour of each status, for markers and dots. */
export const STATUS_COLOURS = { running: "#5fcf6a", paused: "#f0b73c", notOperating: "#8d8d8d" } as const;

/** A shape for each status as well as a colour, so the status does not rely on colour alone. */
export const STATUS_GLYPHS = { running: "▶", paused: "❚❚", notOperating: "✕" } as const;
