// @vitest-environment happy-dom
import { describe, expect, it } from "vitest";
import { Loading } from "./loading";
import { LoadingScreen } from "./loading-screen";
import { Strings } from "./strings";

const strings = (): Strings => new Strings(import.meta.glob("../strings/*.ts", { eager: true }));

describe("loading progress", () => {
  it("counts work registered up front, and names the earliest unfinished item", () => {
    const loading = new Loading();
    const done = ["a", "b", "c"].map((n) => loading.begin(n));
    expect(loading.progress).toBe(0);
    expect(loading.current).toBe("a");
    done[0]?.();
    expect(loading.progress).toBeCloseTo(1 / 3);
    expect(loading.current).toBe("b");
    done[1]?.();
    done[2]?.();
    expect(loading.progress).toBe(1);
    expect(loading.current).toBe("c");
  });
});

describe("loading screen (R18)", () => {
  it("covers the window from the start, shows a progress bar, and is removed on dismiss", () => {
    const loading = new Loading();
    const done = loading.begin("a");
    loading.begin("b");
    const screen = new LoadingScreen(document.body, loading, strings());
    const bar = screen.element.querySelector("[role=progressbar]");
    expect(document.body.contains(screen.element)).toBe(true);
    expect(screen.element.style.position).toBe("fixed");
    expect(bar?.getAttribute("aria-valuenow")).toBe("0");
    done();
    expect(bar?.getAttribute("aria-valuenow")).toBe("50");
    expect(screen.element.textContent).toContain("50%");
    screen.dismiss();
    expect(screen.visible).toBe(false);
    expect(document.body.contains(screen.element)).toBe(false);
    screen.dismiss();
  });

  it("never shows progress going backwards when more work is registered", () => {
    const loading = new Loading();
    loading.begin("a")();
    const screen = new LoadingScreen(document.body, loading, strings());
    expect(screen.progress).toBe(1);
    loading.begin("late");
    expect(loading.progress).toBe(0.5);
    expect(screen.progress).toBe(1);
    screen.dismiss();
  });

  it("follows the language", () => {
    const s = strings();
    const screen = new LoadingScreen(document.body, new Loading(), s);
    expect(screen.element.textContent).toContain("Loading");
    s.setLang("es");
    expect(screen.element.textContent).toContain("Cargando");
    screen.dismiss();
  });
});
