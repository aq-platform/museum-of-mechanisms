import type { Object3D } from "three";
import type { Runtime } from "../core/runtime";
import { Lighting } from "./daynight";
import { buildFixtures } from "./fixtures";
import type { Fixtures } from "./fixtures";
import { buildShell } from "./shell";
import type { Shell } from "./shell";

/** The museum building as scene objects, plus the handles other systems use. */
export interface Building {
  readonly shell: Shell;
  readonly fixtures: Fixtures;
  readonly lighting: Lighting;
  /** Meshes that a click can walk to. */
  readonly walkable: readonly Object3D[];
}

/** Builds the building into `rt.scene`: floors, walls, rotunda, plinths, stairs, signs, lamps and lights. */
export function buildBuilding(rt: Pick<Runtime, "scene" | "materials" | "strings">): Building {
  const shell = buildShell(rt.materials);
  const fixtures = buildFixtures(rt.materials, rt.strings);
  rt.scene.add(shell.group, fixtures.group);
  const lighting = new Lighting(rt.scene, fixtures.lamps, fixtures.bulbs, shell.skylights);
  rt.strings.changes.on(() => {
    fixtures.retitle();
  });
  return { shell, fixtures, lighting, walkable: [...shell.walkable, ...fixtures.walkable] };
}
