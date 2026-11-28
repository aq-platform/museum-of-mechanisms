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
  await page.waitForFunction(() => (window as unknown as { __museum?: { ready: boolean } }).__museum?.ready === true, undefined, {
    timeout: 5000,
  });
  // Let the first frames render so that late errors surface.
  await page.waitForTimeout(500);
  expect(problems).toEqual([]);
}

test.describe("load", () => {
  for (const [name, query] of [
    ["app", ""],
    ["exhibit", "?exhibit=E07"],
    ["stage", "?stage=M12"],
    ["tour", "?tour=1"],
  ] as const) {
    test(`${name} loads clean and ready within 5 s`, async ({ page }) => {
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
      const hasToggle = (await toggle.count()) > 0;
      const night = async (): Promise<boolean> => (await toggle.getAttribute("data-night")) === "true";
      if (hasToggle && (await night())) await toggle.click();
      await info.attach(`${t.id}-day`, { body: await page.screenshot(), contentType: "image/png" });
      if (hasToggle) {
        await toggle.click();
        await page.waitForTimeout(300);
        await info.attach(`${t.id}-night`, { body: await page.screenshot(), contentType: "image/png" });
      } else {
        info.annotations.push({ type: "night", description: "no day/night toggle in the app yet; night screenshot skipped" });
      }
      expect(problems).toEqual([]);
    });
  }
});
