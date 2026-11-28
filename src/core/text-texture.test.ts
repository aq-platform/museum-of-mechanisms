import { describe, expect, it } from "vitest";
import { FONT_STACK, wrapLines } from "./text-texture";

const measure = (s: string): number => s.length * 10;

describe("wrapLines", () => {
  it("wraps at word boundaries within the width", () => {
    expect(wrapLines("the quick brown fox", 100, measure)).toEqual(["the quick", "brown fox"]);
  });
  it("keeps a too-long word on its own line", () => {
    expect(wrapLines("a extraordinarily b", 50, measure)).toEqual(["a", "extraordinarily", "b"]);
  });
  it("keeps explicit line breaks and blank lines", () => {
    expect(wrapLines("one\n\ntwo", 500, measure)).toEqual(["one", "", "two"]);
  });
  it("returns one empty line for empty text", () => {
    expect(wrapLines("", 100, measure)).toEqual([""]);
  });
});

describe("fonts", () => {
  it("uses only system fonts", () => {
    expect(FONT_STACK).toMatch(/system-ui/);
    expect(FONT_STACK).not.toMatch(/url\(|@font-face/);
  });
});
