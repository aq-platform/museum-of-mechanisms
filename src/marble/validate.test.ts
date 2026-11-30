import { describe, expect, it } from "vitest";
import { fillerCircuit, fillerStage, layoutPorts } from "../../tests/fixtures/filler";
import { MACHINE } from "../layout";
import type { StageDefinition } from "./types";
import { validateStages } from "./validate";

const stage = (id: string): StageDefinition => fillerStage(id);
const patched = (id: string, patch: Partial<StageDefinition>): StageDefinition => ({ ...stage(id), ...patch });

describe("validateStages", () => {
  it("accepts the 30 fillers and any subset of them", () => {
    expect(() => {
      validateStages(fillerCircuit());
    }).not.toThrow();
    expect(() => {
      validateStages([stage("M30"), stage("M01"), stage("M02")]);
    }).not.toThrow();
    expect(() => {
      validateStages([]);
    }).not.toThrow();
  });

  it("rejects unknown and duplicate ids", () => {
    expect(() => {
      validateStages([patched("M01", { id: "E01" })]);
    }).toThrow(/not a marble machine stage/);
    expect(() => {
      validateStages([stage("M01"), stage("M01")]);
    }).toThrow(/twice/);
  });

  it("keeps every volume inside the reserved machine cylinder", () => {
    const outside = { min: { x: 4, y: 1, z: 4 }, max: { x: 4.5, y: 2, z: 4.5 } };
    expect(() => {
      validateStages([patched("M01", { volumes: [...stage("M01").volumes, outside] })]);
    }).toThrow(/machine radius/);
    const tall = { min: { x: 0, y: 0, z: 0 }, max: { x: 1, y: MACHINE.height + 1, z: 1 } };
    expect(() => {
      validateStages([patched("M01", { volumes: [...stage("M01").volumes, tall] })]);
    }).toThrow(/height/);
  });

  it("allows hold zones only in M09, M11, M13, M26 and M30", () => {
    const m02 = stage("M02");
    expect(() => {
      validateStages([patched("M02", { holdZones: m02.volumes })]);
    }).toThrow(/hold zones/);
    const m11 = stage("M11");
    expect(() => {
      validateStages([patched("M11", { holdZones: m11.volumes })]);
    }).not.toThrow();
  });

  it("wants 1 initial marble in M13, 11 in M30 and none elsewhere, each inside a hold zone", () => {
    const m13 = stage("M13");
    expect(m13.initialMarbles).toHaveLength(1);
    expect(stage("M30").initialMarbles).toHaveLength(11);
    expect(() => {
      validateStages([patched("M13", { initialMarbles: [] })]);
    }).toThrow(/expected 1 initial/);
    expect(() => {
      validateStages([patched("M05", { initialMarbles: [{ x: 0, y: 2, z: 4 }] })]);
    }).toThrow(/expected 0 initial/);
    expect(() => {
      validateStages([patched("M13", { holdZones: [] })]);
    }).toThrow(/hold zones/);
  });

  it("puts both ports inside the stage's own volumes", () => {
    const other = layoutPorts(20);
    expect(() => {
      validateStages([patched("M01", { exit: other.exit })]);
    }).toThrow(/exit port is outside/);
    expect(() => {
      validateStages([patched("M01", { entry: other.entry })]);
    }).toThrow(/entry port is outside/);
  });

  it("requires the exit of each stage to be the entry of the next, M30 feeding M01", () => {
    const m02 = stage("M02");
    const turned = { ...m02.entry, heading: m02.entry.heading + 0.2 };
    expect(() => {
      validateStages([stage("M01"), patched("M02", { entry: turned })]);
    }).toThrow(/M01 exit and M02 entry/);
    expect(() => {
      validateStages([stage("M01"), patched("M30", { exit: { ...stage("M30").exit, heading: 1 } })]);
    }).toThrow(/M30 exit and M01 entry/);
    // Stages that are not neighbours are not compared.
    expect(() => {
      validateStages([stage("M01"), stage("M05")]);
    }).not.toThrow();
  });
});
