import type { AudioBackend, ImpulseVoice, LoopParams, LoopPreset, LoopVoice } from "./types";

export type AudioEvent =
  | { readonly type: "unlock" }
  | { readonly type: "master"; readonly gain: number }
  | { readonly type: "impulse"; readonly voice: ImpulseVoice }
  | { readonly type: "loopStart"; readonly id: number; readonly preset: LoopPreset; readonly params: LoopParams }
  | { readonly type: "loopUpdate"; readonly id: number; readonly params: LoopParams }
  | { readonly type: "loopStop"; readonly id: number };

/** Makes no sound and records every call, for tests and for Node. */
export class NullBackend implements AudioBackend {
  readonly requiresGesture = false;
  readonly events: AudioEvent[] = [];
  private nextLoop = 1;

  unlock(): void {
    this.events.push({ type: "unlock" });
  }

  setMasterGain(gain: number): void {
    this.events.push({ type: "master", gain });
  }

  impulse(voice: ImpulseVoice): void {
    this.events.push({ type: "impulse", voice });
  }

  startLoop(preset: LoopPreset, params: LoopParams): LoopVoice {
    const id = this.nextLoop++;
    this.events.push({ type: "loopStart", id, preset, params });
    return {
      update: (p) => {
        this.events.push({ type: "loopUpdate", id, params: p });
      },
      stop: () => {
        this.events.push({ type: "loopStop", id });
      },
    };
  }
}
