import { ACESFilmicToneMapping, Frustum, Matrix4, PCFSoftShadowMap, PMREMGenerator, SRGBColorSpace, WebGLRenderer } from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { MAX_FRAME_SECONDS } from "./sim";
import type { Runtime } from "./runtime";

/** The renderer and the frame loop. */
export interface View {
  readonly renderer: WebGLRenderer;
  /** Starts drawing frames. */
  start(): void;
}

export function createView(rt: Runtime, parent: HTMLElement): View {
  const q = rt.quality;
  const renderer = new WebGLRenderer({ antialias: q.antialias });
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = ACESFilmicToneMapping;
  renderer.shadowMap.enabled = q.shadows;
  renderer.shadowMap.type = PCFSoftShadowMap;
  parent.appendChild(renderer.domElement);

  // A procedural room gives metal and glass something to reflect. No image is loaded.
  const pmrem = new PMREMGenerator(renderer);
  rt.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  rt.scene.environmentIntensity = 0.35;
  pmrem.dispose();

  const resize = (): void => {
    renderer.setPixelRatio(Math.min(window.devicePixelRatio, q.maxPixelRatio));
    renderer.setSize(window.innerWidth, window.innerHeight);
    rt.camera.aspect = window.innerWidth / window.innerHeight;
    rt.camera.updateProjectionMatrix();
  };
  resize();
  window.addEventListener("resize", resize);

  const frustum = new Frustum();
  const projView = new Matrix4();
  let last = 0;
  let frame = 0;

  const tick = (timeMs: number): void => {
    const dt = last === 0 ? 0 : Math.min((timeMs - last) / 1000, MAX_FRAME_SECONDS);
    last = timeMs;
    frame++;
    rt.sim.advance(dt);
    rt.frames.emit({ dt, frame });
    rt.camera.updateMatrixWorld();
    projView.multiplyMatrices(rt.camera.projectionMatrix, rt.camera.matrixWorldInverse);
    frustum.setFromProjectionMatrix(projView);
    rt.sim.sync((bounds) => frustum.intersectsSphere(bounds));
    rt.lights.update(rt.camera.position);
    rt.audio.setListener(rt.camera.position, rt.camera.rotation.y);
    renderer.render(rt.scene, rt.camera);
  };

  return {
    renderer,
    start: () => {
      renderer.setAnimationLoop(tick);
    },
  };
}
