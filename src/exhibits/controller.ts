import { Raycaster, Vector2, Vector3 } from "three";
import type { Runtime } from "../core/runtime";
import type { UiLayer } from "../core/ui-layers";
import { distanceToRect, footprint } from "../layout";
import type { ExhibitHost } from "./host";
import { Highlighter, pickPart } from "./hover";
import type { PartHit, PartRef } from "./hover";
import { ExhibitPanel } from "./panel";

/** In free roam an exhibit's panel appears when the visitor is within this distance of its plinth, in metres. */
export const PANEL_RANGE = 4.5;
/** In free roam the centre-screen ray reaches this far, in metres. */
export const HOVER_RANGE = 6;
/** Panels and readouts refresh every this many frames. */
const REFRESH_FRAMES = 6;

/**
 * Runs the visitor-facing side of the exhibits each frame: which exhibit is in focus, its panel, and the part under
 * the pointer (R05). Free roam uses the centre of the screen; Inspect uses the mouse.
 */
export class ExhibitController {
  private readonly panels = new Map<string, ExhibitPanel>();
  private readonly highlighter = new Highlighter();
  private readonly raycaster = new Raycaster();
  private readonly pointer = new Vector2();
  private pointerClient: { x: number; y: number } | null = null;
  private pointerActive = false;
  private readonly layer: UiLayer;
  private readonly tooltip: HTMLElement;
  private focusedHost: ExhibitHost | null = null;
  private hit: PartHit | null = null;
  private readonly projected = new Vector3();

  constructor(
    private readonly rt: Runtime,
    private readonly hosts: readonly ExhibitHost[],
    private readonly pointerTarget: HTMLElement,
  ) {
    this.layer = rt.ui.layer("exhibits");
    const doc = this.layer.element.ownerDocument;
    this.tooltip = doc.createElement("div");
    this.tooltip.setAttribute("role", "tooltip");
    this.tooltip.style.cssText =
      "position:absolute;display:none;padding:3px 8px;border-radius:4px;background:rgba(24,18,10,0.92);color:#f6eed8;font:14px system-ui,sans-serif;pointer-events:none";
    this.layer.element.appendChild(this.tooltip);
    pointerTarget.addEventListener("pointermove", (e) => {
      this.setPointer(e.clientX, e.clientY);
    });
    pointerTarget.addEventListener("pointerleave", () => {
      this.pointerActive = false;
    });
    for (const host of hosts) {
      host.changes.on((change) => {
        if (change === "cutaway") this.highlighter.clear();
      });
    }
  }

  /** The exhibit whose panel is shown, if any. */
  get focused(): ExhibitHost | null {
    return this.focusedHost;
  }

  /** The part under the pointer or the screen centre, if any. */
  get hovered(): PartHit | null {
    return this.hit;
  }

  panelOf(id: string): ExhibitPanel | undefined {
    return this.panels.get(id);
  }

  /** The mouse position in client pixels, for Inspect hover. */
  setPointer(clientX: number, clientY: number): void {
    const rect = this.pointerTarget.getBoundingClientRect();
    const w = rect.width > 0 ? rect.width : window.innerWidth;
    const h = rect.height > 0 ? rect.height : window.innerHeight;
    this.pointer.set(((clientX - rect.left) / w) * 2 - 1, -((clientY - rect.top) / h) * 2 + 1);
    this.pointerClient = { x: clientX, y: clientY };
    this.pointerActive = true;
  }

  /** Call once per rendered frame, after the simulation has stepped. */
  update(frame: number): void {
    const { rt } = this;
    const mode = rt.mode.state;
    this.focusedHost = mode.name === "tour" ? null : mode.name === "inspect" ? this.hostOf(mode.target) : this.nearest();
    this.showPanels(mode.name === "inspect", frame);
    this.updateHover(mode.name);
  }

  private hostOf(id: string | null): ExhibitHost | null {
    return this.hosts.find((h) => h.id === id) ?? null;
  }

  private nearest(): ExhibitHost | null {
    const p = this.rt.camera.position;
    let best: ExhibitHost | null = null;
    let bestDistance = PANEL_RANGE;
    for (const host of this.hosts) {
      const d = distanceToRect({ x: p.x, z: p.z }, footprint(host.plinth));
      if (d < bestDistance) {
        best = host;
        bestDistance = d;
      }
    }
    return best;
  }

  private showPanels(docked: boolean, frame: number): void {
    const focus = this.focusedHost;
    for (const [id, panel] of this.panels) panel.element.hidden = focus?.id !== id;
    if (focus === null) return;
    let panel = this.panels.get(focus.id);
    if (panel === undefined) {
      panel = new ExhibitPanel(this.rt, focus, this.layer.element);
      this.panels.set(focus.id, panel);
    }
    panel.element.hidden = false;
    if (frame % REFRESH_FRAMES === 0) panel.refresh();
    const style = panel.element.style;
    if (docked) {
      style.left = "auto";
      style.right = "16px";
      style.top = "16px";
      return;
    }
    // Free roam: beside the plinth, wherever it appears on screen.
    this.projected.set(focus.plinth.x, focus.plinth.plinth.height + 1.2, focus.plinth.z).project(this.rt.camera);
    if (this.projected.z > 1) {
      panel.element.hidden = true;
      return;
    }
    const width = window.innerWidth;
    const height = window.innerHeight;
    const x = (this.projected.x * 0.5 + 0.5) * width + 40;
    const y = (-this.projected.y * 0.5 + 0.5) * height - 60;
    style.right = "auto";
    style.left = `${Math.round(Math.min(Math.max(8, x), Math.max(8, width - 336)))}px`;
    style.top = `${Math.round(Math.min(Math.max(8, y), Math.max(8, height - 240)))}px`;
  }

  /** The hovered part, then the parts a showpiece's how-it-works step is pointing at. */
  private lit(hit: PartHit | null): PartRef[] {
    const parts: PartRef[] = hit === null ? [] : [hit];
    for (const host of this.hosts) {
      for (const partId of host.highlightedParts) {
        if (!parts.some((p) => p.host === host && p.partId === partId)) parts.push({ host, partId });
      }
    }
    return parts;
  }

  private updateHover(mode: "free" | "tour" | "inspect"): void {
    const { rt, raycaster } = this;
    let hit: PartHit | null = null;
    if (mode === "free") {
      raycaster.setFromCamera(new Vector2(0, 0), rt.camera);
      raycaster.far = HOVER_RANGE;
      hit = pickPart(this.hosts, raycaster);
    } else if (mode === "inspect" && this.focusedHost !== null && this.pointerActive) {
      raycaster.setFromCamera(this.pointer, rt.camera);
      raycaster.far = Infinity;
      hit = pickPart([this.focusedHost], raycaster);
    }
    this.hit = hit;
    this.highlighter.setAll(this.lit(hit));
    if (hit === null) {
      this.tooltip.style.display = "none";
      return;
    }
    this.tooltip.textContent = rt.strings.get(hit.host.id, `part.${hit.partId}`);
    this.tooltip.style.display = "block";
    const at = mode === "inspect" && this.pointerClient !== null ? this.pointerClient : { x: window.innerWidth / 2, y: window.innerHeight / 2 };
    this.tooltip.style.left = `${Math.round(at.x + 14)}px`;
    this.tooltip.style.top = `${Math.round(at.y + 18)}px`;
  }
}
