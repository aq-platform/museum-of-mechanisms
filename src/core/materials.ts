import { MeshPhysicalMaterial, MeshStandardMaterial } from "three";
import type { Texture } from "three";

export type MaterialKind = "brass" | "steel" | "wood" | "glass";
export const MATERIAL_KINDS: readonly MaterialKind[] = ["brass", "steel", "wood", "glass"];

export interface MaterialMaps {
  map?: Texture;
  roughnessMap?: Texture;
  bumpMap?: Texture;
  normalMap?: Texture;
}

type Mat = MeshStandardMaterial | MeshPhysicalMaterial;

function create(kind: MaterialKind): Mat {
  switch (kind) {
    case "brass":
      return new MeshStandardMaterial({ name: "brass", color: 0xb5a03c, metalness: 0.9, roughness: 0.35 });
    case "steel":
      return new MeshStandardMaterial({ name: "steel", color: 0xaeb4bc, metalness: 0.95, roughness: 0.3 });
    case "wood":
      return new MeshStandardMaterial({ name: "wood", color: 0x7a4e2b, metalness: 0, roughness: 0.7 });
    case "glass":
      return new MeshPhysicalMaterial({
        name: "glass",
        color: 0xdfeeee,
        metalness: 0,
        roughness: 0.05,
        ior: 1.5,
        transparent: true,
        opacity: 0.28,
        depthWrite: false,
      });
  }
}

/** The four shared materials. Every mesh in the museum takes one of these, so none renders in a default grey. */
export class Materials {
  private readonly cache = new Map<MaterialKind, Mat>();

  get(kind: MaterialKind): Mat {
    let m = this.cache.get(kind);
    if (m === undefined) {
      m = create(kind);
      this.cache.set(kind, m);
    }
    return m;
  }

  /** Gives a material its generated textures. Recompiles that material's shader once. */
  setMaps(kind: MaterialKind, maps: MaterialMaps): void {
    const m = this.get(kind);
    Object.assign(m, maps);
    m.needsUpdate = true;
  }

  dispose(): void {
    for (const m of this.cache.values()) m.dispose();
    this.cache.clear();
  }
}
