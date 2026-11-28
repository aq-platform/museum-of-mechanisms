import { afterEach, describe, expect, it, vi } from "vitest";
import { AudioEngine, REFERENCE_DISTANCE, VOICE_LIMIT } from "./engine";
import { NullBackend } from "./null-backend";
import type { AudioEvent } from "./null-backend";
import { WebAudioBackend } from "./web-backend";

const at = (x: number, y = 0, z = 0): { x: number; y: number; z: number } => ({ x, y, z });
const impulses = (b: NullBackend): Extract<AudioEvent, { type: "impulse" }>[] =>
  b.events.filter((e): e is Extract<AudioEvent, { type: "impulse" }> => e.type === "impulse");

function setup(): { backend: NullBackend; audio: AudioEngine; clock: { t: number } } {
  const backend = new NullBackend();
  const clock = { t: 0 };
  return { backend, audio: new AudioEngine(backend, { now: () => clock.t }), clock };
}

describe("AudioEngine", () => {
  it("records impulses with preset, pitch and gain on the null backend", () => {
    const { backend, audio } = setup();
    audio.impulse(at(0), { preset: "bell", pitch: 1.5, gain: 0.8 });
    const [e] = impulses(backend);
    expect(e?.voice).toEqual({ preset: "bell", pitch: 1.5, gain: 0.8, pan: 0 });
  });

  it("gets quieter with distance and drops sounds out of earshot", () => {
    const { backend, audio } = setup();
    audio.impulse(at(0), { preset: "tick" });
    audio.impulse(at(REFERENCE_DISTANCE * 2), { preset: "tick" });
    audio.impulse(at(1000), { preset: "tick" });
    const gains = impulses(backend).map((e) => e.voice.gain);
    expect(gains).toHaveLength(2);
    expect(gains[0]).toBe(1);
    expect(gains[1]).toBeCloseTo(0.2, 9);
  });

  it("pans by the listener's heading", () => {
    const { backend, audio } = setup();
    audio.setListener(at(0), 0);
    audio.impulse(at(5, 0, 0), { preset: "tick" });
    audio.impulse(at(-5, 0, 0), { preset: "tick" });
    audio.impulse(at(0, 0, -5), { preset: "tick" });
    const pans = impulses(backend).map((e) => e.voice.pan);
    expect(pans[0]).toBeCloseTo(1, 9);
    expect(pans[1]).toBeCloseTo(-1, 9);
    expect(pans[2]).toBeCloseTo(0, 9);
  });

  it("limits the number of simultaneous voices and frees them as sounds end", () => {
    const { backend, audio, clock } = setup();
    for (let i = 0; i < VOICE_LIMIT + 10; i++) audio.impulse(at(0), { preset: "bell" });
    expect(impulses(backend)).toHaveLength(VOICE_LIMIT);
    clock.t = 10;
    audio.impulse(at(0), { preset: "bell" });
    expect(impulses(backend)).toHaveLength(VOICE_LIMIT + 1);
  });

  it("mutes everything", () => {
    const { backend, audio } = setup();
    audio.setMuted(true);
    audio.impulse(at(0), { preset: "clank" });
    expect(impulses(backend)).toHaveLength(0);
    expect(backend.events).toContainEqual({ type: "master", gain: 0 });
    audio.setMuted(false);
    audio.impulse(at(0), { preset: "clank" });
    expect(impulses(backend)).toHaveLength(1);
  });

  it("silences loops while muted and restores them afterwards", () => {
    const { backend, audio } = setup();
    const loop = audio.loop({ position: at(0) }, { preset: "whir" });
    audio.setMuted(true);
    loop.update({ rate: 2 });
    audio.setMuted(false);
    loop.update({ rate: 2 });
    const gains = backend.events.filter((e) => e.type === "loopUpdate").map((e) => (e as Extract<AudioEvent, { type: "loopUpdate" }>).params.gain);
    expect(gains).toEqual([0, 1]);
  });

  it("runs loops that follow their source, change rate, and stop", () => {
    const { backend, audio } = setup();
    const source = { position: at(0) };
    const loop = audio.loop(source, { preset: "whir", rate: 2 });
    loop.update({ rate: 3 });
    audio.setListener(at(REFERENCE_DISTANCE));
    loop.stop();
    loop.update({ rate: 9 });
    const types = backend.events.map((e) => e.type);
    expect(types).toEqual(["loopStart", "loopUpdate", "loopUpdate", "loopStop"]);
    const update = backend.events[1];
    expect(update).toMatchObject({ type: "loopUpdate", params: { rate: 3, gain: 1 } });
    expect(backend.events[2]).toMatchObject({ params: { rate: 3 } });
    expect((backend.events[2] as Extract<AudioEvent, { type: "loopUpdate" }>).params.gain).toBeCloseTo(0.5, 9);
    expect(audio.voiceCount).toBe(0);
  });

  it("makes an inert loop handle past the voice limit", () => {
    const { backend, audio } = setup();
    const source = { position: at(0) };
    for (let i = 0; i < VOICE_LIMIT; i++) audio.loop(source, { preset: "roll" });
    const extra = audio.loop(source, { preset: "roll" });
    extra.update({ rate: 2 });
    extra.stop();
    expect(backend.events.filter((e) => e.type === "loopStart")).toHaveLength(VOICE_LIMIT);
  });
});

describe("audio before a user gesture", () => {
  const original = (globalThis as { AudioContext?: unknown }).AudioContext;
  afterEach(() => {
    (globalThis as { AudioContext?: unknown }).AudioContext = original;
  });

  /** A stand-in context: any property is a function or an object that tolerates any call. */
  function fakeNode(): unknown {
    const fn = (): unknown => fakeNode();
    return new Proxy(fn, {
      get: (_t, prop) => (prop === "then" ? undefined : prop === "length" ? 1 : prop === "state" ? "suspended" : fakeNode()),
      set: () => true,
      apply: () => fakeNode(),
    });
  }

  it("creates no AudioContext and plays nothing until the first gesture", () => {
    const created = vi.fn();
    class FakeContext {
      state = "suspended";
      currentTime = 0;
      sampleRate = 8000;
      destination = fakeNode();
      constructor() {
        created();
      }
      resume(): Promise<void> {
        this.state = "running";
        return Promise.resolve();
      }
      createGain = (): unknown => fakeNode();
      createOscillator = (): unknown => fakeNode();
      createBiquadFilter = (): unknown => fakeNode();
      createBufferSource = (): unknown => fakeNode();
      createStereoPanner = (): unknown => fakeNode();
      createBuffer = (_c: number, n: number): unknown => ({ getChannelData: () => new Float32Array(n) });
    }
    (globalThis as { AudioContext?: unknown }).AudioContext = FakeContext;

    const warn = vi.spyOn(console, "warn").mockImplementation(() => undefined);
    const error = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const audio = new AudioEngine(new WebAudioBackend());
    const target = new EventTarget();
    audio.unlockOnGesture(target);

    const source = { position: at(0) };
    const loop = audio.loop(source, { preset: "whir" });
    audio.impulse(at(0), { preset: "bell" });
    loop.update({ rate: 2 });
    expect(created).not.toHaveBeenCalled();
    expect(audio.unlocked).toBe(false);

    target.dispatchEvent(new Event("pointerdown"));
    expect(created).toHaveBeenCalledTimes(1);
    expect(audio.unlocked).toBe(true);

    // Every preset can now play without throwing.
    for (const preset of ["tick", "clank", "bell", "chime"] as const) audio.impulse(at(0), { preset });
    const roll = audio.loop(source, { preset: "roll" });
    roll.update({ rate: 1 });
    roll.stop();
    loop.stop();

    target.dispatchEvent(new Event("pointerdown"));
    expect(created).toHaveBeenCalledTimes(1);
    expect(warn).not.toHaveBeenCalled();
    expect(error).not.toHaveBeenCalled();
    warn.mockRestore();
    error.mockRestore();
  });

  it("is silent and creates nothing when there is no AudioContext at all", () => {
    (globalThis as { AudioContext?: unknown }).AudioContext = undefined;
    const audio = new AudioEngine(new WebAudioBackend());
    audio.unlock();
    audio.impulse(at(0), { preset: "bell" });
    expect(audio.loop({ position: at(0) }, { preset: "roll" })).toBeDefined();
  });
});
