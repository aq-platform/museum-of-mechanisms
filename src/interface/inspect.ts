import { Vector3 } from "three";
import { isExhibitId, isStageId } from "../catalog";
import type { Runtime } from "../core/runtime";
import { cameraPosition, clampOrbit, exhibitFocus, stageFocus } from "./focus";
import type { Focus, OrbitState } from "./focus";
import { STATUS_COLOURS, el, ensureStyle } from "./dom";

const STYLE_ID = "mm-inspect-style";
const STYLE = `
.mm-inspect-bar { position: absolute; left: 50%; bottom: 14px; transform: translateX(-50%); display: flex; flex-wrap: wrap; gap: 6px;
  justify-content: center; padding: 6px 8px; border-radius: 10px; background: rgba(24, 18, 10, 0.88); pointer-events: auto; }
.mm-inspect-bar button, .mm-inspect-card button { font: 600 14px system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif; color: #1d1a14;
  background: #f4ecd4; border: 1px solid #b59a4a; border-radius: 6px; padding: 6px 10px; cursor: pointer; }
.mm-inspect-bar button:focus-visible, .mm-inspect-card button:focus-visible { outline: 3px solid #ffbf47; outline-offset: 2px; }
.mm-inspect-card { position: absolute; top: 16px; right: 16px; width: 320px; box-sizing: border-box; padding: 12px 14px; border-radius: 8px;
  background: rgba(24, 18, 10, 0.92); color: #f6eed8; font: 14px/1.35 system-ui, -apple-system, "Segoe UI", Roboto, Arial, sans-serif; pointer-events: auto; }
.mm-inspect-card h2 { margin: 0 0 4px; font-size: 16px; }
.mm-inspect-card p { margin: 6px 0; }
.mm-inspect-card .mm-status { color: #e0c36a; }
`;

/** Radians of orbit per pixel dragged. */
const DRAG_SPEED = 0.006;
/** Metres of distance per unit of wheel delta. */
const WHEEL_SPEED = 0.003;
/** A button press orbits this far, in radians, or moves this far, in metres. */
const STEP_ANGLE = 0.15;
const STEP_ZOOM = 0.4;
/** How quickly the shown view follows the wanted one, per second. */
const FOLLOW_RATE = 10;
const CARD_REFRESH_FRAMES = 6;

type ButtonSpec = readonly [key: string, change: (s: OrbitState) => void];
const BUTTONS: readonly ButtonSpec[] = [
  ["inspect.left", (s) => void (s.yaw -= STEP_ANGLE)],
  ["inspect.right", (s) => void (s.yaw += STEP_ANGLE)],
  ["inspect.up", (s) => void (s.pitch += STEP_ANGLE)],
  ["inspect.down", (s) => void (s.pitch -= STEP_ANGLE)],
  ["inspect.closer", (s) => void (s.distance -= STEP_ZOOM)],
  ["inspect.farther", (s) => void (s.distance += STEP_ZOOM)],
];

/**
 * Inspect mode (spec section 1): the camera focuses one exhibit or stage and orbits it. Drag, the wheel and the buttons
 * orbit and zoom within the limits of `focus.ts`. An exhibit shows its own panel (the exhibit controller docks it); a stage
 * shows a card with its placard, pass count and status. The camera is only ever placed from the orbit, so it cannot leave
 * the clear arc, and it takes the view when the mode starts: there is no flight through the building.
 */
export class InspectView {
  private focus: Focus | null = null;
  private id: string | null = null;
  private wanted: OrbitState = { yaw: 0, distance: 1, pitch: 0 };
  private shown: OrbitState = { yaw: 0, distance: 1, pitch: 0 };
  private readonly bar: HTMLElement;
  private readonly card: HTMLElement;
  private readonly cardTitle: HTMLElement;
  private readonly cardPlacard: HTMLElement;
  private readonly cardPasses: HTMLElement;
  private readonly cardStatus: HTMLElement;
  private readonly leave: HTMLButtonElement;
  private readonly buttons: HTMLButtonElement[] = [];
  private drag: { id: number; x: number; y: number } | null = null;
  private readonly look = new Vector3();

  constructor(
    private readonly rt: Runtime,
    canvas: HTMLElement,
    /** Leaves Inspect for Free roam. */
    private readonly onLeave: () => void,
  ) {
    const layer = rt.ui.layer("inspect");
    const doc = layer.element.ownerDocument;
    ensureStyle(doc, STYLE_ID, STYLE);

    this.bar = el(doc, "div", { class: "mm-inspect-bar", role: "toolbar" });
    for (const [key, change] of BUTTONS) {
      const b = el(doc, "button", { type: "button" });
      b.dataset.key = key;
      b.addEventListener("click", () => {
        change(this.wanted);
        this.limit();
      });
      this.bar.append(b);
      this.buttons.push(b);
    }
    this.leave = el(doc, "button", { type: "button" });
    this.leave.dataset.key = "inspect.leave";
    this.leave.addEventListener("click", this.onLeave);
    this.bar.append(this.leave);

    this.cardTitle = el(doc, "h2");
    this.cardPlacard = el(doc, "p");
    this.cardPasses = el(doc, "p");
    this.cardStatus = el(doc, "p", { class: "mm-status" });
    this.card = el(doc, "section", { class: "mm-inspect-card" }, this.cardTitle, this.cardPlacard, this.cardPasses, this.cardStatus);
    this.bar.hidden = true;
    this.card.hidden = true;
    layer.element.append(this.bar, this.card);

    canvas.addEventListener("pointerdown", (e) => {
      if (e.button !== 0 || this.focus === null || rt.mode.state.name !== "inspect") return;
      this.drag = { id: e.pointerId, x: e.clientX, y: e.clientY };
      canvas.setPointerCapture(e.pointerId);
    });
    canvas.addEventListener("pointermove", (e) => {
      if (this.drag === null || e.pointerId !== this.drag.id) return;
      this.wanted.yaw += (e.clientX - this.drag.x) * DRAG_SPEED;
      this.wanted.pitch += (e.clientY - this.drag.y) * DRAG_SPEED;
      this.drag.x = e.clientX;
      this.drag.y = e.clientY;
      this.limit();
    });
    const endDrag = (): void => {
      this.drag = null;
    };
    canvas.addEventListener("pointerup", endDrag);
    canvas.addEventListener("pointercancel", endDrag);
    canvas.addEventListener(
      "wheel",
      (e) => {
        if (this.focus === null || rt.mode.state.name !== "inspect") return;
        e.preventDefault();
        this.wanted.distance += e.deltaY * WHEEL_SPEED;
        this.limit();
      },
      { passive: false },
    );

    const labels = (): void => {
      for (const b of [...this.buttons, this.leave]) b.textContent = b.title = rt.strings.ui(b.dataset.key as string);
      this.bar.setAttribute("aria-label", rt.strings.ui("inspect.toolbar"));
      this.refreshCard();
    };
    rt.strings.changes.on(labels);
    labels();
  }

  /** The inspected item, or null outside Inspect. */
  get target(): string | null {
    return this.id;
  }

  /** The wanted orbit, for tests. */
  get orbit(): Readonly<OrbitState> {
    return this.wanted;
  }

  private limit(): void {
    if (this.focus !== null) this.wanted = clampOrbit(this.focus, this.wanted);
  }

  private enter(id: string): void {
    if (isExhibitId(id)) {
      this.focus = exhibitFocus(id) ?? null;
    } else if (isStageId(id)) {
      this.focus = stageFocus(this.rt.registry.list().find((m) => m.id === id)?.bounds);
    }
    this.id = id;
    this.drag = null;
    if (this.focus !== null) {
      this.wanted = { ...this.focus.start };
      this.shown = { ...this.focus.start };
      this.place();
    }
  }

  private place(): void {
    const { focus, rt } = this;
    if (focus === null) return;
    const p = cameraPosition(focus, this.shown);
    rt.camera.position.set(p.x, p.y, p.z);
    rt.camera.lookAt(this.look.set(focus.target.x, focus.target.y, focus.target.z));
  }

  /** Call once per rendered frame. */
  update(dt: number, frame: number): void {
    const mode = this.rt.mode.state;
    const target = mode.name === "inspect" ? mode.target : null;
    if (target === null) {
      this.id = null;
      this.focus = null;
      this.bar.hidden = true;
      this.card.hidden = true;
      return;
    }
    if (target !== this.id) this.enter(target);
    const focus = this.focus;
    if (focus === null) return;
    const k = 1 - Math.exp(-FOLLOW_RATE * Math.max(0, dt));
    this.shown.yaw += (this.wanted.yaw - this.shown.yaw) * k;
    this.shown.distance += (this.wanted.distance - this.shown.distance) * k;
    this.shown.pitch += (this.wanted.pitch - this.shown.pitch) * k;
    this.place();
    this.bar.hidden = false;
    this.card.hidden = !isStageId(target);
    if (!this.card.hidden && frame % CARD_REFRESH_FRAMES === 0) this.refreshCard();
  }

  private refreshCard(): void {
    const { rt, id } = this;
    if (id === null || !isStageId(id)) return;
    this.cardTitle.textContent = `${id}  ${rt.strings.itemName(id)}`;
    this.cardPlacard.textContent = rt.strings.has(id, "placard") ? rt.strings.get(id, "placard") : "";
    this.cardPasses.textContent = `${rt.strings.ui("inspect.passes")}: ${rt.registry.passCount(id)}`;
    const status = rt.registry.status(id);
    this.cardStatus.textContent = rt.strings.ui(`status.${status}`);
    this.cardStatus.style.color = STATUS_COLOURS[status];
  }
}
