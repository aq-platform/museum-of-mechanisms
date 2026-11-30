import { BoxGeometry, CanvasTexture, Group, Mesh, MeshBasicMaterial, PlaneGeometry, SRGBColorSpace } from "three";
import type { ItemStatus } from "../core/registry";
import type { Runtime } from "../core/runtime";
import { DIRECTORY_BOARD } from "../layout";
import { STATUS_COLOURS, STATUS_GLYPHS, el, ensureStyle } from "./dom";
import { ITEM_IDS, itemRow, itemRows } from "./items";
import type { Walker } from "./walk";

const STYLE_ID = "mm-directory-style";
const STYLE = `
.mm-directory { position: absolute; top: 16px; left: 16px; width: 400px; max-height: max(200px, calc(100vh - 440px)); overflow: auto; box-sizing: border-box;
  padding: 12px 14px; border-radius: 8px; background: rgba(24, 18, 10, 0.94); color: #f6eed8; pointer-events: auto;
  font: 14px/1.35 system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif; }
.mm-directory button:focus-visible { outline: 3px solid #ffbf47; outline-offset: 2px; }
.mm-directory h2 { margin: 0 0 8px; font-size: 17px; }
.mm-directory ul { list-style: none; margin: 0; padding: 0; }
.mm-directory li { display: grid; grid-template-columns: 1.6em 1fr auto; gap: 0 8px; padding: 6px 0; border-top: 1px solid rgba(255, 255, 255, 0.14); }
.mm-directory .mm-glyph { grid-row: span 2; text-align: center; font-size: 12px; padding-top: 3px; }
.mm-directory .mm-title { font-weight: 600; }
.mm-directory .mm-summary { grid-column: 2 / span 2; color: #cdbf9a; font-size: 13px; }
.mm-directory .mm-state { grid-column: 2; font-size: 12px; }
.mm-directory button { grid-column: 3; grid-row: 1; font: 600 12px system-ui, sans-serif; color: #1d1a14; background: #f4ecd4;
  border: 1px solid #b59a4a; border-radius: 4px; padding: 2px 8px; cursor: pointer; }
`;

const CANVAS = { width: 2048, height: 1024 } as const;
const COLUMNS = 3;
const ROWS = 24;
const HEADER = 112;
const MARGIN = 36;
const FONT = 'system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif';

/**
 * The lobby directory board (R10): a board on the lobby wall that lists all 70 items with a live status, and beside it the
 * same list as a panel that opens when the visitor stands near the board, with each item's one-line summary (R28) and a
 * button that walks there. Both read the registry, so an item that is built later is listed as running, and one that is
 * not built is listed as not operating. The board is unlit, so it reads the same in day and night lighting (R08).
 */
export class Directory {
  readonly group = new Group();
  private readonly canvas: HTMLCanvasElement;
  private readonly texture: CanvasTexture;
  private readonly panel: HTMLElement;
  private readonly list: HTMLElement;
  private readonly rows = new Map<string, { glyph: HTMLElement; state: HTMLElement; item: HTMLElement }>();
  private signature = "";
  private lastStatus = new Map<string, ItemStatus>();

  constructor(
    private readonly rt: Runtime,
    private readonly walker: Walker,
  ) {
    const b = DIRECTORY_BOARD;
    const { materials } = rt;
    this.group.name = "directory board";
    this.group.position.set(b.x, b.centreY, b.z);
    this.group.rotation.y = b.yaw;

    const backing = new Mesh(new BoxGeometry(b.width + 0.3, b.height + 0.3, 0.08), materials.get("wood"));
    backing.position.z = 0.06;
    const frame = (w: number, h: number, x: number, y: number): Mesh => {
      const m = new Mesh(new BoxGeometry(w, h, 0.05), materials.get("brass"));
      m.position.set(x, y, 0.11);
      return m;
    };
    this.canvas = rt.ui.layer("directory").element.ownerDocument.createElement("canvas");
    this.canvas.width = CANVAS.width;
    this.canvas.height = CANVAS.height;
    this.texture = new CanvasTexture(this.canvas);
    this.texture.colorSpace = SRGBColorSpace;
    const face = new Mesh(new PlaneGeometry(b.width, b.height), new MeshBasicMaterial({ map: this.texture, toneMapped: false }));
    face.position.z = 0.105;
    this.group.add(
      backing,
      face,
      frame(b.width + 0.3, 0.1, 0, b.height / 2 + 0.1),
      frame(b.width + 0.3, 0.1, 0, -b.height / 2 - 0.1),
      frame(0.1, b.height + 0.3, -b.width / 2 - 0.1, 0),
      frame(0.1, b.height + 0.3, b.width / 2 + 0.1, 0),
    );
    for (const m of this.group.children) m.receiveShadow = true;
    rt.scene.add(this.group);

    const layer = rt.ui.layer("directory");
    const doc = layer.element.ownerDocument;
    ensureStyle(doc, STYLE_ID, STYLE);
    this.list = el(doc, "ul");
    this.panel = el(doc, "section", { class: "mm-directory" });
    this.panel.hidden = true;
    layer.element.append(this.panel);

    rt.strings.changes.on(() => {
      this.build();
      this.draw();
    });
    this.build();
    this.draw();
  }

  /** The panel is open: Free roam, near the board. */
  get panelOpen(): boolean {
    return !this.panel.hidden;
  }

  get element(): HTMLElement {
    return this.panel;
  }

  /** The list row of an item in the panel, for tests. */
  row(id: string): HTMLElement | undefined {
    return this.rows.get(id)?.item;
  }

  private build(): void {
    const { rt } = this;
    const doc = this.panel.ownerDocument;
    this.rows.clear();
    this.lastStatus.clear();
    this.list.replaceChildren();
    for (const id of ITEM_IDS) {
      const row = itemRow(rt, id);
      const glyph = el(doc, "span", { class: "mm-glyph", "aria-hidden": "true" });
      const walk = el(doc, "button", { type: "button", "aria-label": `${rt.strings.ui("directory.walk")}: ${id} ${row.name}` }, rt.strings.ui("directory.walk"));
      walk.addEventListener("click", () => {
        this.walker.go(id);
      });
      const state = el(doc, "span", { class: "mm-state" });
      const item = el(
        doc,
        "li",
        { "data-id": id },
        glyph,
        el(doc, "span", { class: "mm-title" }, `${id}  ${row.name}`),
        walk,
        state,
        el(doc, "span", { class: "mm-summary" }, row.summary ?? rt.strings.ui("directory.empty")),
      );
      this.list.append(item);
      this.rows.set(id, { glyph, state, item });
    }
    this.panel.replaceChildren(el(doc, "h2", {}, rt.strings.ui("directory.title")), this.list);
    this.refreshStatus();
  }

  private refreshStatus(): void {
    for (const [id, row] of this.rows) {
      const status = this.rt.registry.status(id);
      if (this.lastStatus.get(id) === status) continue;
      this.lastStatus.set(id, status);
      row.item.dataset.status = status;
      row.glyph.textContent = STATUS_GLYPHS[status];
      row.glyph.style.color = STATUS_COLOURS[status];
      row.state.textContent = this.rt.strings.ui(`status.${status}`);
      row.state.style.color = STATUS_COLOURS[status];
    }
  }

  /** Redraws the board texture from the current statuses. */
  private draw(): void {
    const { rt } = this;
    const ctx = this.canvas.getContext("2d");
    if (ctx === null) throw new Error("2D canvas is not available");
    const { width, height } = CANVAS;
    ctx.fillStyle = "#1c130b";
    ctx.fillRect(0, 0, width, height);
    ctx.textBaseline = "middle";
    ctx.textAlign = "left";
    ctx.fillStyle = "#e8c66a";
    ctx.font = `bold 64px ${FONT}`;
    ctx.fillText(rt.strings.ui("directory.title"), MARGIN, HEADER / 2);
    ctx.font = `30px ${FONT}`;
    let legendX = width - MARGIN;
    ctx.textAlign = "right";
    for (const status of ["notOperating", "paused", "running"] as const) {
      const text = `${STATUS_GLYPHS[status]} ${rt.strings.ui(`status.${status}`)}`;
      ctx.fillStyle = STATUS_COLOURS[status];
      ctx.fillText(text, legendX, HEADER / 2);
      legendX -= ctx.measureText(text).width + 48;
    }
    const columnWidth = (width - 2 * MARGIN) / COLUMNS;
    const rowHeight = (height - HEADER - MARGIN) / ROWS;
    ctx.textAlign = "left";
    ctx.font = `28px ${FONT}`;
    itemRows(rt).forEach((row, i) => {
      const x = MARGIN + Math.floor(i / ROWS) * columnWidth;
      const y = HEADER + (i % ROWS) * rowHeight + rowHeight / 2;
      ctx.fillStyle = STATUS_COLOURS[row.status];
      ctx.fillText(STATUS_GLYPHS[row.status], x, y);
      ctx.fillStyle = "#f4ead2";
      ctx.fillText(fit(ctx, `${row.id}  ${row.name}`, columnWidth - 100), x + 56, y);
    });
    this.texture.needsUpdate = true;
    this.signature = this.statusSignature();
  }

  private statusSignature(): string {
    return ITEM_IDS.map((id) => this.lastStatus.get(id)).join();
  }

  /** Call once per rendered frame: redraws only when a status changed. */
  update(frame: number): void {
    const { rt } = this;
    if (frame % 10 === 0) {
      this.refreshStatus();
      if (this.statusSignature() !== this.signature) this.draw();
    }
    const p = rt.camera.position;
    const near = Math.hypot(p.x - DIRECTORY_BOARD.x, p.z - DIRECTORY_BOARD.z) <= DIRECTORY_BOARD.panelRange;
    this.panel.hidden = !(near && rt.mode.state.name === "free");
  }
}

/** `text` cut short with an ellipsis to fit `maxWidth` pixels. */
function fit(ctx: CanvasRenderingContext2D, text: string, maxWidth: number): string {
  if (ctx.measureText(text).width <= maxWidth) return text;
  let s = text;
  while (s.length > 1 && ctx.measureText(`${s}…`).width > maxWidth) s = s.slice(0, -1);
  return `${s}…`;
}
