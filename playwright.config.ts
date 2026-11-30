import { defineConfig } from "@playwright/test";

const PORT = 4173;

export default defineConfig({
  testDir: "tests/browser",
  testMatch: "**/*.spec.ts",
  timeout: 10 * 60 * 1000,
  // Distribute individual targets across CI shards even though each shard uses one worker.
  fullyParallel: true,
  workers: 1,
  // A broken build fails every test the same way: stop early instead of holding a runner for every case.
  maxFailures: 10,
  reporter: [["list"], ["html", { open: "never", outputFolder: "playwright-report" }]],
  outputDir: "test-results",
  use: { baseURL: `http://127.0.0.1:${PORT}`, viewport: { width: 1280, height: 720 } },
  webServer: {
    command: `npx vite preview --host 127.0.0.1 --port ${PORT} --strictPort`,
    url: `http://127.0.0.1:${PORT}`,
    reuseExistingServer: false,
  },
  projects: [
    {
      name: "chromium",
      use: {
        browserName: "chromium",
        launchOptions: { args: ["--use-angle=swiftshader", "--enable-unsafe-swiftshader", "--ignore-gpu-blocklist"] },
      },
    },
    // Firefox needs a display for WebGL2; CI supplies it with Xvfb.
    // On CI's software GL, a Firefox page process can hang before the page answers at all: the same commit then passes
    // on its next run. One retry in a fresh worker and browser absorbs that hang; every assertion still has to pass, and
    // the report marks a test that needed the retry as flaky.
    { name: "firefox", use: { browserName: "firefox", headless: false }, retries: process.env.CI ? 1 : 0 },
    { name: "webkit", use: { browserName: "webkit" } },
  ],
});
