import { IMPULSE_SECONDS } from "./types";
import type { AudioBackend, ImpulsePreset, LoopPreset, LoopVoice, Vec3Like } from "./types";

/** Distance at which a sound has fallen to half its volume, in metres. */
export const REFERENCE_DISTANCE = 3;
/** Sounds quieter than this after attenuation are not played. */
export const AUDIBLE_FLOOR = 0.01;
/** At most this many impulses and loops sound at once. */
export const VOICE_LIMIT = 24;

export interface ImpulseOptions {
  preset: ImpulsePreset;
  /** Frequency multiplier. Default 1. */
  pitch?: number;
  /** 0-1 volume at the source. Default 1. */
  gain?: number;
}

export interface LoopOptions {
  preset: LoopPreset;
  /** Source speed: 1 is nominal. Change it with `update`. */
  rate?: number;
  gain?: number;
}

/** Anything with a world position, such as a THREE.Object3D. */
export interface SoundSource {
  readonly position: Vec3Like;
}

export interface LoopHandle {
  /** Changes rate or gain; the position is read from the source each time. */
  update(params: { rate?: number; gain?: number }): void;
  stop(): void;
}

interface LoopState {
  source: SoundSource;
  preset: LoopPreset;
  rate: number;
  gain: number;
  voice: LoopVoice | null;
  stopped: boolean;
}

export interface AudioEngineOptions {
  /** Clock in seconds, for voice expiry. Defaults to performance.now. */
  now?: () => number;
}

/**
 * Positional sound for exhibits and stages (R07). Volume falls with distance from the listener,
 * a global mute exists, and no more than VOICE_LIMIT voices sound at once. Until `unlock` has run
 * (on the first user gesture) a backend that needs a gesture stays silent and creates nothing.
 */
export class AudioEngine {
  private listenerPos: Vec3Like = { x: 0, y: 0, z: 0 };
  private listenerYaw = 0;
  private isMuted = false;
  private isUnlocked: boolean;
  private readonly impulseEnds: number[] = [];
  private readonly loops = new Set<LoopState>();
  private readonly now: () => number;

  constructor(
    private readonly backend: AudioBackend,
    options: AudioEngineOptions = {},
  ) {
    this.now = options.now ?? (() => performance.now() / 1000);
    this.isUnlocked = !backend.requiresGesture;
  }

  get muted(): boolean {
    return this.isMuted;
  }

  get unlocked(): boolean {
    return this.isUnlocked;
  }

  /** Voices currently counting against the limit. */
  get voiceCount(): number {
    this.pruneImpulses();
    return this.impulseEnds.length + this.loops.size;
  }

  setMuted(muted: boolean): void {
    this.isMuted = muted;
    this.backend.setMasterGain(muted ? 0 : 1);
  }

  /** Where the visitor is. `yaw` is the camera's rotation about the vertical axis, in radians. */
  setListener(position: Vec3Like, yaw = 0): void {
    this.listenerPos = position;
    this.listenerYaw = yaw;
    for (const loop of this.loops) this.refreshLoop(loop);
  }

  /** Starts audio. Call from a user gesture; later calls resume a suspended context. */
  unlock(): void {
    this.backend.unlock();
    if (this.isUnlocked) return;
    this.isUnlocked = true;
    this.backend.setMasterGain(this.isMuted ? 0 : 1);
    for (const loop of this.loops) this.refreshLoop(loop);
  }

  /** Unlocks on the first pointer, key or touch gesture on `target`. Returns the function that detaches. */
  unlockOnGesture(target: EventTarget): () => void {
    const events = ["pointerdown", "keydown", "touchend"];
    const handler = (): void => {
      this.unlock();
      detach();
    };
    const detach = (): void => {
      for (const e of events) target.removeEventListener(e, handler);
    };
    for (const e of events) target.addEventListener(e, handler);
    return detach;
  }

  /** Plays a one-shot sound at `position`. */
  impulse(position: Vec3Like, options: ImpulseOptions): void {
    if (!this.isUnlocked || this.isMuted) return;
    const gain = this.gainFor(position, options.gain ?? 1);
    if (gain < AUDIBLE_FLOOR || this.voiceCount >= VOICE_LIMIT) return;
    this.impulseEnds.push(this.now() + IMPULSE_SECONDS[options.preset]);
    this.backend.impulse({ preset: options.preset, pitch: options.pitch ?? 1, gain, pan: this.panFor(position) });
  }

  /**
   * Starts a continuous sound that follows `source`. Past the voice limit the returned handle is inert.
   * A loop that is out of earshot keeps its voice but plays silently.
   */
  loop(source: SoundSource, options: LoopOptions): LoopHandle {
    const state: LoopState = {
      source,
      preset: options.preset,
      rate: options.rate ?? 1,
      gain: options.gain ?? 1,
      voice: null,
      stopped: this.voiceCount >= VOICE_LIMIT,
    };
    if (!state.stopped) {
      this.loops.add(state);
      this.refreshLoop(state);
    }
    return {
      update: (p) => {
        if (state.stopped) return;
        if (p.rate !== undefined) state.rate = p.rate;
        if (p.gain !== undefined) state.gain = p.gain;
        this.refreshLoop(state);
      },
      stop: () => {
        if (state.stopped) return;
        state.stopped = true;
        state.voice?.stop();
        state.voice = null;
        this.loops.delete(state);
      },
    };
  }

  private refreshLoop(loop: LoopState): void {
    if (!this.isUnlocked) return;
    const params = {
      rate: loop.rate,
      gain: this.isMuted ? 0 : this.gainFor(loop.source.position, loop.gain),
      pan: this.panFor(loop.source.position),
    };
    if (loop.voice === null) loop.voice = this.backend.startLoop(loop.preset, params);
    else loop.voice.update(params);
  }

  private pruneImpulses(): void {
    const t = this.now();
    let w = 0;
    for (const end of this.impulseEnds) if (end > t) this.impulseEnds[w++] = end;
    this.impulseEnds.length = w;
  }

  private gainFor(position: Vec3Like, sourceGain: number): number {
    const dx = position.x - this.listenerPos.x;
    const dy = position.y - this.listenerPos.y;
    const dz = position.z - this.listenerPos.z;
    const d = Math.hypot(dx, dy, dz) / REFERENCE_DISTANCE;
    return Math.min(1, Math.max(0, sourceGain)) / (1 + d * d);
  }

  private panFor(position: Vec3Like): number {
    const dx = position.x - this.listenerPos.x;
    const dz = position.z - this.listenerPos.z;
    const d = Math.hypot(dx, dz);
    if (d < 1e-6) return 0;
    // A camera with rotation.y = yaw looks along (-sin yaw, -cos yaw); its right is (cos yaw, -sin yaw).
    const right = (dx * Math.cos(this.listenerYaw) - dz * Math.sin(this.listenerYaw)) / d;
    return Math.max(-1, Math.min(1, right));
  }
}
