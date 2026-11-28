import { Mesh, MeshPhysicalMaterial, MeshStandardMaterial } from "three";
import type { BufferGeometry } from "three";
import { HALLS, LOBBY, ROTUNDA } from "../layout";
import * as tex from "./textures";

export type MaterialKind = "brass" | "steel" | "wood" | "glass";
export const MATERIAL_KINDS: readonly MaterialKind[] = ["brass", "steel", "wood", "glass"];

/**
 * Hall surfaces (spec section 3). The floors are named for the `floorPattern` of the space in `layout.ts`, so
 * `surface(hall.floorPattern)` is that hall's floor. Walls and trim are named for the hall's materials.
 */
export const SURFACE_NAMES = [
  "stone-slabs",
  "compass-star",
  "herringbone-parquet",
  "diamond-plate",
  "blueprint-grid",
  "brick-basketweave",
  "ivory-checker",
  "wall-stone",
  "wall-dark-wood",
  "wall-green-steel",
  "wall-plaster",
  "wall-brick",
  "wall-walnut",
  "cast-iron",
  "ivory",
] as const;
export type SurfaceName = (typeof SURFACE_NAMES)[number];

/** The wall surface of each space, by `Hall.id`. The rotunda has its own entry. */
export const WALL_SURFACES: Readonly<Record<string, SurfaceName>> = {
  lobby: "wall-stone",
  rotunda: "wall-stone",
  timekeeping: "wall-dark-wood",
  gears: "wall-green-steel",
  linkages: "wall-plaster",
  engines: "wall-brick",
  computation: "wall-walnut",
};

const SPACES: readonly { id: string; floorPattern: string }[] = [
  { id: "rotunda", floorPattern: ROTUNDA.floorPattern },
  LOBBY,
  ...HALLS,
];

/** Floor and wall surface names of a space (`"rotunda"`, `"lobby"` or a hall id). */
export function surfacesOf(spaceId: string): { floor: SurfaceName; wall: SurfaceName } {
  const space = SPACES.find((s) => s.id === spaceId);
  const wall = WALL_SURFACES[spaceId];
  if (space === undefined || wall === undefined) throw new Error(`Unknown space "${spaceId}"`);
  return { floor: space.floorPattern as SurfaceName, wall };
}

const SURFACE_GENERATORS: Readonly<Record<SurfaceName, tex.Generator>> = {
  "stone-slabs": tex.stoneSlabs,
  "compass-star": tex.compassStar,
  "herringbone-parquet": tex.herringboneParquet,
  "diamond-plate": tex.diamondPlate,
  "blueprint-grid": tex.blueprintGrid,
  "brick-basketweave": tex.brickBasketweave,
  "ivory-checker": tex.ivoryChecker,
  "wall-stone": tex.wallStone,
  "wall-dark-wood": tex.wallDarkWood,
  "wall-green-steel": tex.wallGreenSteel,
  "wall-plaster": tex.wallPlaster,
  "wall-brick": tex.wallBrick,
  "wall-walnut": tex.wallWalnut,
  "cast-iron": tex.castIron,
  ivory: tex.ivory,
};

/** Surfaces that read as metal. */
const METALLIC: Readonly<Partial<Record<SurfaceName, number>>> = {
  "diamond-plate": 0.7,
  "wall-green-steel": 0.4,
  "cast-iron": 0.6,
};

type Mat = MeshStandardMaterial | MeshPhysicalMaterial;

function textured(material: Mat, set: tex.TextureSet): Mat {
  material.map = set.map;
  material.roughnessMap = set.roughnessMap;
  material.bumpMap = set.bumpMap;
  return material;
}

function createKind(kind: MaterialKind): Mat {
  switch (kind) {
    case "brass":
      return textured(
        new MeshStandardMaterial({ name: "brass", color: 0xffffff, metalness: 0.9, roughness: 1, bumpScale: 0.6 }),
        tex.buildTextureSet(tex.brassTexture),
      );
    case "steel":
      return textured(
        new MeshStandardMaterial({ name: "steel", color: 0xffffff, metalness: 0.95, roughness: 1, bumpScale: 0.5 }),
        tex.buildTextureSet(tex.steelTexture),
      );
    case "wood":
      return textured(
        new MeshStandardMaterial({ name: "wood", color: 0xffffff, metalness: 0, roughness: 1, bumpScale: 1 }),
        tex.buildTextureSet(tex.woodTexture),
      );
    case "glass":
      return textured(
        new MeshPhysicalMaterial({
          name: "glass",
          color: 0xdfeeee,
          metalness: 0,
          roughness: 1,
          ior: 1.5,
          transparent: true,
          opacity: 0.28,
          depthWrite: false,
          bumpScale: 0.2,
        }),
        tex.buildTextureSet(tex.glassTexture),
      );
  }
}

function createSurface(name: SurfaceName): Mat {
  const material = new MeshStandardMaterial({
    name,
    color: 0xffffff,
    metalness: METALLIC[name] ?? 0,
    roughness: 1,
    bumpScale: 1.5,
  });
  return textured(material, tex.buildTextureSet(SURFACE_GENERATORS[name]));
}

/**
 * The shared materials (R17). Brass, steel, wood and glass cover the exhibits; the hall surfaces cover the floors and
 * walls. Every one carries a texture set generated at runtime (`core/textures.ts`), created on first use, so no mesh made
 * through this API renders in a default or untextured grey. Textures tile; scale a geometry's UVs to repeat them, because the textures are shared.
 */
export class Materials {
  private readonly kinds = new Map<MaterialKind, Mat>();
  private readonly surfaces = new Map<SurfaceName, Mat>();

  get(kind: MaterialKind): Mat {
    let m = this.kinds.get(kind);
    if (m === undefined) {
      m = createKind(kind);
      this.kinds.set(kind, m);
    }
    return m;
  }

  /** The shared material of a hall surface. */
  surface(name: SurfaceName): Mat {
    let m = this.surfaces.get(name);
    if (m === undefined) {
      m = createSurface(name);
      this.surfaces.set(name, m);
    }
    return m;
  }

  /**
   * A mesh with a shared material. The one way to make a mesh: there is no overload that leaves the material unset.
   * Shadow flags are left to the caller.
   */
  mesh(geometry: BufferGeometry, material: MaterialKind | SurfaceName): Mesh {
    const m = (MATERIAL_KINDS as readonly string[]).includes(material)
      ? this.get(material as MaterialKind)
      : this.surface(material as SurfaceName);
    return new Mesh(geometry, m);
  }

  dispose(): void {
    for (const m of [...this.kinds.values(), ...this.surfaces.values()]) {
      m.map?.dispose();
      m.roughnessMap?.dispose();
      m.bumpMap?.dispose();
      m.dispose();
    }
    this.kinds.clear();
    this.surfaces.clear();
  }
}
