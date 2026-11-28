import { Vector3 } from "three";
import { EXHIBITS, STAGES } from "../catalog";
import type { Runtime } from "../core/runtime";
import { HALLS, LOBBY, ROTUNDA, hallToWorld, plinthOf } from "../layout";
import type { Hall } from "../layout";
import { STATUS_COLOURS, STATUS_GLYPHS, el, ensureStyle } from "./dom";
import { itemRow } from "./items";
import { stationOf } from "./stations";
import type { Walker } from "./walk";

const STYLE_ID = "mm-map-style";
const STYLE = `
.mm-map { position: absolute; left: 12px; bottom: 64px; width: 300px; padding: 6px; box-sizing: border-box; border-radius: 10px;
  background: rgba(24, 18, 10, 0.86); color: #f6eed8; font: 600 13px system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif; pointer-events: auto; }
.mm-map > button { font: inherit; color: #1d1a14; background: #f4ecd4; border: 1px solid #b59a4a; border-radius: 6px; padding: 3px 10px; cursor: pointer; }
.mm-map .mm-map-field { position: relative; width: 288px; height: 288px; margin-top: 6px; }
.mm-map .mm-map-field svg { position: absolute; inset: 0; }
.mm-map button:focus-visible { outline: 3px solid #ffbf47; outline-offset: 2px; }
.mm-map .mm-marker { position: absolute; width: 11px; height: 11px; margin: -5.5px 0 0 -5.5px; padding: 0; border: 1px solid #1d1a14; border-radius: 50%;
  cursor: pointer; font-size: 0; }
.mm-map .mm-marker[data-kind="stage"] { border-radius: 2px; width: 9px; height: 9px; margin: -4.5px 0 0 -4.5px; }
.mm-map .mm-marker[data-status="running"] { background: ${STATUS_COLOURS.running}; }
.mm-map .mm-marker[data-status="paused"] { background: ${STATUS_COLOURS.paused}; }
.mm-map .mm-marker[data-status="notOperating"] { background: ${STATUS_COLOURS.notOperating}; }
.mm-map .mm-visitor { position: absolute; width: 0; height: 0; margin: -9px 0 0 -7px; border-left: 7px solid transparent; border-right: 7px solid transparent;
  border-bottom: 18px solid #ff5a3c; pointer-events: none; transform-origin: 50% 50%; }
`;

/** The map shows this many metres either side of the museum's centre. */
const EXTENT = 62;
const SIZE = 288;
const REFRESH_FRAMES = 10;
const SVG_NS = "http://www.w3.org/2000/svg";

/** Map pixels of a world point (x east, z south: north is up). */
export function toMap(x: number, z: number): { left: number; top: number } {
  return { left: ((x + EXTENT) / (2 * EXTENT)) * SIZE, top: ((z + EXTENT) / (2 * EXTENT)) * SIZE };
}

function hallOutline(doc: Document, hall: Hall): SVGElement {
  const corners = [
    hallToWorld(hall, hall.uMin, -hall.halfWidth),
    hallToWorld(hall, hall.uMax, -hall.halfWidth),
    hallToWorld(hall, hall.uMax, hall.halfWidth),
    hallToWorld(hall, hall.uMin, hall.halfWidth),
  ];
  const poly = doc.createElementNS(SVG_NS, "polygon");
  poly.setAttribute("points", corners.map((c) => `${toMap(c.x, c.z).left.toFixed(1)},${toMap(c.x, c.z).top.toFixed(1)}`).join(" "));
  poly.setAttribute("fill", `#${hall.theme.wall.toString(16).padStart(6, "0")}`);
  poly.setAttribute("stroke", `#${hall.theme.accent.toString(16).padStart(6, "0")}`);
  poly.setAttribute("stroke-width", "1.5");
  poly.setAttribute("fill-opacity", "0.75");
  return poly;
}

/**
 * The minimap (R09): the building, all 40 exhibits, all 30 stages and the visitor. Every marker is a button, so it is
 * reachable by keyboard; activating one walks the visitor there. A marker's colour and its glyph in the label follow the
 * registry, so an item shows up as running as soon as it is built.
 */
export class Minimap {
  private readonly root: HTMLElement;
  private readonly field: HTMLElement;
  private readonly visitor: HTMLElement;
  private readonly markers = new Map<string, HTMLButtonElement>();
  private readonly toggle: HTMLButtonElement;
  private readonly heading = new Vector3();

  constructor(
    private readonly rt: Runtime,
    private readonly walker: Walker,
  ) {
    const layer = rt.ui.layer("minimap");
    const doc = layer.element.ownerDocument;
    ensureStyle(doc, STYLE_ID, STYLE);

    const svg = doc.createElementNS(SVG_NS, "svg");
    svg.setAttribute("viewBox", `0 0 ${SIZE} ${SIZE}`);
    svg.setAttribute("width", String(SIZE));
    svg.setAttribute("height", String(SIZE));
    svg.setAttribute("aria-hidden", "true");
    for (const hall of [LOBBY, ...HALLS]) svg.append(hallOutline(doc, hall));
    const rotunda = doc.createElementNS(SVG_NS, "circle");
    const centre = toMap(0, 0);
    rotunda.setAttribute("cx", String(centre.left));
    rotunda.setAttribute("cy", String(centre.top));
    rotunda.setAttribute("r", String((ROTUNDA.radius / (2 * EXTENT)) * SIZE));
    rotunda.setAttribute("fill", "#5b5346");
    rotunda.setAttribute("stroke", "#c9a24b");
    rotunda.setAttribute("stroke-width", "1.5");
    svg.append(rotunda);

    this.field = el(doc, "div", { class: "mm-map-field" });
    this.field.append(svg);
    for (const id of [...EXHIBITS.map((e) => e.id), ...STAGES.map((s) => s.id)]) {
      const spot = id.startsWith("E") ? plinthOf(id) : stationOf(id);
      if (spot === undefined) continue;
      const at = toMap(spot.x, spot.z);
      const marker = el(doc, "button", { type: "button", class: "mm-marker" });
      marker.dataset.id = id;
      marker.dataset.kind = id.startsWith("E") ? "exhibit" : "stage";
      marker.style.left = `${at.left.toFixed(1)}px`;
      marker.style.top = `${at.top.toFixed(1)}px`;
      marker.addEventListener("click", () => {
        this.walker.go(id);
      });
      this.field.append(marker);
      this.markers.set(id, marker);
    }
    this.visitor = el(doc, "div", { class: "mm-visitor", role: "img" });
    this.field.append(this.visitor);

    this.toggle = el(doc, "button", { type: "button", "aria-expanded": "true" });
    this.toggle.addEventListener("click", () => {
      const open = this.field.hidden;
      this.field.hidden = !open;
      this.toggle.setAttribute("aria-expanded", String(open));
    });
    this.root = el(doc, "nav", { class: "mm-map" }, this.toggle, this.field);
    layer.element.append(this.root);

    rt.strings.changes.on(() => {
      this.labels();
    });
    this.labels();
    this.update(0);
  }

  /** The marker button of an item. */
  marker(id: string): HTMLButtonElement | undefined {
    return this.markers.get(id);
  }

  get element(): HTMLElement {
    return this.root;
  }

  /** The map is for walking: it stays out of the way of the guided tour. */
  setShown(shown: boolean): void {
    this.root.hidden = !shown;
  }

  private labels(): void {
    const { strings } = this.rt;
    this.toggle.textContent = strings.ui("map.title");
    this.toggle.title = strings.ui("map.toggle");
    this.toggle.setAttribute("aria-label", strings.ui("map.toggle"));
    this.root.setAttribute("aria-label", strings.ui("map.title"));
    this.visitor.setAttribute("aria-label", strings.ui("map.visitor"));
    this.visitor.title = strings.ui("map.visitor");
    for (const [id, marker] of this.markers) this.label(id, marker);
  }

  private label(id: string, marker: HTMLButtonElement): void {
    const { strings } = this.rt;
    const row = itemRow(this.rt, id);
    const status = strings.ui(`status.${row.status}`);
    marker.title = `${id} ${row.name}: ${status}`;
    marker.setAttribute("aria-label", `${strings.ui("map.walkTo")} ${id} ${row.name} (${status} ${STATUS_GLYPHS[row.status]})`);
  }

  /** Call once per rendered frame: moves the visitor and, every few frames, refreshes the statuses. */
  update(frame: number): void {
    const { camera } = this.rt;
    const at = toMap(camera.position.x, camera.position.z);
    this.visitor.style.left = `${at.left.toFixed(1)}px`;
    this.visitor.style.top = `${at.top.toFixed(1)}px`;
    camera.getWorldDirection(this.heading);
    this.visitor.style.transform = `rotate(${Math.atan2(this.heading.x, -this.heading.z)}rad)`;
    if (frame % REFRESH_FRAMES !== 0) return;
    for (const [id, marker] of this.markers) {
      const status = this.rt.registry.status(id);
      if (marker.dataset.status === status) continue;
      marker.dataset.status = status;
      this.label(id, marker);
    }
  }
}
