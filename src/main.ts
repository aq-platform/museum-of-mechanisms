import { boot } from "./core/boot";

void boot({
  systems: import.meta.glob("./systems/*.ts", { eager: true }),
  strings: import.meta.glob("./strings/*.ts", { eager: true }),
});
