import { Raycaster, Vector2, Vector3 } from "three";
import type { Mesh, Object3D } from "three";
import type { System } from "../core/boot";
import { BODY } from "../building/world";

/** Radians of turn per pixel of mouse drag. */
const LOOK_SPEED = 0.0025;
/** A press that moves less than this many pixels, and ends within `CLICK_MS`, is a click. */
const CLICK_PIXELS = 6;
const CLICK_MS = 450;

/** Free roam: WASD, drag to look, click the floor to walk there. */
export const system: System = {
  name: "player",
  order: -10,
  init(ctx) {
    const { visitor, camera, mode, shortcuts, frames } = ctx;
    const canvas = ctx.view.renderer.domElement;
    const held = { w: false, a: false, s: false, d: false };
    for (const key of ["w", "a", "s", "d"] as const) {
      shortcuts.bind(key, {
        down: () => {
          held[key] = true;
        },
        up: () => {
          held[key] = false;
        },
      });
    }
    window.addEventListener("blur", () => {
      held.w = held.a = held.s = held.d = false;
    });

    const place = (): void => {
      camera.position.set(visitor.pose.x, visitor.pose.y + BODY.eyeHeight, visitor.pose.z);
      camera.rotation.set(visitor.pose.pitch, visitor.pose.yaw, 0, "YXZ");
    };

    /** Hands the camera's current view to the visitor, who settles onto the floor below. */
    const takeOver = (): void => {
      const look = camera.getWorldDirection(new Vector3());
      visitor.enterAt({
        x: camera.position.x,
        z: camera.position.z,
        eyeY: camera.position.y,
        yaw: Math.atan2(-look.x, -look.z),
        pitch: Math.asin(Math.max(-1, Math.min(1, look.y))),
      });
    };

    mode.changes.on((state) => {
      if (state.name === "free") takeOver();
    });

    frames.on(({ dt }) => {
      if (mode.state.name !== "free") return;
      visitor.update(dt, {
        forward: (held.w ? 1 : 0) - (held.s ? 1 : 0),
        strafe: (held.d ? 1 : 0) - (held.a ? 1 : 0),
      });
      place();
    });

    // Drag to look; a short press without movement walks to the floor point under the pointer.
    canvas.style.touchAction = "none";
    let press: { id: number; x: number; y: number; at: number; moved: number } | null = null;
    canvas.addEventListener("pointerdown", (e) => {
      if (e.button !== 0 || mode.state.name !== "free") return;
      press = { id: e.pointerId, x: e.clientX, y: e.clientY, at: performance.now(), moved: 0 };
      canvas.setPointerCapture(e.pointerId);
    });
    canvas.addEventListener("pointermove", (e) => {
      if (press === null || e.pointerId !== press.id) return;
      const dx = e.clientX - press.x;
      const dy = e.clientY - press.y;
      press.x = e.clientX;
      press.y = e.clientY;
      press.moved += Math.abs(dx) + Math.abs(dy);
      if (press.moved > CLICK_PIXELS) visitor.look(-dx * LOOK_SPEED, -dy * LOOK_SPEED);
    });
    const raycaster = new Raycaster();
    const pickables: Mesh[] = [];
    const walkToPoint = (clientX: number, clientY: number): void => {
      const rect = canvas.getBoundingClientRect();
      raycaster.setFromCamera(new Vector2(((clientX - rect.left) / rect.width) * 2 - 1, -(((clientY - rect.top) / rect.height) * 2 - 1)), camera);
      pickables.length = 0;
      ctx.scene.traverseVisible((o: Object3D) => {
        if ((o as Mesh).isMesh === true) pickables.push(o as Mesh);
      });
      // The nearest thing under the pointer must be a floor: a click on a wall or an exhibit does nothing.
      const hit = raycaster.intersectObjects(pickables, false)[0];
      if (hit !== undefined && hit.object.userData.walkable === true) visitor.walkTo({ x: hit.point.x, z: hit.point.z, y: hit.point.y });
    };
    canvas.addEventListener("pointerup", (e) => {
      if (press === null || e.pointerId !== press.id) return;
      const p = press;
      press = null;
      if (p.moved <= CLICK_PIXELS && performance.now() - p.at <= CLICK_MS && mode.state.name === "free") walkToPoint(e.clientX, e.clientY);
    });
    canvas.addEventListener("pointercancel", () => {
      press = null;
    });

    if (mode.state.name === "free") place();
  },
};
