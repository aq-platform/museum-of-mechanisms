/**
 * What stands in the building: plinths, the stairs and railings, hall title signs, lamps and the lobby doors.
 */
import {
  BoxGeometry,
  CylinderGeometry,
  Group,
  InstancedMesh,
  Matrix4,
  Mesh,
  MeshBasicMaterial,
  MeshStandardMaterial,
  PlaneGeometry,
  SphereGeometry,
  TorusGeometry,
  Vector3,
} from "three";
import type { BufferGeometry, Material, Object3D } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import type { Materials } from "../core/materials";
import { createTextTexture } from "../core/text-texture";
import type { TextTexture } from "../core/text-texture";
import type { Strings } from "../core/strings";
import { HALLS, HALL_HEIGHT, LOBBY, MEZZANINE, PLINTHS, ROTUNDA, hallToWorld } from "../layout";
import type { Hall } from "../layout";
import { hallFrame } from "./shell";
import { DOOR_ANGLES, RAILING_HEIGHT, STAIR_PLANS, stairSideOffset } from "./world";
import type { StairPlan } from "./world";

const PLINTH_CAP = 0.04;
const STEP_COUNT = 25;
/** Where the title sign hangs in each hall: just inside the doorway. */
const SIGN_U = 21;
const SIGN_WIDTH = 5;
const SIGN_BOTTOM = 3.3;
const LAMP_ROW_U = [25, 34, 43, 52];
const LAMP_HEIGHT = 3.4;

export interface Fixtures {
  readonly group: Group;
  /** Plinth tops, by exhibit id: `mount:E07` in the scene. Exhibits add their meshes here. */
  readonly mounts: ReadonlyMap<string, Group>;
  /** Step meshes a click can walk to. */
  readonly walkable: Object3D[];
  /** World positions of every lamp. */
  readonly lamps: readonly Vector3[];
  /** The emissive material of the lamp bulbs, which the night lighting brightens. */
  readonly bulbs: MeshStandardMaterial;
  /** Redraws the title signs in the current language. */
  retitle(): void;
}

function mesh(geometry: BufferGeometry, material: Material, x = 0, y = 0, z = 0): Mesh {
  const m = new Mesh(geometry, material);
  m.position.set(x, y, z);
  return m;
}

function buildPlinths(materials: Materials): { group: Group; mounts: Map<string, Group> } {
  const group = new Group();
  group.name = "plinths";
  const mounts = new Map<string, Group>();
  for (const p of PLINTHS) {
    const g = new Group();
    g.name = `plinth:${p.id}`;
    g.position.set(p.x, 0, p.z);
    // Local x runs along the hall (the plinth's depth) and local z across it (its width).
    g.rotation.y = -p.yaw;
    const body = mesh(new BoxGeometry(p.plinth.depth, p.plinth.height - PLINTH_CAP, p.plinth.width), materials.get("wood"), 0, (p.plinth.height - PLINTH_CAP) / 2, 0);
    const cap = mesh(new BoxGeometry(p.plinth.depth + 0.1, PLINTH_CAP, p.plinth.width + 0.1), materials.get("brass"), 0, p.plinth.height - PLINTH_CAP / 2, 0);
    const foot = mesh(new BoxGeometry(p.plinth.depth + 0.1, 0.1, p.plinth.width + 0.1), materials.get("brass"), 0, 0.05, 0);
    for (const part of [body, cap, foot]) {
      part.castShadow = true;
      part.receiveShadow = true;
      g.add(part);
    }
    const mount = new Group();
    mount.name = `mount:${p.id}`;
    mount.position.y = p.plinth.height;
    g.add(mount);
    mounts.set(p.id, mount);
    group.add(g);
  }
  return { group, mounts };
}

/** A stair in its own frame: x runs from foot to head, y is up, z is to the left. */
function buildStairs(plan: StairPlan, materials: Materials, walkable: Object3D[]): Group {
  const { stair, run } = plan;
  const g = new Group();
  g.name = stair.id;
  g.position.set(stair.from.x, 0, stair.from.z);
  g.rotation.y = -Math.atan2(plan.dir.z, plan.dir.x);

  const steps: BufferGeometry[] = [];
  const tread = run / STEP_COUNT;
  for (let i = 0; i < STEP_COUNT; i++) {
    const top = ((i + 1) * stair.rise) / STEP_COUNT;
    const step = new BoxGeometry(tread, top, stair.width);
    step.translate((i + 0.5) * tread, top / 2, 0);
    steps.push(step);
  }
  const treads = new Mesh(mergeGeometries(steps) as BufferGeometry, materials.get("steel"));
  treads.castShadow = true;
  treads.receiveShadow = true;
  g.add(treads);
  walkable.push(treads);

  // Handrails along both sides, on posts, and the rail that closes the stairwell at the foot.
  const brass: BufferGeometry[] = [];
  const slope = Math.atan2(stair.rise, run);
  const length = Math.hypot(run, stair.rise);
  const off = stairSideOffset(stair);
  for (const side of [-1, 1]) {
    for (const h of [RAILING_HEIGHT, RAILING_HEIGHT / 2]) {
      const rail = new CylinderGeometry(0.03, 0.03, length, 8);
      rail.rotateZ(slope - Math.PI / 2);
      rail.translate(run / 2, stair.rise / 2 + h, side * off);
      brass.push(rail);
    }
    for (let k = 0; k <= 6; k++) {
      const x = (run * k) / 6;
      const y = (stair.rise * k) / 6;
      const post = new CylinderGeometry(0.025, 0.025, RAILING_HEIGHT, 8);
      post.translate(x, y + RAILING_HEIGHT / 2, side * off);
      brass.push(post);
    }
  }
  const footRail = new CylinderGeometry(0.03, 0.03, 2 * off, 8);
  footRail.rotateX(Math.PI / 2);
  footRail.translate(-0.05, MEZZANINE.height + RAILING_HEIGHT, 0);
  brass.push(footRail);
  for (const side of [-1, 1]) {
    const post = new CylinderGeometry(0.025, 0.025, RAILING_HEIGHT, 8);
    post.translate(-0.05, MEZZANINE.height + RAILING_HEIGHT / 2, side * off);
    brass.push(post);
  }
  g.add(mesh(mergeGeometries(brass) as BufferGeometry, materials.get("brass")));
  return g;
}

/** The balcony railing: two rails and posts round the inner edge of the mezzanine. */
function buildRailing(materials: Materials): Group {
  const g = new Group();
  g.name = "mezzanine-railing";
  const r = MEZZANINE.railingRadius + 0.05;
  const brass = materials.get("brass");
  for (const h of [RAILING_HEIGHT, RAILING_HEIGHT / 2]) {
    const rail = new Mesh(new TorusGeometry(r, 0.03, 8, 144), brass);
    rail.rotation.x = Math.PI / 2;
    rail.position.y = MEZZANINE.height + h;
    g.add(rail);
  }
  const count = 72;
  const posts = new InstancedMesh(new CylinderGeometry(0.025, 0.025, RAILING_HEIGHT, 8), brass, count);
  const m = new Matrix4();
  for (let k = 0; k < count; k++) {
    const a = (2 * Math.PI * k) / count;
    m.makeTranslation(r * Math.cos(a), MEZZANINE.height + RAILING_HEIGHT / 2, r * Math.sin(a));
    posts.setMatrixAt(k, m);
  }
  g.add(posts);
  return g;
}

interface Sign {
  readonly texture: TextTexture;
  readonly planes: Mesh[];
  readonly hall: Hall;
}

function buildSigns(materials: Materials, strings: Strings): { group: Group; retitle(): void } {
  const group = new Group();
  group.name = "signs";
  const signs: Sign[] = [];
  for (const hall of [LOBBY, ...HALLS]) {
    const frame = hallFrame(hall);
    frame.name = `sign:${hall.id}`;
    const text = createTextTexture(strings.ui(`hall.${hall.id}`), {
      width: 1024,
      fontSize: 84,
      bold: true,
      align: "center",
      color: `#${hall.theme.accent.toString(16).padStart(6, "0")}`,
      background: "#1d1a16",
    });
    const planes: Mesh[] = [];
    // One face toward the rotunda and one toward the hall, so the sign reads from either side.
    for (const facing of [-1, 1]) {
      const plane = new Mesh(new PlaneGeometry(1, 1), new MeshBasicMaterial({ map: text.texture }));
      plane.rotation.y = (facing * Math.PI) / 2;
      plane.position.x = SIGN_U + facing * 0.03;
      planes.push(plane);
      frame.add(plane);
    }
    const rods = materials.get("brass");
    for (const dv of [-SIGN_WIDTH / 2 + 0.3, SIGN_WIDTH / 2 - 0.3]) {
      const rod = new Mesh(new CylinderGeometry(0.02, 0.02, HALL_HEIGHT - SIGN_BOTTOM, 6), rods);
      rod.position.set(SIGN_U, (HALL_HEIGHT + SIGN_BOTTOM) / 2, dv);
      frame.add(rod);
    }
    signs.push({ texture: text, planes, hall });
    group.add(frame);
  }
  const layout = (): void => {
    for (const s of signs) {
      const height = SIGN_WIDTH / s.texture.aspect;
      for (const plane of s.planes) {
        plane.scale.set(SIGN_WIDTH, height, 1);
        plane.position.y = SIGN_BOTTOM + height / 2;
      }
    }
  };
  layout();
  return {
    group,
    retitle: () => {
      for (const s of signs) s.texture.setText(strings.ui(`hall.${s.hall.id}`));
      layout();
    },
  };
}

function lampPositions(): Vector3[] {
  const out: Vector3[] = [];
  const wall = (h: Hall, u: number, side: number): void => {
    const p = hallToWorld(h, u, side * (h.halfWidth - 0.2));
    out.push(new Vector3(p.x, LAMP_HEIGHT, p.z));
  };
  for (const h of HALLS) for (const u of LAMP_ROW_U) for (const side of [-1, 1]) wall(h, u, side);
  for (const u of LAMP_ROW_U.slice(0, 2)) for (const side of [-1, 1]) wall(LOBBY, u, side);
  DOOR_ANGLES.forEach((door, i) => {
    const next = i === DOOR_ANGLES.length - 1 ? (DOOR_ANGLES[0] as number) + 2 * Math.PI : (DOOR_ANGLES[i + 1] as number);
    const mid = (door + next) / 2;
    const r = ROTUNDA.radius - 0.35;
    out.push(new Vector3(r * Math.cos(mid), 3, r * Math.sin(mid)));
    out.push(new Vector3(r * Math.cos(mid), MEZZANINE.height + 1.5, r * Math.sin(mid)));
  });
  return out;
}

function buildLamps(materials: Materials, positions: readonly Vector3[]): { group: Group; bulbs: MeshStandardMaterial } {
  const group = new Group();
  group.name = "lamps";
  const bulbs = new MeshStandardMaterial({ color: 0x3a2a14, emissive: 0xffc87a, emissiveIntensity: 0.2, roughness: 0.4 });
  const bulbMesh = new InstancedMesh(new SphereGeometry(0.11, 12, 8), bulbs, positions.length);
  const holderMesh = new InstancedMesh(new CylinderGeometry(0.05, 0.12, 0.25, 10), materials.get("brass"), positions.length);
  const m = new Matrix4();
  positions.forEach((p, i) => {
    m.makeTranslation(p.x, p.y, p.z);
    bulbMesh.setMatrixAt(i, m);
    m.makeTranslation(p.x, p.y - 0.2, p.z);
    holderMesh.setMatrixAt(i, m);
  });
  group.add(bulbMesh, holderMesh);
  return { group, bulbs };
}

/** Tall double doors in the lobby's end wall: the museum's entrance. */
function buildEntrance(materials: Materials): Group {
  const frame = hallFrame(LOBBY);
  frame.name = "entrance";
  const u = LOBBY.uMax - 0.08;
  const doorHeight = 4.6;
  for (const side of [-1, 1]) {
    frame.add(mesh(new BoxGeometry(0.1, doorHeight, 1.5), materials.get("wood"), u, doorHeight / 2, side * 0.78));
    frame.add(mesh(new CylinderGeometry(0.035, 0.035, 0.9, 8), materials.get("brass"), u - 0.1, 1.2, side * 0.18));
  }
  frame.add(mesh(new BoxGeometry(0.16, 0.25, 3.5), materials.get("brass"), u, doorHeight + 0.12, 0));
  for (const side of [-1, 1]) frame.add(mesh(new BoxGeometry(0.16, doorHeight + 0.25, 0.2), materials.get("brass"), u, (doorHeight + 0.25) / 2, side * 1.7));
  return frame;
}

export function buildFixtures(materials: Materials, strings: Strings): Fixtures {
  const group = new Group();
  group.name = "fixtures";
  const walkable: Object3D[] = [];
  const plinths = buildPlinths(materials);
  group.add(plinths.group);
  for (const plan of STAIR_PLANS) group.add(buildStairs(plan, materials, walkable));
  group.add(buildRailing(materials));
  const signs = buildSigns(materials, strings);
  group.add(signs.group);
  const lamps = lampPositions();
  const lampMeshes = buildLamps(materials, lamps);
  group.add(lampMeshes.group);
  group.add(buildEntrance(materials));
  return { group, mounts: plinths.mounts, walkable, lamps, bulbs: lampMeshes.bulbs, retitle: signs.retitle };
}
