import { boot } from "./core/boot";

void boot({
  systems: import.meta.glob(["./systems/*.ts", "!./systems/*.test.ts"], { eager: true }),
  strings: import.meta.glob(["./strings/*.ts", "!./strings/*.test.ts"], { eager: true }),
});
