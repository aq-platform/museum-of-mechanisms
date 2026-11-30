import { expect, it } from "vitest";
import { PerspectiveCamera, Vector3 } from "three";
import { overviewShot, finaleShot } from "./planner";
import { MACHINE, PLINTHS } from "../layout";
import { clear, exhibitShot, frameExhibit, projection } from "./geometry";

it("frames all 40 size limits throughout a 30 degree orbit at 16:9 and 4:3 with collider clearance", () => {
  for (const p of PLINTHS) {
    const planned = frameExhibit(p);
    const first = exhibitShot(planned, 0).position;
    const last = exhibitShot(planned, 1).position;
    const a = Math.atan2(first.z - p.z, first.x - p.x);
    const b = Math.atan2(last.z - p.z, last.x - p.x);
    const sweep = Math.atan2(Math.sin(b - a), Math.cos(b - a));
    expect(sweep * 180 / Math.PI).toBeGreaterThanOrEqual(30 - 1e-10);
    expect(exhibitShot(planned, 0, true)).toEqual(exhibitShot(planned, 1, true));
    for (let i = 0; i <= 60; i++) {
      const shot = exhibitShot(planned, i / 60);
      expect(clear(shot.position), `${p.id} clearance`).toBe(true);
      for (const aspect of [16 / 9, 4 / 3]) for (const box of [p.sizeLimit.assembled, p.sizeLimit.exploded]) {
        const result = projection(shot, p, box, aspect);
        expect(result.inside, `${p.id} frame ${i}`).toBe(true);
        expect(result.height, `${p.id} height ${i}`).toBeGreaterThanOrEqual(0.4);
      }
    }
  }
}, 120000);

it("reserves clearance below the actual balcony slab as well as above it", () => {
  expect(clear({ x: 15, y: 4.42, z: 0 })).toBe(false);
  expect(clear({ x: 15, y: 4.3, z: 0 })).toBe(true);
});

it("keeps the whole machine in the overview and finale at both aspect ratios", () => {
  for (let i = 0; i <= 60; i++) for (const shot of [overviewShot(i / 60, false), finaleShot(i / 60)]) {
    expect(clear(shot.position)).toBe(true);
    for (const aspect of [16 / 9, 4 / 3]) {
      const camera = new PerspectiveCamera(shot.fov, aspect, 0.1, 500);
      camera.position.copy(shot.position);
      camera.lookAt(shot.target.x, shot.target.y, shot.target.z);
      camera.updateMatrixWorld();
      for (let angle = 0; angle < Math.PI * 2; angle += Math.PI / 60) for (const y of [0, MACHINE.height]) {
        const c = new Vector3(MACHINE.radius * Math.cos(angle), y, MACHINE.radius * Math.sin(angle)).project(camera);
        expect(Math.abs(c.x)).toBeLessThanOrEqual(1);
        expect(Math.abs(c.y)).toBeLessThanOrEqual(1);
      }
    }
  }
});
