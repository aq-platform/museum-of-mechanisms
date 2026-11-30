import type * as RAPIER from "@dimforge/rapier3d-deterministic-compat";
import { Box3 as ThreeBox3, Group, InstancedMesh, Matrix4, Sphere, SphereGeometry, Vector3 } from "three";
import { STAGES } from "../catalog";
import type { MarbleInfo } from "../core/marble-state";
import type { Runtime } from "../core/runtime";
import { FIXED_DT } from "../core/sim";
import { GRAVITY, LAP_STAGE, MARBLE, WORLD } from "./constants";
import { createMarbleBody } from "./marble-body";
import { createStagePlate } from "./plate";
import type { StagePlate } from "./plate";
import { Tracker } from "./tracker";
import type { PassEvent, StageGeometry, StuckEvent } from "./tracker";
import type { MarbleHandle, Rapier, StageContext, StageDefinition, StageInstance, Vec3Like } from "./types";
import { validateStages } from "./validate";

export interface MachineOptions {
  /** Build the brass plates, placards and counters. They draw text to canvases, so headless runs without a DOM turn them off. Default true. */
  plates?: boolean;
}

interface Built {
  readonly def: StageDefinition;
  readonly instance: StageInstance;
  readonly group: Group;
}

/** What the machine measured, for tests and the harness. */
export interface MachineStats {
  readonly time: number;
  readonly passCounts: Readonly<Record<string, number>>;
  readonly laps: number;
  readonly lost: readonly number[];
  readonly stuckEvents: readonly StuckEvent[];
  readonly portViolations: readonly PassEvent[];
}

const catalogOrder = (a: StageDefinition, b: StageDefinition): number => a.id.localeCompare(b.id);

/**
 * The Great Marble Machine (section 5): one Rapier world stepped on the fixed 120 Hz clock, the twelve marbles, and the
 * counting of passes, lost marbles and stuck marbles. Stages are registered with the runtime's registry, so they
 * appear in `window.__museum.marble.stages` and step with everything else.
 */
export class MarbleMachine {
  private readonly built: Built[];
  private readonly geometry: StageGeometry[];
  private readonly plates: StagePlate[] = [];
  private readonly root = new Group();
  private readonly initial: Vec3Like[];
  private readonly initialStages: string[];
  private world!: RAPIER.World;
  private bodies: RAPIER.RigidBody[] = [];
  private tracker!: Tracker;
  private time = 0;
  private readonly mesh: InstancedMesh;
  private readonly matrix = new Matrix4();

  constructor(
    private readonly rt: Runtime,
    private readonly rapier: Rapier,
    definitions: readonly StageDefinition[],
    options: MachineOptions = {},
  ) {
    validateStages(definitions);
    const defs = [...definitions].sort(catalogOrder);
    this.root.name = "marble machine";
    rt.scene.add(this.root);

    this.initial = defs.flatMap((d) => d.initialMarbles ?? []);
    this.initialStages = defs.flatMap((d) => (d.initialMarbles ?? []).map(() => d.id));
    this.geometry = defs.map((d) => ({ id: d.id, exit: d.exit, volumes: d.volumes, holdZones: d.holdZones ?? [] }));

    const ctxFor = (id: string, root: Group): StageContext => ({
      rapier,
      rt,
      id,
      root,
      rng: rt.rng.stream(id),
      marbles: () => this.handles(),
      passCount: (stage) => this.tracker.passCount(stage),
      laps: () => this.tracker.passCount(LAP_STAGE),
    });

    this.built = defs.map((def) => {
      const group = new Group();
      group.name = def.id;
      this.root.add(group);
      return { def, instance: def.create(ctxFor(def.id, group)), group };
    });

    const geometry = new SphereGeometry(MARBLE.radius, 16, 12);
    this.mesh = new InstancedMesh(geometry, rt.materials.get("steel"), this.initial.length);
    this.mesh.castShadow = true;
    this.mesh.frustumCulled = false;
    this.root.add(this.mesh);

    this.rebuild();

    if (options.plates !== false) {
      for (const { def, group } of this.built) {
        const plate = createStagePlate(rt, def.id, def.plate, () => this.tracker.passCount(def.id));
        group.add(plate.group);
        this.plates.push(plate);
      }
    }

    for (const { def, instance } of this.built) {
      const box = new ThreeBox3();
      for (const v of def.volumes) {
        box.expandByPoint(new Vector3(v.min.x, v.min.y, v.min.z));
        box.expandByPoint(new Vector3(v.max.x, v.max.y, v.max.z));
      }
      const bounds = box.getBoundingSphere(new Sphere());
      rt.registry.register({
        id: def.id,
        step: (dt) => {
          instance.step(dt);
        },
        sync: () => {
          instance.sync?.();
        },
        ...(instance.metrics === undefined ? {} : { metrics: () => instance.metrics?.() ?? {} }),
        passCount: () => this.tracker.passCount(def.id),
        bounds,
      });
    }

    rt.sim.afterStep.on((dt) => {
      this.stepWorld(dt);
    });
    rt.sim.resets.on(() => {
      for (const { instance } of this.built) instance.reset?.();
      this.rebuild();
    });
    rt.frames.on(() => {
      this.syncVisuals();
    });
    rt.marble.attach({ marbles: () => this.marbles(), lostCount: () => this.tracker.lostCount() });
  }

  /** The marbles for `window.__museum.marble.marbles`. */
  marbles(): readonly MarbleInfo[] {
    return this.bodies.map((b, id) => {
      const p = b.translation();
      return { id, position: { x: p.x, y: p.y, z: p.z }, stage: this.tracker.stageOf(id) };
    });
  }

  passCount(id: string): number {
    return this.tracker.passCount(id);
  }

  /** Marbles that have passed the exit of M30. */
  laps(): number {
    return this.tracker.passCount(LAP_STAGE);
  }

  stats(): MachineStats {
    return {
      time: this.time,
      passCounts: Object.fromEntries(STAGES.map((s) => [s.id, this.tracker.passCount(s.id)])),
      laps: this.laps(),
      lost: this.tracker.lostMarbles(),
      stuckEvents: this.tracker.stuckEvents(),
      portViolations: this.tracker.portViolations(),
    };
  }

  /** Every forward pass of an exit port so far. */
  passes(): readonly PassEvent[] {
    return this.tracker.passes();
  }

  /** The physics world, for tests that inspect bodies. Replaced by Reset all. */
  get physics(): RAPIER.World {
    return this.world;
  }

  private handles(): readonly MarbleHandle[] {
    return this.bodies.map((body, id) => ({ id, body }));
  }

  /** A fresh world: every stage builds its bodies, then the marbles are created where the stages say. */
  private rebuild(): void {
    if (this.world !== undefined) this.world.free();
    const world = new this.rapier.World({ x: 0, y: -GRAVITY, z: 0 });
    world.timestep = FIXED_DT;
    world.integrationParameters.lengthUnit = WORLD.lengthUnit;
    world.integrationParameters.normalizedPredictionDistance = WORLD.predictionDistance;
    this.world = world;
    for (const { instance } of this.built) instance.build(world);
    this.bodies = this.initial.map((p) => createMarbleBody(this.rapier, world, p));
    this.time = 0;
    this.tracker = new Tracker(
      this.geometry,
      this.initial,
      (event) => {
        const def = this.built.find((b) => b.def.id === event.stage)?.def;
        if (def !== undefined) this.rt.audio.impulse(def.exit.position, def.sound.pass);
      },
      this.initialStages,
    );
  }

  private stepWorld(dt: number): void {
    // World.step() is this pipeline step followed by a re-wrap of every body and collider, for the pieces that tearing
    // soft bodies split off. The machine has no soft bodies, and that pass took a third of a full-circuit run.
    const w = this.world;
    w.physicsPipeline.step(w.gravity, w.integrationParameters, w.islands, w.broadPhase, w.narrowPhase, w.bodies, w.colliders, w.softBodies, w.impulseJoints, w.multibodyJoints, w.ccdSolver);
    this.time += dt;
    this.tracker.update(
      this.time,
      this.bodies.map((b) => b.translation()),
      this.bodies.map((b) => b.linvel()),
    );
  }

  private syncVisuals(): void {
    this.bodies.forEach((b, i) => {
      const p = b.translation();
      this.matrix.makeTranslation(p.x, p.y, p.z);
      this.mesh.setMatrixAt(i, this.matrix);
    });
    this.mesh.instanceMatrix.needsUpdate = true;
    for (const plate of this.plates) plate.update();
  }
}
