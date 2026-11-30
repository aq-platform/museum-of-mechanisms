import { describe, expect, it } from "vitest";
import { PATIENCE, RaceController } from "./controller";
import type { MarbleState } from "./controller";
import { buildTrack } from "./track";

const track = buildTrack();
const DT = 1 / 120;

const seatedAt = (id: number, lane: "cycloid" | "straight", speed = 0): MarbleState => ({ id, position: track.pockets[lane].rest, speed });
const away = (id: number): MarbleState => ({ id, position: { x: 3, y: 5.5, z: -2 }, speed: 0.5 });
const crossing = (id: number, z: number): MarbleState => ({ id, position: { x: 1.94, y: 4.5, z }, speed: 2 });

function run(c: RaceController, seconds: number, marbles: () => MarbleState[]): void {
  for (let i = 0; i < Math.round(seconds / DT); i++) c.update(DT, marbles());
}

describe("RaceController", () => {
  const pass = (c: RaceController, id: number): void => {
    for (const x of [track.pivot.x + 0.3, track.pivot.x - 0.05, track.pivot.x - 0.15, track.pivot.x - 0.2, track.pivot.x - 0.3]) {
      c.update(DT, [{ id, position: { x, y: track.pivot.y, z: track.pivot.z }, speed: 0.5 }]);
    }
  };

  it("sends the first marble to the cycloid lane, the second to the straight lane and holds both until two are seated", () => {
    const released: number[] = [];
    const c = new RaceController(track, () => released.push(1), () => undefined);
    expect(c.tongue).toBe("cycloid");
    // The first marble clears the tongue: the switch turns for the second.
    pass(c, 1);
    expect(c.tongue).toBe("straight");
    run(c, 3, () => [seatedAt(1, "cycloid")]);
    expect(c.pinsDown).toBe(false);
    expect(released).toHaveLength(0);
    // The second clears it: the switch is back for the next pair.
    pass(c, 2);
    expect(c.tongue).toBe("cycloid");
    // Two seated: the pins drop together.
    run(c, 0.1, () => [seatedAt(1, "cycloid"), seatedAt(2, "straight")]);
    expect(c.pinsDown).toBe(true);
    expect(released).toHaveLength(1);
    expect(c.pairsRaced).toBe(1);
  });

  it("does not swing the tongue under a marble that is on it or about to be", () => {
    const c = new RaceController(track, () => undefined, () => undefined);
    const at = (id: number, dx: number): MarbleState => ({ id, position: { x: track.pivot.x + dx, y: track.pivot.y, z: track.pivot.z }, speed: 0.5 });
    // A marble crosses the tip as another comes up behind it: the tongue waits for the second to be on its way.
    for (const dx of [0.3, 0.1, -0.05, -0.15, -0.2]) c.update(DT, [at(1, dx), at(2, dx + 0.25)]);
    expect(c.tongue).toBe("cycloid");
    c.update(DT, [at(1, -0.3), at(2, -0.05)]);
    expect(c.tongue).toBe("cycloid");
    // Both went down the cycloid branch and both are past the tip: it turns, once, for the next.
    c.update(DT, [at(1, -0.4), at(2, -0.3)]);
    expect(c.tongue).toBe("straight");
  });

  it("keeps the entry gate shut from the moment a marble passes it until the tongue is free and turned for the next", () => {
    const c = new RaceController(track, () => undefined, () => undefined);
    const gateZ = track.gate.rest.z;
    const feed = (id: number, z: number): MarbleState => ({ id, position: { x: 3.25, y: track.pivot.y + 0.3, z }, speed: 0.5 });
    expect(c.gateOpen).toBe(true);
    // The marble waiting at the gate does not shut it; one beyond the gate does.
    c.update(DT, [feed(1, gateZ + 0.02)]);
    expect(c.gateOpen).toBe(true);
    c.update(DT, [feed(1, gateZ - 0.1)]);
    expect(c.gateOpen).toBe(false);
    pass(c, 1);
    // It has cleared the tongue, which turns at once, and the gate opens for the next.
    c.update(DT, []);
    expect(c.tongue).toBe("straight");
    expect(c.gateOpen).toBe(true);
  });

  it("turns the switch only for marbles that go past its tip", () => {
    const c = new RaceController(track, () => undefined, () => undefined);
    // A marble far away, and one that is on the tongue but has not left it, change nothing.
    c.update(DT, [{ id: 1, position: { x: 3.2, y: track.pivot.y, z: -2.5 }, speed: 0.5 }]);
    c.update(DT, [{ id: 1, position: { x: track.pivot.x - 0.05, y: track.pivot.y, z: track.pivot.z }, speed: 0.5 }]);
    expect(c.tongue).toBe("cycloid");
  });

  it("names the lane that crosses the finish line first the winner, once, and keeps it until the next pair", () => {
    const winners: string[] = [];
    const c = new RaceController(track, () => undefined, (lane) => winners.push(lane));
    run(c, 0.1, () => [seatedAt(1, "cycloid"), seatedAt(2, "straight")]);
    run(c, 0.1, () => [crossing(1, track.finishZ + 0.01), crossing(2, track.finishZ - 0.2)]);
    run(c, 0.2, () => [crossing(1, track.finishZ + 0.3), crossing(2, track.finishZ + 0.01)]);
    expect(winners).toEqual(["cycloid"]);
    expect(c.winner).toBe("cycloid");
    expect(c.wonBy).toEqual({ cycloid: 1, straight: 0 });
    expect(c.times.cycloid).toBeLessThan(c.times.straight);
    run(c, 2, () => [away(1), away(2)]);
    expect(c.winner).toBe("cycloid");
    expect(c.pinsDown).toBe(false);
    // The next pair clears the display.
    run(c, 0.1, () => [seatedAt(3, "cycloid"), seatedAt(4, "straight")]);
    expect(c.winner).toBeNull();
  });

  it("finishes recording a race before releasing the next seated pair", () => {
    const winners: string[] = [];
    const c = new RaceController(track, () => undefined, (lane) => winners.push(lane));
    c.update(DT, [seatedAt(1, "cycloid"), seatedAt(2, "straight")]);
    const next = [seatedAt(3, "cycloid"), seatedAt(4, "straight")];
    // The previous pair has cleared the pockets but has not reached the finish.
    run(c, 0.5, () => [away(1), away(2)]);
    c.update(DT, [away(1), away(2), ...next]);
    expect(c.pinsDown).toBe(false);
    expect(c.pairsRaced).toBe(1);
    c.update(DT, [crossing(1, track.finishZ + 0.01), away(2), ...next]);
    expect(winners).toEqual(["cycloid"]);
    expect(c.pairsRaced).toBe(1);
    c.update(DT, [crossing(1, track.finishZ + 0.1), crossing(2, track.finishZ + 0.01), ...next]);
    expect(c.pairsRaced).toBe(2);
    expect(c.pinsDown).toBe(true);
    expect(c.times.cycloid).toBeLessThan(c.times.straight);
  });

  it("lets a marble that has waited too long for a partner race alone, with no winner", () => {
    const winners: string[] = [];
    const c = new RaceController(track, () => undefined, (lane) => winners.push(lane));
    run(c, PATIENCE - 1, () => [seatedAt(1, "cycloid")]);
    expect(c.pinsDown).toBe(false);
    run(c, 2, () => [seatedAt(1, "cycloid")]);
    expect(c.pinsDown).toBe(true);
    expect(c.pairsRaced).toBe(0);
    run(c, 0.5, () => [crossing(1, track.finishZ + 0.01)]);
    expect(winners).toEqual([]);
    expect(c.winner).toBeNull();
  });

  it("keeps the pins down until the marbles have left the pockets, then raises them", () => {
    const c = new RaceController(track, () => undefined, () => undefined);
    run(c, 0.1, () => [seatedAt(1, "cycloid"), seatedAt(2, "straight")]);
    run(c, 1, () => [seatedAt(1, "cycloid", 0.2), seatedAt(2, "straight", 0.2)]);
    expect(c.pinsDown).toBe(true);
    run(c, 1, () => [away(1), away(2)]);
    expect(c.pinsDown).toBe(false);
  });

  it("returns to the start on reset", () => {
    const c = new RaceController(track, () => undefined, () => undefined);
    run(c, 0.1, () => [seatedAt(1, "cycloid"), seatedAt(2, "straight")]);
    c.reset();
    expect(c.pinsDown).toBe(false);
    expect(c.pairsRaced).toBe(0);
    expect(c.tongue).toBe("cycloid");
    expect(c.winner).toBeNull();
  });
});
