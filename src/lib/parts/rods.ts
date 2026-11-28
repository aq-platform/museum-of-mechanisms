import { CylinderGeometry, Group, Mesh, Vector3 } from "three";
import type { Material } from "three";

const UP = new Vector3(0, 1, 0);
const RADIAL = 24;

/** A unit-height cylinder along y with the given radius. Scale y to the length. */
function unitCylinder(radius: number): CylinderGeometry {
  return new CylinderGeometry(radius, radius, 1, RADIAL, 1);
}

function mesh(geometry: CylinderGeometry, material: Material): Mesh<CylinderGeometry> {
  const m = new Mesh(geometry, material);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}

/** Places a rod made by `createRod` so its ends are at a and b. Cheap enough to call every frame for a moving linkage. */
export function placeRod(rod: Mesh, a: Vector3, b: Vector3): void {
  const dir = new Vector3().subVectors(b, a);
  const length = dir.length();
  rod.position.addVectors(a, b).multiplyScalar(0.5);
  rod.scale.set(1, length, 1);
  if (length > 0) rod.quaternion.setFromUnitVectors(UP, dir.divideScalar(length));
  else rod.quaternion.identity();
}

/** A round rod from a to b. */
export function createRod(a: Vector3, b: Vector3, radius: number, material: Material): Mesh<CylinderGeometry> {
  if (!(radius > 0)) throw new RangeError("radius must be positive");
  const rod = mesh(unitCylinder(radius), material);
  placeRod(rod, a, b);
  return rod;
}

/** A shaft centred on the origin with its axis along z, the axis gears turn about. */
export function createShaft(length: number, radius: number, material: Material): Mesh<CylinderGeometry> {
  if (!(length > 0) || !(radius > 0)) throw new RangeError("length and radius must be positive");
  const shaft = mesh(unitCylinder(radius), material);
  shaft.scale.y = length;
  shaft.rotation.x = Math.PI / 2;
  return shaft;
}

/** A pin along z with a head at its −z end, centred on the origin. The head is 1.8× the pin radius and a quarter of its length. */
export function createPin(length: number, radius: number, material: Material): Group {
  if (!(length > 0) || !(radius > 0)) throw new RangeError("length and radius must be positive");
  const group = new Group();
  group.add(createShaft(length, radius, material));
  const head = createShaft(length / 4, radius * 1.8, material);
  head.position.z = -length / 2 - length / 8;
  group.add(head);
  return group;
}
