import { Mesh } from "three";
import type { Material, MeshStandardMaterial, Object3D, Raycaster } from "three";
import type { ExhibitHost } from "./host";

export interface PartHit {
  readonly host: ExhibitHost;
  readonly partId: string;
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

/** Lights up one part at a time by swapping its meshes to glowing copies of their materials. */
export class Highlighter {
  private readonly copies = new Map<Material, Material>();
  private swapped = new Map<Mesh, Material | Material[]>();
  private current: { host: ExhibitHost; partId: string } | null = null;

  get active(): { host: ExhibitHost; partId: string } | null {
    return this.current;
  }

  set(hit: PartHit | null): void {
    if (hit === null) {
      this.clear();
      return;
    }
    if (this.current?.host === hit.host && this.current.partId === hit.partId) return;
    this.clear();
    this.current = { host: hit.host, partId: hit.partId };
    for (const object of hit.host.objectsOf(hit.partId)) {
      object.traverse((o) => {
        if (!(o instanceof Mesh) || this.swapped.has(o)) return;
        this.swapped.set(o, o.material);
        o.material = Array.isArray(o.material) ? o.material.map((m: Material) => this.glow(m)) : this.glow(o.material as Material);
      });
    }
  }

  /** Puts every material back. */
  clear(): void {
    for (const [mesh, material] of this.swapped) mesh.material = material;
    this.swapped = new Map();
    this.current = null;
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
