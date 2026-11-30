// @vitest-environment happy-dom
import { afterEach, describe, expect, it, vi } from "vitest";
import { saveBlob, screenshotName } from "./screenshot";

describe("screenshot", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("names the file from the local time", () => {
    expect(screenshotName(new Date(2026, 10, 8, 7, 5, 9))).toBe("museum-20261108-070509.png");
  });

  it("downloads the blob through a temporary link and releases the URL", () => {
    URL.createObjectURL = vi.fn(() => "blob:test");
    URL.revokeObjectURL = vi.fn();
    const clicked: Array<{ href: string; download: string }> = [];
    vi.spyOn(HTMLAnchorElement.prototype, "click").mockImplementation(function (this: HTMLAnchorElement) {
      clicked.push({ href: this.href, download: this.download });
    });
    saveBlob(document, new Blob(["x"], { type: "image/png" }), "a.png");
    expect(clicked).toEqual([{ href: "blob:test", download: "a.png" }]);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith("blob:test");
    expect(document.querySelector("a[download]")).toBeNull();
  });
});
