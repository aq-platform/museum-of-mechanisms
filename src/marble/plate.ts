import { BoxGeometry, Group, Mesh, MeshBasicMaterial, PlaneGeometry } from "three";
import type { Material } from "three";
import { MONO_STACK, createTextTexture } from "../core/text-texture";
import type { TextTexture, TextTextureOptions } from "../core/text-texture";
import type { Runtime } from "../core/runtime";
import type { PlateSpec } from "./types";

/** Sizes in metres of the three panels the framework hangs on every stage. */
export const PLATE_SIZE = {
  plate: { width: 0.36, height: 0.16 },
  placard: { width: 0.9, height: 0.62 },
  counter: { width: 0.36, height: 0.16 },
} as const;

const GAP = 0.04;

export interface StagePlate {
  readonly group: Group;
  /** Redraws the pass counter when the count changed. Cheap otherwise. */
  update(): void;
  dispose(): void;
}

/**
 * The brass number plate, the placard and the pass counter of one stage (R01), from its strings file: `name` and
 * `placard` in `src/strings/<id>.ts`, and `marble.passes` in `ui.ts`. The placard and counter redraw on a language change.
 */
export function createStagePlate(rt: Runtime, id: string, spec: PlateSpec, passCount: () => number): StagePlate {
  const group = new Group();
  group.name = `${id} plate`;
  group.position.set(spec.position.x, spec.position.y, spec.position.z);
  group.rotation.y = spec.yaw;

  const textures: TextTexture[] = [];
  const board = (width: number, height: number, depth: number, material: Material, x: number, y: number): void => {
    const mesh = new Mesh(new BoxGeometry(width, height, depth), material);
    mesh.position.set(x, y, 0);
    mesh.receiveShadow = true;
    group.add(mesh);
  };
  const face = (text: string, width: number, height: number, x: number, y: number, z: number, options: TextTextureOptions): TextTexture => {
    const tt = createTextTexture(text, options);
    const mesh = new Mesh(new PlaneGeometry(width, height), new MeshBasicMaterial({ map: tt.texture, transparent: true }));
    mesh.position.set(x, y, z);
    group.add(mesh);
    textures.push(tt);
    return tt;
  };

  const { plate, placard, counter } = PLATE_SIZE;
  const brass = rt.materials.get("brass");
  const placardY = -(plate.height / 2 + GAP + placard.height / 2);
  const counterX = plate.width / 2 + GAP + counter.width / 2;
  const brassText = { width: 256, height: 114, align: "center", color: "#2b1d08", family: MONO_STACK, bold: true } as const;

  board(plate.width, plate.height, 0.012, brass, 0, 0);
  face(id, plate.width * 0.94, plate.height * 0.8, 0, 0, 0.0065, { ...brassText, fontSize: 84, padding: 14 });

  board(placard.width, placard.height, 0.02, rt.materials.get("wood"), 0, placardY);
  const placardText = (): string => `${id}  ${rt.strings.get(id, "name")}\n${rt.strings.get(id, "placard")}`;
  const placardFace = face(placardText(), placard.width * 0.96, placard.height * 0.96, 0, placardY, 0.0105, {
    width: 768,
    height: 528,
    fontSize: 31,
    color: "#f4ead2",
    padding: 20,
  });

  board(counter.width, counter.height, 0.012, brass, counterX, 0);
  let shown = passCount();
  const counterText = (): string => `${rt.strings.ui("marble.passes")}\n${shown}`;
  const counterFace = face(counterText(), counter.width * 0.94, counter.height * 0.8, counterX, 0, 0.0065, { ...brassText, fontSize: 36, padding: 10 });

  const off = rt.strings.changes.on(() => {
    placardFace.setText(placardText());
    counterFace.setText(counterText());
  });

  return {
    group,
    update() {
      const n = passCount();
      if (n === shown) return;
      shown = n;
      counterFace.setText(counterText());
    },
    dispose() {
      off();
      for (const t of textures) t.dispose();
    },
  };
}
