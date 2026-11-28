import type { System } from "../core/boot";
import { Menu } from "../ui/menu";
import { Passport, trackInspections } from "../ui/passport";
import type { PassportStorage } from "../ui/passport";

function browserStorage(): PassportStorage | null {
  try {
    return window.localStorage;
  } catch {
    // Storage can be blocked by the browser's privacy settings; the passport then lasts for this visit only.
    return null;
  }
}

/** The menu, the passport, the About panel and the help overlay. Starts after the building and before systems that add to the menu. */
export const system: System = {
  name: "menu",
  order: -5,
  init(ctx) {
    const passport = new Passport(browserStorage());
    trackInspections(ctx.mode, passport);
    new Menu(ctx, {
      passport,
      href: window.location.href,
      navigate: (url) => {
        window.location.assign(url);
      },
    });
  },
};
