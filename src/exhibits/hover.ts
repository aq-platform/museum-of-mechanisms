import { Mesh } from "three";
import type { Material, MeshStandardMaterial, Object3D, Raycaster } from "three";
import type { ExhibitHost } from "./host";

/** A declared part of one exhibit. */
export interface PartRef {
  readonly host: ExhibitHost;
  readonly partId: string;
}

export interface PartHit extends PartRef {
  readonly distance: number;
}

function visibleWithin(object: Object3D, root: Object3D): boolean {
  for (let o: Object3D | null = object; o !== null; o = o.parent) {
    if (!o.visible) return false;
    if (o === root) return true;
  }
  return true;
}

/**
 * The named part under `raycaster` (R05): the nearest visible mesh of any host, if it belongs to a declared part.
 * The ray's `far` limits how close the visitor must be.
 */
export function pickPart(hosts: readonly ExhibitHost[], raycaster: Raycaster): PartHit | null {
  let best: { host: ExhibitHost; object: Object3D; distance: number } | null = null;
  for (const host of hosts) {
    if (!raycaster.ray.intersectsSphere(host.bounds)) continue;
    host.group.updateWorldMatrix(true, true);
    for (const hit of raycaster.intersectObject(host.view.root, true)) {
      if (!visibleWithin(hit.object, host.view.root)) continue;
      if (best === null || hit.distance < best.distance) best = { host, object: hit.object, distance: hit.distance };
      break;
    }
  }
  if (best === null) return null;
  const partId = best.host.partOf(best.object);
  return partId === null ? null : { host: best.host, partId, distance: best.distance };
}

/** Lights up parts by swapping their meshes to glowing copies of their materials. */
export class Highlighter {
  private readonly copies = new Map<Material, Material>();
  private swapped = new Map<Mesh, Material | Material[]>();
  private current: readonly PartRef[] = [];
  private key = "";

  /** The first highlighted part, if any. */
  get active(): PartRef | null {
    return this.current[0] ?? null;
  }

  set(hit: PartHit | null): void {
    this.setAll(hit === null ? [] : [hit]);
  }

  /** Highlights exactly these parts. Nothing changes when they are the ones already lit. */
  setAll(parts: readonly PartRef[]): void {
    const key = parts.map((p) => `${p.host.id}:${p.partId}`).join("|");
    if (key === this.key) return;
    this.clear();
    this.key = key;
    this.current = parts.map((p) => ({ host: p.host, partId: p.partId }));
    for (const { host, partId } of parts) {
      for (const object of host.objectsOf(partId)) {
        object.traverse((o) => {
          if (!(o instanceof Mesh) || this.swapped.has(o)) return;
          this.swapped.set(o, o.material);
          o.material = Array.isArray(o.material) ? o.material.map((m: Material) => this.glow(m)) : this.glow(o.material as Material);
        });
      }
    }
  }

  /** Puts every material back. */
  clear(): void {
    for (const [mesh, material] of this.swapped) mesh.material = material;
    this.swapped = new Map();
    this.current = [];
    this.key = "";
  }

  private glow(material: Material): Material {
    let copy = this.copies.get(material);
    if (copy === undefined) {
      copy = material.clone();
      const standard = copy as MeshStandardMaterial;
      if (standard.emissive !== undefined) {
        standard.emissive.setHex(0x8a5a00);
        standard.emissiveIntensity = 1;
      }
      this.copies.set(material, copy);
    }
    return copy;
  }
}
