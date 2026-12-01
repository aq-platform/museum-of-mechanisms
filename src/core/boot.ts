import { WebAudioBackend } from "../audio/web-backend";
import { installHook } from "./hook";
import { LoadingScreen } from "./loading-screen";
import { bindDocumentLanguage } from "./strings";
import { createRuntime } from "./runtime";
import type { Runtime } from "./runtime";
import { createView } from "./view";
import type { View } from "./view";

/** What a module in src/systems/ exports, as `system`. */
export interface System {
  /** For diagnostics. */
  readonly name: string;
  /** Systems start in ascending order, then by name. Default 0. */
  readonly order?: number;
  /** Builds the system. Resolve when its loading work is done. */
  init(ctx: AppContext): void | Promise<void>;
}

/** A Runtime plus the renderer. */
export interface AppContext extends Runtime {
  readonly view: View;
}

/** Picks the exported `system` from each systems module, in start order. */
export function collectSystems(modules: Readonly<Record<string, unknown>>): System[] {
  const systems: System[] = [];
  for (const [path, mod] of Object.entries(modules)) {
    const system = (mod as { system?: System }).system;
    if (system === undefined || typeof system.init !== "function") {
      throw new Error(`${path} must export a \`system\` with an init function`);
    }
    systems.push(system);
  }
  return systems.sort((a, b) => (a.order ?? 0) - (b.order ?? 0) || (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));
}

export interface BootModules {
  /** `import.meta.glob("./systems/*.ts", { eager: true })` */
  systems: Readonly<Record<string, unknown>>;
  /** `import.meta.glob("./strings/*.ts", { eager: true })` */
  strings: Readonly<Record<string, unknown>>;
}

/** Starts the museum: builds the runtime and renderer, initialises each system, then starts drawing. */
export async function boot(modules: BootModules): Promise<AppContext> {
  const uiRoot = document.createElement("div");
  uiRoot.id = "ui";
  uiRoot.style.cssText = "position:fixed;inset:0;pointer-events:none";
  document.body.appendChild(uiRoot);

  const rt = createRuntime({
    search: window.location.search,
    stringModules: modules.strings,
    uiRoot,
    audioBackend: new WebAudioBackend(),
  });
  bindDocumentLanguage(document, rt.strings);
  // The cover goes up before the canvas exists and comes down only after the first complete frame.
  const loadingScreen = new LoadingScreen(document.body, rt.loading, rt.strings);
  const view = createView(rt, document.body);
  const ctx: AppContext = { ...rt, view };

  rt.audio.unlockOnGesture(window);
  rt.shortcuts.attach(window);
  const hook = installHook(window, rt);

  const systems = collectSystems(modules.systems);
  // Registering every system's work first keeps the progress meaningful from the start.
  const finish = systems.map((system) => rt.loading.begin(system.name));
  for (const [i, system] of systems.entries()) {
    await system.init(ctx);
    (finish[i] as () => void)();
  }

  view.start();
  loadingScreen.dismiss();
  hook.ready = true;
  return ctx;
}
