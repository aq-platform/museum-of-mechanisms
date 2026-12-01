// @vitest-environment happy-dom
import { beforeAll, describe, expect, it } from "vitest";
import { BoxGeometry, Mesh, MeshStandardMaterial, PointLight } from "three";
import { EXHIBITS } from "../../src/catalog";
import { collectExhibits } from "../../src/exhibits/discover";
import type { ExhibitCore, ExhibitDefinition, ExhibitView, ViewContext } from "../../src/exhibits/types";
import type { CheckInput } from "./check";
import { checkExhibit, installFakeCanvas, modelSourceProblems } from "./check";
import { wheel } from "./fixtures/wheel";
import * as wheelStrings from "./fixtures/wheel/strings";
import { SHOWPIECE, wheelShowpiece } from "./fixtures/wheel/showpiece";
import * as showpieceStrings from "./fixtures/wheel/showpiece";
import wheelModelSource from "./fixtures/wheel/model.ts?raw";

const realStrings = import.meta.glob("../../src/strings/*.ts", { eager: true });
const realExhibits = import.meta.glob("../../src/exhibits/*/index.ts", { eager: true });
const realModels = import.meta.glob("../../src/exhibits/*/model.ts", { eager: true, query: "?raw", import: "default" }) as Record<string, string>;

beforeAll(installFakeCanvas);

describe("exhibit conformance", () => {
  const definitions = collectExhibits(realExhibits);

  it("finds all 40 exhibit directories, E01 to E40", () => {
    expect(definitions.map((d) => d.id)).toEqual(EXHIBITS.map((e) => e.id));
  });

  for (const definition of definitions) {
    it(`${definition.id} conforms to the exhibit contract`, () => {
      const dir = Object.keys(realModels).find((p) => p.includes(`/${definition.id}-`));
      const problems = checkExhibit({
        definition,
        stringModules: realStrings,
        modelSource: dir === undefined ? undefined : realModels[dir],
      });
      expect(problems).toEqual([]);
    });
  }
});

// The fixture lives under tests/ and uses its own E01 strings with the museum's ui strings.
const fixtureStrings = { "../../src/strings/ui.ts": realStrings["../../src/strings/ui.ts"], "../../src/strings/E01.ts": wheelStrings };
const good = { definition: wheel, stringModules: fixtureStrings, modelSource: wheelModelSource };

describe("the conformance check itself", () => {
  it("passes the fixture exhibit", () => {
    expect(checkExhibit(good)).toEqual([]);
  });

  it("flags a model that imports Three.js or the DOM", () => {
    expect(modelSourceProblems('import { Vector3 } from "three";')).toContain("model.ts imports Three.js");
    expect(modelSourceProblems("const x = document.body;")[0]).toMatch(/uses the DOM/);
    expect(modelSourceProblems("const x = Math.random();")[0]).toMatch(/Math\.random/);
    expect(modelSourceProblems("// the document is a comment\nconst a = 1;")).toEqual([]);
    expect(checkExhibit({ ...good, modelSource: undefined })).toContain("model.ts is missing");
  });
});

type Model = ExhibitCore["model"];
const patchModel = (props: PropertyDescriptorMap): ExhibitDefinition => ({
  ...wheel,
  create: (rng) => {
    const core = wheel.create(rng);
    return { ...core, model: Object.create(core.model, props) as Model };
  },
});
const patchView = (patch: (view: ExhibitView, ctx: ViewContext) => ExhibitView): ExhibitDefinition => ({
  ...wheel,
  create: (rng) => {
    const core = wheel.create(rng);
    return { ...core, createView: (ctx) => patch(core.createView(ctx), ctx) };
  },
});
const patchControls = (controls: ExhibitCore["controls"]): ExhibitDefinition => ({ ...wheel, create: (rng) => ({ ...wheel.create(rng), controls }) });
const withStrings = (change: (en: Record<string, string>, es: Record<string, string>) => void): Record<string, unknown> => {
  const en = { ...wheelStrings.en } as Record<string, string>;
  const es = { ...wheelStrings.es } as Record<string, string>;
  change(en, es);
  return { ...fixtureStrings, "../../src/strings/E01.ts": { en, es } };
};

const violations: [string, Partial<CheckInput>, string][] = [
  ["fewer than five parts", { definition: { ...wheel, parts: wheel.parts.slice(0, 4) } }, "need at least 5"],
  ["a part that is never named", { definition: { ...wheel, parts: [...wheel.parts, "ghost"] } }, "never named the parts ghost"],
  ["no readout", { definition: { ...wheel, readouts: [] } }, "no readout"],
  ["a non-camelCase metric", { definition: patchModel({ metrics: { get: () => ({ bad_key: 1 }) } }) }, 'metric "bad_key" is not camelCase'],
  ["a metric that is not finite", { definition: patchModel({ metrics: { get: () => ({ angularSpeed: NaN, revolutions: 0, teethPassed: 0 }) } }) }, "not a finite"],
  [
    "a step over budget",
    {
      definition: patchModel({
        step: {
          value(this: Model, dt: number) {
            let x = 0;
            for (let i = 0; i < 20000; i++) x += Math.sqrt(i);
            if (x < 0) throw new Error("unreachable");
            Object.getPrototypeOf(this).step(dt);
          },
        },
      }),
    },
    "step() costs",
  ],
  [
    "a model that is not deterministic",
    {
      definition: patchModel({
        metrics: { get: () => ({ angularSpeed: Math.random(), revolutions: 0, teethPassed: 0 }) },
      }),
    },
    "same seed differ",
  ],
  ["a reset that restores nothing", { definition: patchModel({ reset: { value: () => undefined } }) }, "reset() does not return"],
  ["no controls", { definition: patchControls([]) }, "no exhibit-specific control"],
  [
    "controls that change nothing",
    { definition: patchControls([{ id: "speed", kind: "toggle", get: () => false, set: () => undefined }]) },
    "no control changes the model's behaviour",
  ],
  [
    "a slider that starts outside its range",
    { definition: patchControls([{ id: "speed", kind: "slider", min: 1, max: 2, step: 0.1, unit: "none", get: () => 5, set: () => undefined }]) },
    "outside 1-2",
  ],
  [
    "a pad without presets",
    { definition: patchControls([{ id: "ink", kind: "pad", presets: [], draw: () => undefined }]) },
    "needs preset paths for keyboard users",
  ],
  ["a view that makes no sound", { definition: patchView((v) => ({ ...v, sync: () => undefined })) }, "no sound in 20 s"],
  [
    "a sound that ignores the motion",
    {
      definition: patchView((v, ctx) => ({
        ...v,
        sync() {
          v.sync();
          ctx.audio.impulse(v.root, { preset: "tick" });
        },
      })),
    },
    "continue while paused",
  ],
  ["a cutaway that reveals nothing", { definition: patchView((v) => ({ ...v, setCutaway: () => undefined })) }, "cutaway reveals nothing"],
  [
    "a cutaway that cannot be undone",
    {
      definition: patchView((v) => ({
        ...v,
        setCutaway(on) {
          if (on) v.setCutaway(true);
        },
      })),
    },
    "does not restore",
  ],
  [
    "an exhibit wider than its size limit",
    {
      definition: patchView((v, ctx) => {
        v.root.add(new Mesh(new BoxGeometry(5, 0.2, 0.2), ctx.materials.get("steel")));
        return v;
      }),
    },
    "exceeds the size limit",
  ],
  [
    "a light in the view",
    {
      definition: patchView((v) => {
        v.root.add(new PointLight());
        return v;
      }),
    },
    "must not create lights",
  ],
  [
    "a default grey material",
    {
      definition: patchView((v) => {
        v.root.add(new Mesh(new BoxGeometry(0.1, 0.1, 0.1), new MeshStandardMaterial()));
        return v;
      }),
    },
    "(R17)",
  ],
  ["a missing Spanish part name", { stringModules: withStrings((_en, es) => delete es["part.wheel"]) }, "string part.wheel is missing in es"],
  ["a missing summary", { stringModules: withStrings((en) => delete en["summary"]) }, "string summary is missing in en"],
  ["a placard over 80 words", { stringModules: withStrings((en) => (en["placard"] = Array.from({ length: 81 }, () => "word").join(" "))) }, "has 81 words"],
  ["a placard under 40 words", { stringModules: withStrings((_en, es) => (es["placard"] = "demasiado corto")) }, "has 2 words"],
];

describe("the conformance check rejects", () => {
  for (const [name, change, expected] of violations) {
    it(name, () => {
      const problems = checkExhibit({ ...good, ...change });
      expect(problems.some((p) => p.includes(expected)), `${expected} in ${JSON.stringify(problems)}`).toBe(true);
    });
  }
});

describe("the conformance check for showpieces (E08, E15, E19, E28, E32, E35, E36, E40)", () => {
  const strings = { "../../src/strings/ui.ts": realStrings["../../src/strings/ui.ts"], "../../src/strings/E36.ts": showpieceStrings };
  const showpiece = { definition: wheelShowpiece, stringModules: strings, modelSource: wheelModelSource };
  const withSpec = (change: Partial<typeof SHOWPIECE>): ExhibitDefinition => ({ ...wheelShowpiece, showpiece: { ...SHOWPIECE, ...change } });
  const withoutString = (key: string): Record<string, unknown> => {
    const en = { ...showpieceStrings.en } as Record<string, string>;
    delete en[key];
    return { ...strings, "../../src/strings/E36.ts": { en, es: showpieceStrings.es } };
  };

  it("passes the fixture showpiece", () => {
    expect(checkExhibit(showpiece)).toEqual([]);
  });

  const violations: [string, Partial<CheckInput>, string][] = [
    ["a showpiece without an exploded view", { definition: { ...wheelShowpiece, showpiece: undefined } }, "is a showpiece and declares no exploded view"],
    ["a plain exhibit with an exploded view", { definition: { ...wheel, showpiece: SHOWPIECE } }, "is not a showpiece but declares"],
    ["a part with no offset", { definition: withSpec({ exploded: { ...SHOWPIECE.exploded, axle: undefined as never } }) }, 'no offset for part "axle"'],
    ["an offset for an unknown part", { definition: withSpec({ exploded: { ...SHOWPIECE.exploded, ghost: [0, 1, 0] } }) }, '"ghost", which is not a declared part'],
    [
      "parts that barely move",
      { definition: withSpec({ exploded: { wheel: [0, 0, 0.5], spoke: [0, 0, 0], axle: [0, 0, 0], pointer: [0, 0, 0], casing: [0, 0, 0], innerGear: [0, 0, 0] } }) },
      "only 1 of 6 parts separate",
    ],
    ["an exploded view larger than its box", { definition: withSpec({ exploded: { ...SHOWPIECE.exploded, casing: [0, 3, 0] } }) }, "exploded at"],
    ["only two steps", { definition: withSpec({ steps: [["wheel"], ["axle"]] as never }) }, "needs 3 steps, has 2"],
    ["a step that highlights nothing", { definition: withSpec({ steps: [["wheel"], [], ["casing"]] }) }, "step 2 highlights no part"],
    ["a step that names an unknown part", { definition: withSpec({ steps: [["wheel"], ["ghost"], ["casing"]] }) }, 'step 2 highlights "ghost"'],
    ["two steps that light the same parts", { definition: withSpec({ steps: [["wheel"], ["wheel"], ["casing"]] }) }, "steps 1 and 2 highlight the same parts"],
    ["a missing step text", { stringModules: withoutString("step.2") }, "string step.2 is missing in en"],
  ];
  for (const [name, change, expected] of violations) {
    it(`rejects ${name}`, () => {
      const problems = checkExhibit({ ...showpiece, ...change });
      expect(problems.some((p) => p.includes(expected)), `${expected} in ${JSON.stringify(problems)}`).toBe(true);
    });
  }
});
