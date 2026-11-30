import type { Runtime } from "../core/runtime";
import { STAGES } from "../catalog";
import { DIRECTORY_BOARD } from "../layout";
import { el, ensureStyle } from "../interface/dom";
import { setAttr, setText } from "../ui/dom";
import { menuSlot } from "../ui/menu";
import { TourController } from "./controller";

export class TourUi {
  constructor(rt: Runtime, controller: TourController) {
    const layer = rt.ui.layer("tour");
    const captions = rt.ui.layer("captions");
    const doc = layer.element.ownerDocument;
    ensureStyle(doc, "mm-tour-style", `
      .mm-tour { position:absolute;bottom:18px;left:50%;transform:translateX(-50%);max-width:90vw;
        color:#f6eed8;background:rgba(24,18,10,.94);padding:12px;border-radius:8px;font:15px system-ui;pointer-events:auto }
      .mm-tour button { font:inherit;padding:6px 12px;margin:3px;background:#f4ecd4;color:#1d1a14;border:1px solid #b59a4a;border-radius:4px }
      .mm-tour button:focus-visible,.mm-tour-lobby:focus-visible {outline:3px solid #ffbf47;outline-offset:3px}
      .mm-tour progress {width:100%}.mm-tour-stops{display:flex;gap:2px;margin:4px 0}.mm-tour-stops span{flex:1;height:6px;background:#807661}
      .mm-tour-stops [aria-current=true]{background:#ffbf47}
      .mm-tour-caption{position:absolute;bottom:150px;left:50%;transform:translateX(-50%);padding:8px 14px;background:rgba(24,18,10,.94);color:#f6eed8;font:17px system-ui;text-align:center}
      .mm-tour-lobby{position:absolute;left:16px;top:72px;padding:12px;pointer-events:auto;font:17px system-ui;background:#f4ecd4;color:#1d1a14;border:2px solid #b59a4a;border-radius:6px}
      [hidden].mm-tour,[hidden].mm-tour-lobby,[hidden].mm-tour-caption {display:none}
    `);
    const caption = el(doc, "div", { class: "mm-tour-caption", role: "status", "aria-live": "polite" });
    captions.element.append(caption);
    const panel = el(doc, "section", { class: "mm-tour" });
    const controls = new Map<string, HTMLButtonElement>();
    const button = (key: string, action: () => void): HTMLButtonElement => {
      const node = el(doc, "button", { type: "button", "data-action": key });
      node.addEventListener("click", action);
      controls.set(key, node);
      return node;
    };
    const pause = button("pause", () => controller.pause());
    panel.append(button("previous", () => controller.move(-1)), pause, button("next", () => controller.move(1)));
    for (const speed of [1, 2, 4]) panel.append(button(`speed${speed}`, () => rt.sim.setTimeScale(speed)));
    panel.append(button("exit", () => rt.mode.free()));
    const progress = el(doc, "progress", { max: "74", value: "0" });
    const markers = el(doc, "div", { class: "mm-tour-stops", "aria-hidden": "true" });
    for (let i = 0; i < 74; i++) markers.append(el(doc, "span", { title: `T${String(i).padStart(2, "0")}` }));
    panel.append(progress, markers);
    layer.element.append(panel);
    const menu = button("start", () => rt.tour.startAt(0));
    menuSlot(rt.ui, "tour").append(menu);
    const lobby = el(doc, "button", { type: "button", class: "mm-tour-lobby" });
    lobby.addEventListener("click", () => rt.tour.startAt(0));
    layer.element.append(lobby);

    const keys: [string, () => void][] = [["Space", () => controller.pause()], ["ArrowLeft", () => controller.move(-1)], ["ArrowRight", () => controller.move(1)]];
    for (const speed of [1, 2, 4]) keys.push([String(speed), () => rt.sim.setTimeScale(speed)]);
    for (const [key, action] of keys) rt.shortcuts.bind(key, { down: (event) => {
      if (rt.mode.state.name === "tour" && !event.repeat) action();
    } });

    const refresh = (): void => {
      const active = rt.mode.state.name === "tour";
      panel.hidden = !active;
      caption.hidden = !active;
      lobby.hidden = rt.mode.state.name !== "free" || Math.hypot(rt.camera.position.x - DIRECTORY_BOARD.x, rt.camera.position.z - DIRECTORY_BOARD.z) > DIRECTORY_BOARD.panelRange;
      setText(lobby, rt.strings.ui("tour.start"));
      for (const [key, node] of controls) {
        const label = key === "pause" && rt.tour.status === "paused" ? "resume" : key;
        setText(node, rt.strings.ui(`tour.${label}`));
      }
      for (const speed of [1, 2, 4]) setAttr(controls.get(`speed${speed}`)!, "aria-pressed", String(rt.sim.timeScale === speed));
      const stop = rt.tour.currentStop;
      const id = stop !== null && stop > 0 && stop <= 40 ? `E${String(stop).padStart(2, "0")}` : stop !== null && stop >= 42 && stop <= 71 ? `M${String(stop - 41).padStart(2, "0")}` : stop === 72 ? controller.followStage : null;
      let text = id === null ? rt.strings.ui(stop === 0 ? "tour.lobby" : stop === 73 ? "tour.finale" : stop === 72 ? "tour.follow" : "tour.overview") : `${id} — ${rt.strings.itemName(id)}${rt.registry.isOperating(id) ? "" : ` — ${rt.strings.ui("status.notOperating")}`}`;
      if (id?.startsWith("M")) text += ` — ${rt.strings.ui("marble.passes")}: ${rt.registry.passCount(id)}`;
      if (rt.tour.status === "finished") {
        const exhibits = new Set(rt.tour.log.filter((l) => l.subject?.startsWith("E") && l.operating).map((l) => l.subject)).size;
        const stages = STAGES.filter((s) => controller.operatingStages.has(s.id)).length;
        text = rt.strings.ui("tour.closing").replace("{exhibits}", String(exhibits)).replace("{stages}", String(stages));
      }
      setText(caption, text);
      progress.value = stop === null ? 0 : stop + 1;
      setAttr(progress, "aria-label", `${rt.strings.ui("tour.progress")}: T${String(stop ?? 0).padStart(2, "0")} / T73`);
      for (const [i, marker] of [...markers.children].entries()) setAttr(marker, "aria-current", String(i === stop));
    };
    rt.frames.on(refresh);
    rt.tour.changes.on(refresh);
    rt.mode.changes.on(refresh);
    rt.strings.changes.on(refresh);
    refresh();
  }
}
