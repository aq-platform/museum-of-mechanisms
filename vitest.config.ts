import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    include: ["src/**/*.test.ts", "tests/**/*.test.ts"],
    environment: "node",
    // A stage test must finish in 30 s of wall time; long simulated runs are fast-forwarded headless.
    testTimeout: 30_000,
  },
});
