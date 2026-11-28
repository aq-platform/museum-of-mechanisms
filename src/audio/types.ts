export interface Vec3Like {
  readonly x: number;
  readonly y: number;
  readonly z: number;
}

/** One-shot sounds. */
export type ImpulsePreset = "tick" | "clank" | "bell" | "chime";
/** Continuous sounds. */
export type LoopPreset = "whir" | "roll";
export type AudioPreset = ImpulsePreset | LoopPreset;

export const IMPULSE_PRESETS: readonly ImpulsePreset[] = ["tick", "clank", "bell", "chime"];
export const LOOP_PRESETS: readonly LoopPreset[] = ["whir", "roll"];

/** What the engine asks a backend to play, after distance attenuation and panning. */
export interface ImpulseVoice {
  readonly preset: ImpulsePreset;
  readonly pitch: number;
  /** 0-1, already attenuated. */
  readonly gain: number;
  /** -1 (left) to 1 (right). */
  readonly pan: number;
}

export interface LoopParams {
  /** Speed of the sound source: 1 is nominal. Pitch and brightness follow it. */
  readonly rate: number;
  /** 0-1, already attenuated. */
  readonly gain: number;
  readonly pan: number;
}

export interface LoopVoice {
  update(params: LoopParams): void;
  stop(): void;
}

export interface AudioBackend {
  /** True when sound may only start after a user gesture. */
  readonly requiresGesture: boolean;
  /** Creates or resumes the audio context. The engine calls this only from a user gesture. */
  unlock(): void;
  setMasterGain(gain: number): void;
  impulse(voice: ImpulseVoice): void;
  startLoop(preset: LoopPreset, params: LoopParams): LoopVoice;
}

/** Approximate length of each impulse preset in seconds, used for the voice limit. */
export const IMPULSE_SECONDS: Readonly<Record<ImpulsePreset, number>> = {
  tick: 0.06,
  clank: 0.4,
  bell: 2.5,
  chime: 1.8,
};
