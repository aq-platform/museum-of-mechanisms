import { BoxGeometry, CylinderGeometry, Matrix4 } from "three";
import type { BufferGeometry } from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

export interface BevelSpec {
  teeth: number;
  /** Module in metres: pitch diameter at the large end over the number of teeth. */
  module: number;
  /** Half the angle of the pitch cone, in radians. */
  pitchAngle: number;
  /** Face width along the cone's slant, in metres. */
  face: number;
}

/** Slant distance from the apex to the large end of the pitch cone, in metres. */
export function coneDistance(spec: BevelSpec): number {
  return (spec.teeth * spec.module) / 2 / Math.sin(spec.pitchAngle);
}

/**
 * A bevel gear with its apex at the origin and its axis along +z, widening towards +z. The blank is a cone frustum; the
 * teeth are blocks laid along the cone's slant. Tooth 0 points along +x.
 */
export function bevelGeometry(spec: BevelSpec): BufferGeometry {
  const slant = coneDistance(spec);
  const sin = Math.sin(spec.pitchAngle);
  const cos = Math.cos(spec.pitchAngle);
  const parts: BufferGeometry[] = [];

  const blank = new CylinderGeometry(slant * sin, (slant - spec.face) * sin, spec.face * cos, 48);
  blank.rotateX(Math.PI / 2);
  blank.translate(0, 0, (slant - spec.face / 2) * cos);
  parts.push(blank);

  const middle = slant - spec.face / 2;
  const pitch = (2 * Math.PI) / spec.teeth;
  const width = ((2 * Math.PI * middle * sin) / spec.teeth) * 0.45;
  for (let i = 0; i < spec.teeth; i++) {
    const tooth = new BoxGeometry(spec.module * 2, width, spec.face);
    tooth.applyMatrix4(
      new Matrix4()
        .makeRotationZ(i * pitch)
        .multiply(new Matrix4().makeTranslation(middle * sin, 0, middle * cos))
        .multiply(new Matrix4().makeRotationY(spec.pitchAngle)),
    );
    parts.push(tooth);
  }
  const merged = mergeGeometries(parts, false);
  for (const part of parts) part.dispose();
  return merged;
}
