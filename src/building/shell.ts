/**
 * The building's shell: floors, walls, roofs, the dome and the mezzanine slab. Everything is procedural;
 * floor and wall textures are drawn at run time (patterns.ts).
 */
import {
  BoxGeometry,
  CircleGeometry,
  CylinderGeometry,
  DoubleSide,
  ExtrudeGeometry,
  Group,
  Mesh,
  MeshStandardMaterial,
  Path,
  PlaneGeometry,
  Shape,
  ShapeGeometry,
  SphereGeometry,
  TorusGeometry,
} from "three";
import type { BufferGeometry, Material, Object3D, Texture } from "three";
import type { Materials } from "../core/materials";
import { DOOR, HALLS, HALL_HEIGHT, LOBBY, MEZZANINE, ROTUNDA } from "../layout";
import type { Hall } from "../layout";
import { FLOOR_TILE, WALL_STYLE, WALL_TILE, floorTexture, tiled, wallTexture } from "./patterns";
import type { FloorPattern } from "./patterns";
import { DOOR_ANGLES, DOOR_HALF_ANGLE, ROTUNDA_WALL_RADIUS, STAIR_PLANS, WALL_THICKNESS } from "./world";

/** Theme of the rotunda: warm plaster with brass. */
const ROTUNDA_THEME = { wall: 0xd9cfba, accent: 0xc9a24b } as const;
const CEILING_COLOR = 0xe9e1cf;
export const SLAB_THICKNESS = 0.3;
const DOME_HEIGHT = 7;
/** Hall skylights sit over each exhibit column. */
const SKYLIGHT_U = [25, 34, 43, 52];
const SKYLIGHT_HALF_LENGTH = 2.5;
const SKYLIGHT_HALF_WIDTH = 5.5;
const ROOF_THICKNESS = 0.2;

export interface Shell {
  readonly group: Group;
  /** Meshes a click can walk to: floors, the mezzanine and the stairs' steps. */
  readonly walkable: Object3D[];
  /** Glass materials of the dome and skylights, which the day and night lighting adjusts. */
  readonly skylights: MeshStandardMaterial[];
}

function receive<T extends Mesh>(mesh: T): T {
  mesh.receiveShadow = true;
  return mesh;
}

function surfaceMaterial(map: Texture): MeshStandardMaterial {
  return new MeshStandardMaterial({ map, roughness: 0.75, metalness: 0.05, side: DoubleSide });
}

function plain(color: number): MeshStandardMaterial {
  return new MeshStandardMaterial({ color, roughness: 0.85, metalness: 0, side: DoubleSide });
}

/** Local frame of a hall: x runs along its axis (u), z to its left (v), so rotation.y = -angle. */
export function hallFrame(h: Hall): Group {
  const g = new Group();
  g.name = `hall:${h.id}`;
  g.rotation.y = -h.angle;
  return g;
}

function box(w: number, h: number, d: number, x: number, y: number, z: number, material: Material): Mesh {
  const m = new Mesh(new BoxGeometry(w, h, d), material);
  m.position.set(x, y, z);
  return m;
}

function buildHall(h: Hall, floor: Texture, walls: Texture, materials: Materials, shell: Shell): Group {
  const g = hallFrame(h);
  const pattern = h.floorPattern as FloorPattern;
  const length = h.uMax - h.uMin;
  const width = h.halfWidth * 2;
  const centre = (h.uMin + h.uMax) / 2;

  const floorMesh = receive(new Mesh(new PlaneGeometry(length, width), new MeshStandardMaterial({ map: tiled(floor, length, width, FLOOR_TILE[pattern]), roughness: 0.6, metalness: 0.05 })));
  floorMesh.rotation.x = -Math.PI / 2;
  floorMesh.position.set(centre, 0, 0);
  g.add(floorMesh);
  shell.walkable.push(floorMesh);

  // Walls: the inner faces sit on the hall rectangle, so the wall boxes are centred half a thickness outside it.
  const edge = h.halfWidth + WALL_THICKNESS / 2;
  const startU = Math.sqrt(ROTUNDA_WALL_RADIUS ** 2 - edge ** 2) - 0.1;
  const sideLength = h.uMax + WALL_THICKNESS - startU;
  const sideMaterial = surfaceMaterial(tiled(walls, sideLength, HALL_HEIGHT, WALL_TILE));
  for (const side of [-1, 1]) g.add(box(sideLength, HALL_HEIGHT, WALL_THICKNESS, startU + sideLength / 2, HALL_HEIGHT / 2, side * edge, sideMaterial));
  const endMaterial = surfaceMaterial(tiled(walls, width + 2 * WALL_THICKNESS, HALL_HEIGHT, WALL_TILE));
  g.add(box(WALL_THICKNESS, HALL_HEIGHT, width + 2 * WALL_THICKNESS, h.uMax + WALL_THICKNESS / 2, HALL_HEIGHT / 2, 0, endMaterial));

  // Skirting and a picture rail in the accent colour.
  const trim = plain(h.theme.accent);
  for (const side of [-1, 1]) {
    g.add(box(sideLength, 0.15, 0.06, startU + sideLength / 2, 0.075, side * (h.halfWidth - 0.03), trim));
    g.add(box(sideLength, 0.1, 0.06, startU + sideLength / 2, HALL_HEIGHT - 0.9, side * (h.halfWidth - 0.03), trim));
  }

  // Roof: solid ceiling with a glass skylight over each exhibit column.
  const ceiling = plain(CEILING_COLOR);
  const glass = materials.get("glass").clone();
  glass.side = DoubleSide;
  shell.skylights.push(glass);
  const roofY = HALL_HEIGHT + ROOF_THICKNESS / 2;
  const edges = SKYLIGHT_U.filter((u) => u + SKYLIGHT_HALF_LENGTH < h.uMax);
  let cursor = h.uMin;
  // The first panel follows the curve of the rotunda wall.
  const first = new Shape();
  const along = (v: number): number => Math.sqrt(ROTUNDA_WALL_RADIUS ** 2 - v ** 2);
  first.moveTo(along(-edge), -edge);
  for (let k = 1; k <= 20; k++) {
    const v = -edge + (2 * edge * k) / 20;
    first.lineTo(along(v), v);
  }
  const firstEnd = (edges[0] ?? h.uMax) - SKYLIGHT_HALF_LENGTH;
  first.lineTo(firstEnd, edge);
  first.lineTo(firstEnd, -edge);
  const firstMesh = new Mesh(new ShapeGeometry(first), ceiling);
  firstMesh.rotation.x = Math.PI / 2;
  // ShapeGeometry lies in x-y; rotating by +90° about x maps (x, y) to (x, 0, y): u and v.
  firstMesh.position.y = HALL_HEIGHT;
  g.add(firstMesh);
  cursor = firstEnd;
  edges.forEach((u, i) => {
    const winEnd = u + SKYLIGHT_HALF_LENGTH;
    const winLength = 2 * SKYLIGHT_HALF_LENGTH;
    for (const side of [-1, 1]) {
      const stripWidth = edge - SKYLIGHT_HALF_WIDTH;
      g.add(box(winLength, ROOF_THICKNESS, stripWidth, u, roofY, side * (SKYLIGHT_HALF_WIDTH + stripWidth / 2), ceiling));
    }
    g.add(box(winLength, 0.04, 2 * SKYLIGHT_HALF_WIDTH, u, HALL_HEIGHT + 0.1, 0, glass));
    const frame = materials.get("steel");
    for (const dv of [-SKYLIGHT_HALF_WIDTH, 0, SKYLIGHT_HALF_WIDTH]) g.add(box(winLength, 0.08, 0.1, u, HALL_HEIGHT + 0.12, dv, frame));
    for (const du of [-SKYLIGHT_HALF_LENGTH, 0, SKYLIGHT_HALF_LENGTH]) g.add(box(0.1, 0.08, 2 * SKYLIGHT_HALF_WIDTH, u + du, HALL_HEIGHT + 0.12, 0, frame));
    const nextStart = (edges[i + 1] ?? Infinity) - SKYLIGHT_HALF_LENGTH;
    const next = Math.min(nextStart, h.uMax + WALL_THICKNESS);
    g.add(box(next - winEnd, ROOF_THICKNESS, 2 * edge, (winEnd + next) / 2, roofY, 0, ceiling));
    cursor = next;
  });
  if (edges.length === 0) g.add(box(h.uMax - cursor, ROOF_THICKNESS, 2 * edge, (cursor + h.uMax) / 2, roofY, 0, ceiling));
  return g;
}

/** A vertical wall sector of the rotunda, from angle `a0` to `a1`, as a cylinder piece. */
function wallSector(a0: number, a1: number, y0: number, y1: number, material: Material): Mesh {
  const g = new CylinderGeometry(ROTUNDA_WALL_RADIUS, ROTUNDA_WALL_RADIUS, y1 - y0, Math.max(2, Math.ceil((a1 - a0) / 0.08)), 1, true, Math.PI / 2 - a1, a1 - a0);
  const m = new Mesh(g, material);
  m.position.y = (y0 + y1) / 2;
  return m;
}

function buildRotunda(materials: Materials, shell: Shell): Group {
  const g = new Group();
  g.name = "rotunda";

  const floorBase = floorTexture("compass-star", ROTUNDA_THEME.accent);
  const floor = receive(new Mesh(new CircleGeometry(ROTUNDA.radius, 96), new MeshStandardMaterial({ map: tiled(floorBase, 36, 36, 36), roughness: 0.5, metalness: 0.1, polygonOffset: true, polygonOffsetFactor: -1 })));
  floor.rotation.x = -Math.PI / 2;
  floor.position.y = 0.01;
  g.add(floor);
  shell.walkable.push(floor);

  // Walls with six doorways, and a lintel over each.
  const wallBase = wallTexture("plaster", ROTUNDA_THEME);
  const arc = (from: number, to: number): number => (to - from) * ROTUNDA_WALL_RADIUS;
  DOOR_ANGLES.forEach((door, i) => {
    const next = i === DOOR_ANGLES.length - 1 ? (DOOR_ANGLES[0] as number) + 2 * Math.PI : (DOOR_ANGLES[i + 1] as number);
    const from = door + DOOR_HALF_ANGLE;
    const to = next - DOOR_HALF_ANGLE;
    g.add(wallSector(from, to, 0, ROTUNDA.wallHeight, surfaceMaterial(tiled(wallBase, arc(from, to), ROTUNDA.wallHeight, WALL_TILE))));
    const lintelFrom = door - DOOR_HALF_ANGLE;
    const lintelTo = door + DOOR_HALF_ANGLE;
    g.add(wallSector(lintelFrom, lintelTo, DOOR.height, ROTUNDA.wallHeight, surfaceMaterial(tiled(wallBase, arc(lintelFrom, lintelTo), ROTUNDA.wallHeight - DOOR.height, WALL_TILE))));
    const trim = new Mesh(new BoxGeometry(0.2, DOOR.height, 0.2), materials.get("brass"));
    for (const side of [-1, 1]) {
      const a = door + side * DOOR_HALF_ANGLE;
      trim.position.set(ROTUNDA.radius * Math.cos(a), DOOR.height / 2, ROTUNDA.radius * Math.sin(a));
      const post = trim.clone();
      post.rotation.y = -a;
      g.add(post);
    }
  });

  g.add(buildMezzanine(materials, shell));
  g.add(buildDome(materials, shell));
  return g;
}

/** The balcony: an annular slab with a stairwell cut for each staircase. */
function buildMezzanine(materials: Materials, shell: Shell): Mesh {
  // Shape coordinates are (x, -z): the slab is laid flat by rotating -90° about x.
  const shape = new Shape();
  shape.absarc(0, 0, MEZZANINE.outerRadius, 0, Math.PI * 2, false);
  const inner = new Path();
  inner.absarc(0, 0, MEZZANINE.railingRadius, 0, Math.PI * 2, true);
  shape.holes.push(inner);
  for (const plan of STAIR_PLANS) {
    const { stair, dir, normal } = plan;
    const hole = new Path();
    const half = stair.width / 2;
    const corner = (along: number, across: number): [number, number] => [
      stair.from.x + dir.x * along + normal.x * across,
      -(stair.from.z + dir.z * along + normal.z * across),
    ];
    const [a, b, c, d] = [corner(0, -half), corner(plan.run, -half), corner(plan.run, half), corner(0, half)];
    hole.moveTo(...a);
    hole.lineTo(...b);
    hole.lineTo(...c);
    hole.lineTo(...d);
    hole.closePath();
    shape.holes.push(hole);
  }
  const geometry: BufferGeometry = new ExtrudeGeometry(shape, { depth: SLAB_THICKNESS, bevelEnabled: false, curveSegments: 96 });
  const slab = receive(new Mesh(geometry, materials.get("wood")));
  slab.rotation.x = -Math.PI / 2;
  slab.position.y = MEZZANINE.height - SLAB_THICKNESS;
  slab.name = "mezzanine";
  shell.walkable.push(slab);
  return slab;
}

/** A glass dome over the rotunda, ribbed in steel. */
function buildDome(materials: Materials, shell: Shell): Group {
  const g = new Group();
  g.name = "dome";
  const base = ROTUNDA.radius;
  const sphereRadius = (base * base + DOME_HEIGHT * DOME_HEIGHT) / (2 * DOME_HEIGHT);
  const capAngle = Math.asin(base / sphereRadius);
  const centreY = ROTUNDA.wallHeight + DOME_HEIGHT - sphereRadius;

  const glass = materials.get("glass").clone();
  glass.side = DoubleSide;
  shell.skylights.push(glass);
  const panes = new Mesh(new SphereGeometry(sphereRadius, 64, 12, 0, Math.PI * 2, 0, capAngle), glass);
  panes.position.y = centreY;
  g.add(panes);

  const steel = materials.get("steel");
  for (let k = 0; k < 12; k++) {
    const rib = new Mesh(new TorusGeometry(sphereRadius, 0.09, 6, 24, capAngle), steel);
    rib.rotation.z = Math.PI / 2 - capAngle;
    const holder = new Group();
    holder.rotation.y = (k * Math.PI) / 6;
    holder.position.y = centreY;
    holder.add(rib);
    g.add(holder);
  }
  for (const f of [1, 0.78, 0.5, 0.2]) {
    const polar = capAngle * f;
    const ring = new Mesh(new TorusGeometry(sphereRadius * Math.sin(polar), 0.07, 6, 72), steel);
    ring.rotation.x = Math.PI / 2;
    ring.position.y = centreY + sphereRadius * Math.cos(polar);
    g.add(ring);
  }
  return g;
}

/** Floors, walls, roofs, the rotunda with its dome and mezzanine, and the lobby and five halls. */
export function buildShell(materials: Materials): Shell {
  const shell: Shell = { group: new Group(), walkable: [], skylights: [] };
  shell.group.name = "shell";
  shell.group.add(buildRotunda(materials, shell));
  for (const h of [LOBBY, ...HALLS]) {
    const pattern = h.floorPattern as FloorPattern;
    const floor = floorTexture(pattern, h.theme.accent);
    const style = WALL_STYLE[h.id] ?? "plaster";
    shell.group.add(buildHall(h, floor, wallTexture(style, h.theme), materials, shell));
  }
  return shell;
}
