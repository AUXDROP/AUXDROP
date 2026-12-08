import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { describe, expect, it } from "vitest";
import { NAV_ITEMS, visibleNavItems } from "@/components/layout/nav-config";

const appDir = path.resolve(__dirname, "../../app");
const hasPage = (route: string) =>
  existsSync(path.join(appDir, route === "/" ? "" : route, "page.tsx"));

describe("deployable routes", () => {
  it("every enabled nav item has a page (no linked 404s)", () => {
    for (const item of visibleNavItems()) expect(hasPage(item.href), item.href).toBe(true);
  });

  it("core Slice 1-3 routes exist", () => {
    for (const r of ["/", "/explore", "/projects", "/projects/[slug]", "/u/[username]", "/challenges", "/challenges/[slug]", "/creators", "/search", "/about", "/help", "/publish", "/auth", "/account"]) {
      expect(hasPage(r), r).toBe(true);
    }
    expect(existsSync(path.join(appDir, "api/health/route.ts"))).toBe(true);
    expect(existsSync(path.join(appDir, "not-found.tsx"))).toBe(true);
  });

  it("nav items without a page stay disabled", () => {
    for (const item of NAV_ITEMS) if (!hasPage(item.href)) expect(item.enabled, item.href).toBe(false);
  });

  it("vercel.json pins the Next.js framework preset", () => {
    const cfg = JSON.parse(readFileSync(path.resolve(appDir, "../../vercel.json"), "utf8"));
    expect(cfg.framework).toBe("nextjs");
    expect(cfg.outputDirectory).toBeUndefined();
  });
});
