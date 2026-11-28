<<<<<<< HEAD
import { ACESFilmicToneMapping, Frustum, Matrix4, PCFSoftShadowMap, PMREMGenerator, SRGBColorSpace, WebGLRenderer } from "three";
import type { Material } from "three";
=======
import { ACESFilmicToneMapping, Frustum, Matrix4, PCFShadowMap, PMREMGenerator, SRGBColorSpace, WebGLRenderer } from "three";
>>>>>>> refs/remotes/central/main
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { MAX_FRAME_SECONDS } from "./sim";
import { Viewport } from "./viewport";
import type { Runtime } from "./runtime";

/** The renderer and the frame loop. */
export interface View {
  readonly renderer: WebGLRenderer;
  /** The canvas size, which follows window resizes and pixel density (R19). */
  readonly viewport: Viewport;
  /** Draws the first frame at once, then keeps drawing every animation frame. */
  start(): void;
  /** Draws the scene now and returns it as a PNG (R24). */
  capture(): Promise<Blob>;
}

export function createView(rt: Runtime, parent: HTMLElement): View {
  const renderer = new WebGLRenderer({ antialias: rt.quality.settings.antialias });
  renderer.outputColorSpace = SRGBColorSpace;
  renderer.toneMapping = ACESFilmicToneMapping;
<<<<<<< HEAD
  renderer.shadowMap.enabled = rt.quality.settings.shadows;
  renderer.shadowMap.type = PCFSoftShadowMap;
=======
  renderer.shadowMap.enabled = q.shadows;
  renderer.shadowMap.type = PCFShadowMap;
>>>>>>> refs/remotes/central/main
  parent.appendChild(renderer.domElement);

  // A procedural room gives metal and glass something to reflect. No image is loaded.
  const pmrem = new PMREMGenerator(renderer);
  rt.scene.environment = pmrem.fromScene(new RoomEnvironment(), 0.04).texture;
  rt.scene.environmentIntensity = 0.35;
  pmrem.dispose();

  const viewport = new Viewport(window, rt.quality.settings.maxPixelRatio);
  const resize = (): void => {
    const { width, height, pixelRatio, aspect } = viewport.size;
    renderer.setPixelRatio(pixelRatio);
    renderer.setSize(width, height);
    rt.camera.aspect = aspect;
    rt.camera.updateProjectionMatrix();
  };
  resize();
  viewport.changes.on(resize);

  // Shadows switch with the quality level. Materials compile differently with and without them, so they are rebuilt once.
  rt.quality.changes.on(() => {
    renderer.shadowMap.enabled = rt.quality.settings.shadows;
    rt.scene.traverse((object) => {
      const material = (object as { material?: Material | Material[] }).material;
      for (const m of Array.isArray(material) ? material : material === undefined ? [] : [material]) m.needsUpdate = true;
    });
    viewport.setMaxPixelRatio(rt.quality.settings.maxPixelRatio);
  });

  const frustum = new Frustum();
  const projView = new Matrix4();
  let last = 0;
  let frame = 0;

  const draw = (): void => {
    rt.camera.updateMatrixWorld();
    projView.multiplyMatrices(rt.camera.projectionMatrix, rt.camera.matrixWorldInverse);
    frustum.setFromProjectionMatrix(projView);
    rt.sim.sync((bounds) => frustum.intersectsSphere(bounds));
    rt.lights.update(rt.camera.position);
    rt.audio.setListener(rt.camera.position, rt.camera.rotation.y);
    renderer.render(rt.scene, rt.camera);
  };

  const tick = (timeMs: number): void => {
    const dt = last === 0 ? 0 : Math.min((timeMs - last) / 1000, MAX_FRAME_SECONDS);
    last = timeMs;
    frame++;
    rt.sim.advance(dt);
    rt.frames.emit({ dt, frame });
    draw();
  };

  return {
    renderer,
    viewport,
    start: () => {
      tick(performance.now());
      renderer.setAnimationLoop(tick);
    },
    capture: () => {
      // The drawing buffer is only readable in the task that drew it, so draw and ask for the PNG together.
      renderer.render(rt.scene, rt.camera);
      return new Promise<Blob>((resolve, reject) => {
        renderer.domElement.toBlob((blob) => {
          if (blob === null) reject(new Error("The canvas could not be encoded as a PNG"));
          else resolve(blob);
        }, "image/png");
      });
    },
  };
}
