import type { AudioBackend, ImpulsePreset, ImpulseVoice, LoopParams, LoopPreset, LoopVoice } from "./types";

interface Harmonic {
  readonly ratio: number;
  readonly gain: number;
  /** Decay time as a fraction of the preset's base decay. */
  readonly decay: number;
}

interface ImpulseSpec {
  readonly base: number;
  readonly wave: OscillatorType;
  readonly decay: number;
  readonly partials: readonly Harmonic[];
  /** Optional noise burst: filter type, frequency and length in seconds. */
  readonly noise?: { readonly type: BiquadFilterType; readonly frequency: number; readonly seconds: number; readonly gain: number };
}

const IMPULSES: Readonly<Record<ImpulsePreset, ImpulseSpec>> = {
  tick: {
    base: 2400,
    wave: "sine",
    decay: 0.03,
    partials: [{ ratio: 1, gain: 0.25, decay: 1 }],
    noise: { type: "highpass", frequency: 3000, seconds: 0.03, gain: 0.5 },
  },
  clank: {
    base: 310,
    wave: "triangle",
    decay: 0.35,
    partials: [
      { ratio: 1, gain: 0.5, decay: 1 },
      { ratio: 1.54, gain: 0.35, decay: 0.7 },
      { ratio: 2.69, gain: 0.25, decay: 0.5 },
      { ratio: 4.16, gain: 0.15, decay: 0.35 },
    ],
    noise: { type: "highpass", frequency: 1500, seconds: 0.05, gain: 0.4 },
  },
  bell: {
    base: 660,
    wave: "sine",
    decay: 2.2,
    partials: [
      { ratio: 1, gain: 0.5, decay: 1 },
      { ratio: 2, gain: 0.3, decay: 0.7 },
      { ratio: 2.76, gain: 0.2, decay: 0.5 },
      { ratio: 5.4, gain: 0.1, decay: 0.3 },
    ],
  },
  chime: {
    base: 1175,
    wave: "sine",
    decay: 1.4,
    partials: [
      { ratio: 1, gain: 0.45, decay: 1 },
      { ratio: 2, gain: 0.2, decay: 0.6 },
      { ratio: 3.01, gain: 0.12, decay: 0.4 },
    ],
  },
};

const MASTER = 0.8;

/** Synthesizes every sound with WebAudio. Nothing is created until `unlock` runs on a user gesture. */
export class WebAudioBackend implements AudioBackend {
  readonly requiresGesture = true;
  private ctx: AudioContext | null = null;
  private master: GainNode | null = null;
  private noise: AudioBuffer | null = null;
  private masterGain = 1;

  unlock(): void {
    if (this.ctx === null) {
      const Ctor = (globalThis as { AudioContext?: typeof AudioContext }).AudioContext;
      if (Ctor === undefined) return;
      const ctx = new Ctor();
      const master = ctx.createGain();
      master.gain.value = MASTER * this.masterGain;
      master.connect(ctx.destination);
      this.ctx = ctx;
      this.master = master;
      this.noise = this.makeNoise(ctx);
    }
    if (this.ctx.state === "suspended") this.ctx.resume().catch(() => undefined);
  }

  setMasterGain(gain: number): void {
    this.masterGain = gain;
    if (this.ctx !== null && this.master !== null) {
      this.master.gain.setTargetAtTime(MASTER * gain, this.ctx.currentTime, 0.02);
    }
  }

  impulse(voice: ImpulseVoice): void {
    const ctx = this.ctx;
    if (ctx === null || this.master === null) return;
    const spec = IMPULSES[voice.preset];
    const t = ctx.currentTime;
    const out = this.output(ctx, voice.gain, voice.pan);

    for (const p of spec.partials) {
      const seconds = spec.decay * p.decay;
      const osc = ctx.createOscillator();
      osc.type = spec.wave;
      osc.frequency.value = spec.base * p.ratio * voice.pitch;
      const env = ctx.createGain();
      env.gain.setValueAtTime(p.gain, t);
      env.gain.exponentialRampToValueAtTime(0.0001, t + seconds);
      osc.connect(env);
      env.connect(out.input);
      osc.start(t);
      osc.stop(t + seconds + 0.05);
    }

    if (spec.noise !== undefined && this.noise !== null) {
      const src = ctx.createBufferSource();
      src.buffer = this.noise;
      const filter = ctx.createBiquadFilter();
      filter.type = spec.noise.type;
      filter.frequency.value = spec.noise.frequency * voice.pitch;
      const env = ctx.createGain();
      env.gain.setValueAtTime(spec.noise.gain, t);
      env.gain.exponentialRampToValueAtTime(0.0001, t + spec.noise.seconds);
      src.connect(filter);
      filter.connect(env);
      env.connect(out.input);
      src.start(t);
      src.stop(t + spec.noise.seconds + 0.05);
    }
  }

  startLoop(preset: LoopPreset, params: LoopParams): LoopVoice {
    const ctx = this.ctx;
    if (ctx === null) return { update: () => undefined, stop: () => undefined };
    const out = this.output(ctx, params.gain, params.pan);
    const gain = out.gain;
    const pan = out.pan;
    const sources: (OscillatorNode | AudioBufferSourceNode)[] = [];
    let setRate: (rate: number) => void;

    if (preset === "whir") {
      const filter = ctx.createBiquadFilter();
      filter.type = "lowpass";
      filter.connect(out.input);
      const oscs = [ctx.createOscillator(), ctx.createOscillator()];
      oscs.forEach((osc, i) => {
        osc.type = "sawtooth";
        osc.detune.value = i === 0 ? -7 : 7;
        osc.connect(filter);
        osc.start();
        sources.push(osc);
      });
      setRate = (rate) => {
        const t = ctx.currentTime;
        for (const osc of oscs) osc.frequency.setTargetAtTime(55 * Math.max(0.05, rate), t, 0.05);
        filter.frequency.setTargetAtTime(300 + 400 * Math.max(0, rate), t, 0.05);
      };
    } else {
      const src = ctx.createBufferSource();
      src.buffer = this.noise;
      src.loop = true;
      const filter = ctx.createBiquadFilter();
      filter.type = "bandpass";
      filter.Q.value = 0.8;
      src.connect(filter);
      filter.connect(out.input);
      src.start();
      sources.push(src);
      setRate = (rate) => {
        filter.frequency.setTargetAtTime(200 + 400 * Math.max(0, rate), ctx.currentTime, 0.05);
      };
    }

    setRate(params.rate);
    const rateGain = (p: LoopParams): number => p.gain * (preset === "roll" ? Math.min(1, Math.max(0, p.rate)) : 1);
    gain.gain.value = rateGain(params);

    return {
      update: (p) => {
        const t = ctx.currentTime;
        setRate(p.rate);
        gain.gain.setTargetAtTime(rateGain(p), t, 0.05);
        pan.pan.setTargetAtTime(p.pan, t, 0.05);
      },
      stop: () => {
        gain.gain.setTargetAtTime(0, ctx.currentTime, 0.03);
        for (const s of sources) s.stop(ctx.currentTime + 0.3);
      },
    };
  }

  /** gain -> stereo panner -> master. Sounds connect to `input`. */
  private output(ctx: AudioContext, gainValue: number, panValue: number): { input: AudioNode; gain: GainNode; pan: StereoPannerNode } {
    const gain = ctx.createGain();
    gain.gain.value = gainValue;
    const pan = ctx.createStereoPanner();
    pan.pan.value = panValue;
    gain.connect(pan);
    pan.connect(this.master as GainNode);
    return { input: gain, gain, pan };
  }

  /** One second of white noise from a fixed linear congruential generator. */
  private makeNoise(ctx: AudioContext): AudioBuffer {
    const buffer = ctx.createBuffer(1, ctx.sampleRate, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let s = 0x12345678;
    for (let i = 0; i < data.length; i++) {
      s = (Math.imul(s, 1664525) + 1013904223) >>> 0;
      data[i] = (s / 2147483648) - 1;
    }
    return buffer;
  }
}
