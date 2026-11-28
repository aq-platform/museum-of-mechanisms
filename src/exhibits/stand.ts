import { BoxGeometry, CylinderGeometry, Group, Mesh, MeshBasicMaterial, PlaneGeometry } from "three";
import { SPOT_HEIGHT } from "../core/lights";
import type { Runtime } from "../core/runtime";
import { createTextTexture, wrapLines } from "../core/text-texture";
import type { TextTexture } from "../core/text-texture";
import { HALL_HEIGHT } from "../layout";
import type { Plinth } from "../layout";

/** Placard layout, in metres and canvas pixels. Exported so the conformance test can check that text fits. */
export const PLACARD = {
  width: 1.7,
  headingHeight: 0.12,
  bodyHeight: 0.6,
  /** Canvas pixels across the whole width. */
  pixelsWide: 1280,
  headingFont: 48,
  bodyFont: 30,
  bodyLineHeight: 36,
  padding: 15,
  background: "#f4ecd4",
  ink: "#1d1a14",
} as const;

const bodyPixelsHigh = Math.round((PLACARD.pixelsWide * PLACARD.bodyHeight) / PLACARD.width);
const headingPixelsHigh = Math.round((PLACARD.pixelsWide * PLACARD.headingHeight) / PLACARD.width);

/** Number of text lines the body canvas holds. */
export const PLACARD_BODY_LINES = Math.floor((bodyPixelsHigh - 2 * PLACARD.padding) / PLACARD.bodyLineHeight);

/** Text of a placard (R01): ID and name; the explanation; then origin and era. */
export function placardParts(rt: Runtime, id: string): { heading: string; body: string } {
  const { strings } = rt;
  return {
    heading: `${id}  ${strings.itemName(id)}`,
    body: `${strings.get(id, "placard")}\n${strings.ui("placard.origin")}: ${strings.get(id, "origin")}\n${strings.ui("placard.era")}: ${strings.get(id, "era")}`,
  };
}

/** How many lines `body` takes when an average glyph is `glyphEm` ems wide. */
export function placardBodyLines(body: string, glyphEm = 0.55): number {
  const maxWidth = PLACARD.pixelsWide - 2 * PLACARD.padding;
  return wrapLines(body, maxWidth, (s) => s.length * PLACARD.bodyFont * glyphEm).length;
}

export interface Stand {
  /** Plinth, lamp housing and placard, in the plinth frame: origin on the floor under the plinth centre. */
  readonly group: Group;
  /** The placard as plain text, in the current language. */
  placardText(): string;
  /** Redraws the placard, after a language change. */
  refresh(): void;
}

/** The plinth face that looks toward the camera arc: a rotation about y for a plane that faces +z, and the face's offset. */
function faceOf(plinth: Plinth): { rotation: number; offset: number } {
  const delta = plinth.view.yaw - plinth.yaw;
  const lx = -Math.sin(delta);
  const lz = Math.cos(delta);
  const { width, depth } = plinth.plinth;
  if (Math.abs(lz) >= Math.abs(lx)) return { rotation: lz >= 0 ? 0 : Math.PI, offset: depth / 2 };
  return { rotation: lx >= 0 ? Math.PI / 2 : -Math.PI / 2, offset: width / 2 };
}

/**
 * The plinth, the housing of the spotlight above it, and the placard on the face that looks toward the
 * camera arc. The spotlights themselves belong to the runtime's light rig (R16); this is only their housing.
 */
export function buildStand(rt: Runtime, plinth: Plinth): Stand {
  const group = new Group();
  group.name = `stand-${plinth.id}`;
  const { width, depth, height } = plinth.plinth;
  const cap = 0.04;

  const body = new Mesh(new BoxGeometry(width, height - cap, depth), rt.materials.get("wood"));
  body.position.y = (height - cap) / 2;
  const top = new Mesh(new BoxGeometry(width + cap, cap, depth + cap), rt.materials.get("brass"));
  top.position.y = height - cap / 2;
  for (const m of [body, top]) {
    m.castShadow = true;
    m.receiveShadow = true;
  }

  // The housing sits above the light, so it never blocks it.
  const lampY = height + SPOT_HEIGHT + 0.2;
  const lamp = new Mesh(new CylinderGeometry(0.1, 0.14, 0.4, 20), rt.materials.get("steel"));
  lamp.position.y = lampY;
  const rodLength = HALL_HEIGHT - lampY;
  const rod = new Mesh(new CylinderGeometry(0.015, 0.015, rodLength, 8), rt.materials.get("steel"));
  rod.position.y = lampY + rodLength / 2;

  const face = faceOf(plinth);
  const placard = new Group();
  const textures: TextTexture[] = [];
  const plates: [number, number, number][] = [
    [PLACARD.headingHeight, headingPixelsHigh, PLACARD.headingFont],
    [PLACARD.bodyHeight, bodyPixelsHigh, PLACARD.bodyFont],
  ];
  let y = height - cap - 0.06;
  for (const [h, pixels, font] of plates) {
    const text = createTextTexture("", {
      width: PLACARD.pixelsWide,
      height: pixels,
      fontSize: font,
      lineHeight: font === PLACARD.bodyFont ? PLACARD.bodyLineHeight : font * 1.2,
      color: PLACARD.ink,
      background: PLACARD.background,
      bold: font === PLACARD.headingFont,
      padding: PLACARD.padding,
    });
    textures.push(text);
    // Unlit and not tone mapped, so the placard reads the same in day and night lighting (R08).
    const plate = new Mesh(new PlaneGeometry(PLACARD.width, h), new MeshBasicMaterial({ map: text.texture, toneMapped: false }));
    plate.position.y = y - h / 2;
    y -= h;
    placard.add(plate);
  }
  const [heading, bodyText] = textures as [TextTexture, TextTexture];
  placard.rotation.y = face.rotation;
  const out = face.offset + 0.006;
  placard.position.set(Math.sin(face.rotation) * out, 0, Math.cos(face.rotation) * out);
  group.add(body, top, lamp, rod, placard);

  let text = "";
  const refresh = (): void => {
    const parts = placardParts(rt, plinth.id);
    heading.setText(parts.heading);
    bodyText.setText(parts.body);
    text = `${parts.heading}\n${parts.body}`;
  };
  refresh();

  return {
    group,
    placardText: () => text,
    refresh,
  };
}
