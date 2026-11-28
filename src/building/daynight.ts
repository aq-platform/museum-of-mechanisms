/**
 * Day and night. By day the sun and a sky fill light come through the dome and the hall skylights; by night
 * the spotlights (core/lights.ts) and the wall lamps carry the scene. The set of lights never changes, only
 * their intensity, so toggling never recompiles a shader (R16).
 */
import { Color, DirectionalLight, HemisphereLight, PointLight } from "three";
import type { MeshStandardMaterial, Scene, Vector3 } from "three";
import { Emitter } from "../core/emitter";

export type TimeOfDay = "day" | "night";

/** Point lights shared among the lamps nearest the visitor. */
export const LAMP_LIGHTS = 3;

interface Look {
  readonly background: number;
  readonly environment: number;
  readonly skyFill: { readonly sky: number; readonly ground: number; readonly intensity: number };
  readonly sun: { readonly color: number; readonly intensity: number };
  readonly lampIntensity: number;
  readonly bulbGlow: number;
  readonly glassOpacity: number;
}

export const LOOKS: Readonly<Record<TimeOfDay, Look>> = {
  day: {
    background: 0x9cc7ea,
    environment: 0.35,
    skyFill: { sky: 0xdfeaff, ground: 0x8a7a66, intensity: 1.1 },
    sun: { color: 0xfff1d6, intensity: 2.4 },
    lampIntensity: 0,
    bulbGlow: 0.2,
    glassOpacity: 0.18,
  },
  night: {
    background: 0x04060d,
    environment: 0.06,
    skyFill: { sky: 0x32426e, ground: 0x1a1410, intensity: 0.22 },
    sun: { color: 0x8fa6ff, intensity: 0.18 },
    lampIntensity: 26,
    bulbGlow: 2.6,
    glassOpacity: 0.5,
  },
};

export class Lighting {
  readonly sky: HemisphereLight;
  readonly sun: DirectionalLight;
  readonly lamps: readonly PointLight[];
  /** Fired when the time of day changes. */
  readonly changes = new Emitter<TimeOfDay>();
  private current: TimeOfDay = "day";

  constructor(
    private readonly scene: Scene,
    private readonly lampPositions: readonly Vector3[],
    private readonly bulbs: MeshStandardMaterial,
    private readonly skylights: readonly MeshStandardMaterial[],
  ) {
    this.sky = new HemisphereLight(0xffffff, 0x888888, 1);
    this.sun = new DirectionalLight(0xffffff, 1);
    this.sun.position.set(30, 60, 20);
    const lamps: PointLight[] = [];
    for (let i = 0; i < LAMP_LIGHTS; i++) lamps.push(new PointLight(0xffc27a, 0, 13, 2));
    this.lamps = lamps;
    scene.add(this.sky, this.sun, this.sun.target, ...lamps);
    this.apply();
  }

  get time(): TimeOfDay {
    return this.current;
  }

  set(time: TimeOfDay): void {
    if (time === this.current) return;
    this.current = time;
    this.apply();
    this.changes.emit(time);
  }

  toggle(): void {
    this.set(this.current === "day" ? "night" : "day");
  }

  /** Moves the lamp lights to the lamps nearest `from`. Call once per frame. */
  update(from: { x: number; y: number; z: number }): void {
    const nearest = this.lampPositions
      .map((p) => ({ p, d: (p.x - from.x) ** 2 + (p.y - from.y) ** 2 + (p.z - from.z) ** 2 }))
      .sort((a, b) => a.d - b.d)
      .slice(0, this.lamps.length);
    this.lamps.forEach((light, i) => {
      const n = nearest[i];
      if (n !== undefined) light.position.copy(n.p);
    });
  }

  private apply(): void {
    const look = LOOKS[this.current];
    this.scene.background = new Color(look.background);
    this.scene.environmentIntensity = look.environment;
    this.sky.color.set(look.skyFill.sky);
    this.sky.groundColor.set(look.skyFill.ground);
    this.sky.intensity = look.skyFill.intensity;
    this.sun.color.set(look.sun.color);
    this.sun.intensity = look.sun.intensity;
    for (const lamp of this.lamps) lamp.intensity = look.lampIntensity;
    this.bulbs.emissiveIntensity = look.bulbGlow;
    for (const glass of this.skylights) glass.opacity = look.glassOpacity;
  }
}
