import * as RAPIER from "@dimforge/rapier3d-deterministic-compat";
import type { Rapier } from "./types";

let loading: Promise<Rapier> | null = null;

/** Loads the deterministic Rapier build (its WebAssembly is inlined, so no file is fetched). Safe to call many times. */
export function loadRapier(): Promise<Rapier> {
  loading ??= RAPIER.init().then(() => RAPIER);
  return loading;
}
