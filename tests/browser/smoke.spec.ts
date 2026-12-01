import { expect, test, type Page } from "@playwright/test";
import { EXHIBITS, STAGES } from "../../src/catalog";

/** Fails the test on any console error or warning, or uncaught page error (R20). */
function watchConsole(page: Page): string[] {
  const problems: string[] = [];
  page.on("console", (m) => {
    if (m.type() === "error" || m.type() === "warning") problems.push(`console.${m.type()}: ${m.text()}`);
  });
  page.on("pageerror", (e) => problems.push(`pageerror: ${e.message}`));
  return problems;
}

async function load(page: Page, query: string, problems: string[]): Promise<void> {
  await page.goto(`/${query}`);
  // CI uses software WebGL: shader compilation can exceed the interactive load budget.
  // This checks successful boot, rather than benchmarking a GPU-less runner.
  await page.waitForFunction(() => window.__museum?.ready === true, undefined, { timeout: 120_000 });
  // Ready is published after the first complete frame; observe the next frame for late errors.
  await renderedFrame(page);
  expect(problems).toEqual([]);
}

async function renderedFrame(page: Page): Promise<void> {
  await page.evaluate(() => new Promise<void>((resolve) => {
    requestAnimationFrame(() => requestAnimationFrame(() => resolve()));
  }));
}

test.describe("load", () => {
  for (const [name, query] of [
    ["app", ""],
    ["exhibit", "?exhibit=E07"],
    ["stage", "?stage=M12"],
    ["tour", "?tour=1"],
  ] as const) {
    test(`${name} loads clean and ready`, async ({ page }) => {
      const problems = watchConsole(page);
      await load(page, query, problems);
    });
  }

  test("hook shape", async ({ page }) => {
    const problems = watchConsole(page);
    await load(page, "", problems);
    const shape = await page.evaluate(() => {
      const m = (window as unknown as { __museum: { exhibits: unknown[]; marble: { stages: unknown[] } } }).__museum;
      return { exhibits: m.exhibits.length, stages: m.marble.stages.length };
    });
    expect(shape).toEqual({ exhibits: 40, stages: 30 });
  });
});

/** R20 beyond load: free roam input and the guided tour, with the console watched throughout. */
test.describe("R20 console", () => {
  test("free roam stays clean", async ({ page }) => {
    const problems = watchConsole(page);
    await load(page, "", problems);
    const canvas = page.locator("canvas").first();
    const box = (await canvas.boundingBox())!;
    const centre = { x: box.x + box.width / 2, y: box.y + box.height / 2 };
    for (const key of ["w", "a", "s", "d"]) {
      await page.keyboard.down(key);
      await page.waitForTimeout(500);
      await page.keyboard.up(key);
    }
    // Drag to look, then click the floor below the horizon to walk there.
    await page.mouse.move(centre.x, centre.y);
    await page.mouse.down();
    await page.mouse.move(centre.x + 120, centre.y + 20, { steps: 8 });
    await page.mouse.up();
    await page.mouse.click(centre.x, box.y + box.height * 0.85);
    await page.waitForTimeout(2000);
    await page.locator('[data-action="toggle-daynight"]').click();
    for (const key of ["f", "?", "Escape"]) await page.keyboard.press(key);
    await renderedFrame(page);
    expect(problems).toEqual([]);
  });

  test("guided tour stays clean while it plays", async ({ page }) => {
    // The whole tour needs hours of software-GL frames, so this watches five minutes of it at 4×; the complete tour
    // is checked headless, over the production museum, by tests/tour-full.test.ts.
    const problems = watchConsole(page);
    await load(page, "?tour=1&seed=42", problems);
    await page.evaluate(() => window.__museum!.setTimeScale(4));
    await page.waitForTimeout(5 * 60 * 1000);
    const tour = await page.evaluate(() => ({ status: window.__museum!.tour.status, stops: window.__museum!.tour.log.length }));
    expect(tour.status).toBe("running");
    expect(tour.stops).toBeGreaterThan(0);
    expect(problems).toEqual([]);
  });
});

/**
 * Day and night screenshots of every exhibit and stage, attached to the report as evidence for R08 and R17.
 * The day/night toggle is the element `[data-action="toggle-daynight"]`; its state is read from `data-night`.
 */
test.describe("screenshots", () => {
  const targets = [
    ...EXHIBITS.map((e) => ({ id: e.id, query: `?exhibit=${e.id}` })),
    ...STAGES.map((s) => ({ id: s.id, query: `?stage=${s.id}` })),
  ];
  for (const t of targets) {
    test(`${t.id} day and night`, async ({ page }, info) => {
      const problems = watchConsole(page);
      await load(page, t.query, problems);
      const toggle = page.locator('[data-action="toggle-daynight"]');
      await expect(toggle).toHaveAttribute("data-night", /^(true|false)$/);
      if ((await toggle.getAttribute("data-night")) === "true") await toggle.click();
      await expect(toggle).toHaveAttribute("data-night", "false");
      await renderedFrame(page);
      await info.attach(`${t.id}-day`, { body: await page.screenshot(), contentType: "image/png" });
      await toggle.click();
      await expect(toggle).toHaveAttribute("data-night", "true");
      await renderedFrame(page);
      await info.attach(`${t.id}-night`, { body: await page.screenshot(), contentType: "image/png" });
      expect(problems).toEqual([]);
    });
  }
});
