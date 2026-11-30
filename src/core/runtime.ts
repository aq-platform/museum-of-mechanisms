import { PerspectiveCamera, Scene } from "three";
import { Visitor } from "../building/visitor";
import { NullBackend } from "../audio/null-backend";
import { AudioEngine } from "../audio/engine";
import type { AudioBackend } from "../audio/types";
import { CAMERA, PLINTHS, VISITOR_START } from "../layout";
import { DayNightState } from "./daynight-state";
import { Emitter } from "./emitter";
import { LightRig } from "./lights";
import { Loading } from "./loading";
import { MarbleState } from "./marble-state";
import { Materials } from "./materials";
import { ModeStore, initialMode } from "./mode";
import { parseParams } from "./params";
import type { Params } from "./params";
import { QualityControl } from "./quality";
import { Registry } from "./registry";
import { Rng } from "./rng";
import { Shortcuts } from "./shortcuts";
import { Simulation } from "./sim";
import { Strings } from "./strings";
import { TourState } from "./tour-state";
import { UiLayers } from "./ui-layers";
import { Units } from "./units";

export interface FrameInfo {
  /** Real seconds since the previous frame. */
  readonly dt: number;
  /** Rendered frames since start. */
  readonly frame: number;
}

/** Everything a system needs, apart from the renderer. */
export interface Runtime {
  readonly params: Params;
  /** The current quality level and its settings (R15). Switching it updates the light rig; the view follows. */
  readonly quality: QualityControl;
  readonly rng: Rng;
  readonly registry: Registry;
  readonly sim: Simulation;
  readonly mode: ModeStore;
  readonly strings: Strings;
  readonly units: Units;
  readonly shortcuts: Shortcuts;
  readonly ui: UiLayers;
  readonly audio: AudioEngine;
  readonly materials: Materials;
  readonly lights: LightRig;
  readonly daynight: DayNightState;
  readonly tour: TourState;
  readonly marble: MarbleState;
  readonly loading: Loading;
  /** The walking body: Free roam position, collisions, `walkTo`. Its pose is the camera only in Free roam. */
  readonly visitor: Visitor;
  readonly scene: Scene;
  readonly camera: PerspectiveCamera;
  /** Emitted once per rendered frame, after the simulation has stepped and before drawing. */
  readonly frames: Emitter<FrameInfo>;
  /** R22: resets every exhibit, the marble machine, the random streams, the clock and the visitor. */
  resetAll(): void;
}

export interface RuntimeOptions {
  /** The query string, e.g. window.location.search. */
  search: string;
  /** The `src/strings/*.ts` modules, from import.meta.glob. */
  stringModules: Readonly<Record<string, unknown>>;
  /** Element that holds the UI layers. */
  uiRoot: HTMLElement;
  /** Defaults to a silent recording backend; the browser build passes the WebAudio backend. */
  audioBackend?: AudioBackend;
}

/** Builds every shared service. Needs no WebGL, so tests and Node can create one. */
export function createRuntime(options: RuntimeOptions): Runtime {
  const params = parseParams(options.search);
  const quality = new QualityControl(params.quality);
  const rng = new Rng(params.seed);
  const registry = new Registry();
  const sim = new Simulation(registry, rng);
  const strings = new Strings(options.stringModules);
  const units = new Units();
  strings.changes.on((lang) => {
    units.locale = lang;
  });

  const scene = new Scene();
  const camera = new PerspectiveCamera(CAMERA.fovDeg, 16 / 9, 0.1, 500);
  const placeCamera = (): void => {
    camera.position.set(VISITOR_START.x, VISITOR_START.y, VISITOR_START.z);
    camera.rotation.set(0, VISITOR_START.yaw, 0, "YXZ");
  };
  placeCamera();
  sim.resets.on(placeCamera);
  const visitor = new Visitor();
  sim.resets.on(() => {
    visitor.reset();
  });

  const anchors = PLINTHS.map((p) => ({ id: p.id, position: { x: p.x, y: p.plinth.height, z: p.z } }));

  const lights = new LightRig(scene, anchors, quality.settings);
  quality.changes.on(() => {
    lights.applyQuality(quality.settings);
  });

  return {
    params,
    quality,
    rng,
    registry,
    sim,
    mode: new ModeStore(initialMode(params)),
    strings,
    units,
    shortcuts: new Shortcuts(),
    ui: new UiLayers(options.uiRoot, params.record),
    audio: new AudioEngine(options.audioBackend ?? new NullBackend()),
    materials: new Materials(),
<<<<<<< HEAD
    lights: new LightRig(scene, anchors, quality),
    daynight: new DayNightState(),
=======
    lights,
>>>>>>> refs/remotes/central/main
    tour: new TourState(),
    marble: new MarbleState(),
    loading: new Loading(),
    visitor,
    scene,
    camera,
    frames: new Emitter<FrameInfo>(),
    resetAll: () => {
      sim.resetAll();
    },
  };
}
