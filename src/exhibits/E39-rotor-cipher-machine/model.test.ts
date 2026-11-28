import { describe, expect, it } from "vitest";
import { RngStream } from "../../core/rng";
import { createMachine, createModel, encipher } from "./model";
import type { RotorModel } from "./model";

const FPS = 120;

function run(model: RotorModel, seconds: number): void {
  for (let i = 0; i < seconds * FPS; i++) model.step(1 / FPS);
}

describe("E39 rotor cipher machine", () => {
  it("encrypts AAAAA to BDZGO from AAA with rotors I-II-III and reflector B (R26)", () => {
    expect(encipher("AAA", "AAAAA")).toBe("BDZGO");
  });

  it("is reciprocal: enciphering the ciphertext from the same start returns the text", () => {
    const text = "WETTERBERICHTFUER";
    expect(encipher("QEV", encipher("QEV", text))).toBe(text);
  });

  it("never maps a letter to itself", () => {
    const out = encipher("AAA", "A".repeat(200));
    for (const ch of out) expect(ch).not.toBe("A");
  });

  it("double-steps the middle rotor: ADU -> ADV -> AEW -> BFX", () => {
    const m = createMachine("ADU");
    const seen = [1, 2, 3].map(() => {
      m.press(0);
      return [...m.positions].map((p) => String.fromCharCode(65 + p)).join("");
    });
    expect(seen).toEqual(["ADV", "AEW", "BFX"]);
  });

  function check(model: RotorModel, seconds: number): void {
    run(model, seconds);
    const m = model.metrics;
    expect(m["vectorCiphertext"]).toBe("BDZGO");
    expect(model.criterion.met, model.criterion.detail).toBe(true);
  }

  it("the running model meets its criterion at the default setting for 60 s", () => {
    const model = createModel(new RngStream("E39", 1));
    run(model, 3);
    expect(model.metrics["plaintext"]).toBe("AAAAA");
    expect(model.metrics["ciphertext"]).toBe("BDZGO");
    for (let t = 0; t < 60; t += 0.25) check(model, 0.25);
    expect(model.metrics["sessions"]).toBeGreaterThan(5);
  });

  it("meets it with a long message, a double-step start and fast typing", () => {
    const model = createModel(new RngStream("E39", 1));
    model.start = "ADU";
    model.message = "THEQUICKBROWNFOX";
    model.rate = 8;
    run(model, 2.1);
    expect(model.metrics["ciphertext"]).toBe(encipher("ADU", "THEQUICKBROWNFOX"));
    for (let t = 0; t < 60; t += 0.25) check(model, 0.25);
  });

  it("meets it at the slowest typing and a different start, and after reset", () => {
    const model = createModel(new RngStream("E39", 1));
    model.start = "KQV";
    model.message = "ENIGMA";
    model.rate = 0.5;
    for (let t = 0; t < 60; t += 0.5) check(model, 0.5);
    model.reset();
    expect(model.message).toBe("AAAAA");
    run(model, 3);
    expect(model.metrics["ciphertext"]).toBe("BDZGO");
  });
});
