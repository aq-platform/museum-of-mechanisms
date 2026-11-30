/** Small DOM helpers shared by the menu and its dialogs. */

export type Child = Node | string;

export function el<K extends keyof HTMLElementTagNameMap>(
  doc: Document,
  tag: K,
  props: Partial<Record<string, string>> = {},
  ...children: Child[]
): HTMLElementTagNameMap[K] {
  const node = doc.createElement(tag);
  for (const [k, v] of Object.entries(props)) if (v !== undefined) node.setAttribute(k, v);
  node.append(...children);
  return node;
}

/** Sets text only when it changed, so a per-frame refresh leaves a focused control and screen readers alone. */
export function setText(node: Node, text: string): void {
  if (node.textContent !== text) node.textContent = text;
}

export function setAttr(node: Element, name: string, value: string): void {
  if (node.getAttribute(name) !== value) node.setAttribute(name, value);
}

const STYLE_ID = "mm-menu-style";

const STYLE = `
.mm-menu { font: 14px/1.35 system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif; color: #f6eed8; }
.mm-menu button, .mm-menu select, .mm-menu input[type="range"] { font: inherit; }
.mm-menu button, .mm-menu select { color: #1d1a14; background: #f4ecd4; border: 1px solid #b59a4a; border-radius: 4px; padding: 5px 10px; cursor: pointer; }
.mm-menu button[aria-pressed="true"] { background: #e0b84a; }
.mm-menu .mm-menu-toggle { position: absolute; top: 12px; right: 180px; pointer-events: auto; border-radius: 999px; padding: 8px 16px; font-weight: 600;
  background: rgba(24, 18, 10, 0.88); color: #f6eed8; border-color: rgba(255, 255, 255, 0.4); }
.mm-menu .mm-menu-panel { position: absolute; top: 56px; right: 12px; width: 300px; box-sizing: border-box; max-height: calc(100vh - 72px); overflow: auto;
  padding: 12px 14px; border-radius: 8px; background: rgba(24, 18, 10, 0.94); pointer-events: auto; }
.mm-menu .mm-menu-panel[hidden], .mm-menu .mm-backdrop[hidden], .mm-menu [hidden] { display: none; }
.mm-menu h2 { margin: 0; font-size: 17px; }
.mm-menu .mm-row { display: flex; align-items: center; justify-content: space-between; gap: 10px; margin: 8px 0; }
.mm-menu .mm-row > span, .mm-menu .mm-row > label { color: #e0c36a; }
.mm-menu .mm-row input[type="range"] { flex: 1; min-width: 0; }
.mm-menu .mm-row output { min-width: 3.2em; text-align: right; font-variant-numeric: tabular-nums; }
.mm-menu .mm-actions { display: flex; flex-direction: column; gap: 6px; margin-top: 10px; }
.mm-menu .mm-slot:empty { display: none; }
.mm-menu .mm-slot { display: flex; flex-direction: column; gap: 6px; margin-top: 10px; }
.mm-menu .mm-backdrop { position: absolute; inset: 0; display: flex; align-items: center; justify-content: center; background: rgba(0, 0, 0, 0.55); pointer-events: auto; }
.mm-menu .mm-dialog { width: min(640px, calc(100vw - 32px)); max-height: calc(100vh - 48px); display: flex; flex-direction: column; box-sizing: border-box;
  padding: 14px 16px; border-radius: 8px; background: rgba(24, 18, 10, 0.97); }
.mm-menu .mm-dialog-head { display: flex; align-items: center; justify-content: space-between; gap: 12px; margin-bottom: 8px; }
.mm-menu .mm-dialog-body { overflow: auto; }
.mm-menu .mm-dialog h3 { margin: 12px 0 4px; font-size: 14px; color: #e0c36a; }
.mm-menu .mm-dialog ul { margin: 0; padding: 0; list-style: none; }
.mm-menu .mm-dialog li { display: grid; grid-template-columns: 3em 1fr; gap: 2px 8px; padding: 3px 0; border-top: 1px solid rgba(255, 255, 255, 0.08); }
.mm-menu .mm-dialog li .mm-id { color: #cdbf9a; font-variant-numeric: tabular-nums; }
.mm-menu .mm-dialog li .mm-note { grid-column: 2; color: #cdbf9a; font-size: 13px; }
.mm-menu .mm-dialog li[data-stamped="true"] .mm-note { color: #e0c36a; }
.mm-menu .mm-dialog table { border-collapse: collapse; width: 100%; }
.mm-menu .mm-dialog th { text-align: left; color: #e0c36a; font-weight: 600; }
.mm-menu .mm-dialog th, .mm-menu .mm-dialog td { padding: 4px 8px 4px 0; border-top: 1px solid rgba(255, 255, 255, 0.08); }
.mm-menu kbd { display: inline-block; min-width: 1.6em; padding: 1px 6px; text-align: center; border: 1px solid #b59a4a; border-radius: 4px; background: #2a2114; font: inherit; }
.mm-menu .mm-dialog-actions { margin-top: 10px; }
.mm-menu :focus-visible { outline: 3px solid #ffbf47; outline-offset: 2px; }
`;

export function ensureStyle(doc: Document): void {
  if (doc.getElementById(STYLE_ID) !== null) return;
  const style = doc.createElement("style");
  style.id = STYLE_ID;
  style.textContent = STYLE;
  doc.head.appendChild(style);
}
