import { Object3D, SpotLight } from "three";
import type { Scene } from "three";
import type { Vec3Like } from "../audio/types";
import type { QualitySettings } from "./quality";

/**
 * The light budget (R16). The scene owns this many spotlights from the start, so the number of lights
 * never changes and shaders never recompile. Exhibits never create lights.
 */
export const LIGHT_BUDGET = { spots: 8, shadowSpots: 3 } as const;

/** Height of a spotlight above the plinth top, in metres. */
export const SPOT_HEIGHT = 3.8;

export interface LightAnchor {
  readonly id: string;
  /** Centre of the plinth top. */
  readonly position: Vec3Like;
}

/** A fixed pool of spotlights, reassigned each frame to the plinths nearest the camera. */
export class LightRig {
  readonly spots: readonly SpotLight[];
  private readonly targets: readonly Object3D[];
  private assignedIds: string[] = [];

  constructor(
    scene: Scene,
    private readonly anchors: readonly LightAnchor[],
    quality: QualitySettings,
  ) {
    const spots: SpotLight[] = [];
    const targets: Object3D[] = [];
    for (let i = 0; i < LIGHT_BUDGET.spots; i++) {
      const spot = new SpotLight(0xffe6c2, 0, 14, 0.55, 0.5, 2);
      const target = new Object3D();
      spot.target = target;
      scene.add(spot, target);
      spots.push(spot);
      targets.push(target);
    }
    this.spots = spots;
    this.targets = targets;
    this.applyQuality(quality);
  }

  /**
   * Sets which spots cast shadows: always the first `shadowSpots`, and none at low quality. The set
   * never changes while running; changing quality recompiles shaders once.
   */
  applyQuality(quality: QualitySettings): void {
    this.spots.forEach((spot, i) => {
      spot.castShadow = quality.shadows && i < LIGHT_BUDGET.shadowSpots;
      if (spot.castShadow) {
        spot.shadow.mapSize.set(quality.shadowMapSize, quality.shadowMapSize);
        spot.shadow.map?.dispose();
        spot.shadow.map = null;
        spot.shadow.bias = -0.0005;
      }
    });
  }

  /** Points the spots at the anchors nearest `from`, nearest first. Spots left over go dark (intensity 0). */
  update(from: Vec3Like): void {
    const ranked = this.anchors
      .map((a) => ({ a, d: Math.hypot(a.position.x - from.x, a.position.y - from.y, a.position.z - from.z) }))
      .sort((p, q) => p.d - q.d || (p.a.id < q.a.id ? -1 : 1))
      .slice(0, this.spots.length);
    this.assignedIds = ranked.map((r) => r.a.id);
    this.spots.forEach((spot, i) => {
      const r = ranked[i];
      if (r === undefined) {
        spot.intensity = 0;
        return;
      }
      const p = r.a.position;
      spot.position.set(p.x, p.y + SPOT_HEIGHT, p.z);
      (this.targets[i] as Object3D).position.set(p.x, p.y, p.z);
      spot.intensity = 90;
    });
  }

  /** Anchor ids the spots currently light, nearest first. */
  get assigned(): readonly string[] {
    return this.assignedIds;
  }
}
