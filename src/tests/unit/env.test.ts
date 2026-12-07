import { describe, expect, it, vi } from "vitest";
import { getSiteUrl } from "@/lib/env";

const env = (vars: Record<string, string>) => vars as unknown as NodeJS.ProcessEnv;

describe("getSiteUrl", () => {
  it("prefers NEXT_PUBLIC_SITE_URL and normalises it to an origin", () => {
    expect(getSiteUrl(env({ NEXT_PUBLIC_SITE_URL: "https://auxdrop.com/" }))).toBe("https://auxdrop.com");
  });

  it("adds https:// when the scheme was left off", () => {
    expect(getSiteUrl(env({ NEXT_PUBLIC_SITE_URL: "auxdrop.com" }))).toBe("https://auxdrop.com");
  });

  it("skips an invalid value instead of throwing (a typo must not fail the build)", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    expect(getSiteUrl(env({ NEXT_PUBLIC_SITE_URL: "https://", VERCEL_URL: "x-abc.vercel.app" }))).toBe(
      "https://x-abc.vercel.app",
    );
    warn.mockRestore();
  });

  it("uses the production alias on Vercel Production, the deployment URL on Previews", () => {
    const vercel = { VERCEL_URL: "auxdrop-git-x.vercel.app", VERCEL_PROJECT_PRODUCTION_URL: "auxdrop.vercel.app" };
    expect(getSiteUrl(env({ ...vercel, VERCEL_ENV: "production" }))).toBe("https://auxdrop.vercel.app");
    expect(getSiteUrl(env({ ...vercel, VERCEL_ENV: "preview" }))).toBe("https://auxdrop-git-x.vercel.app");
  });

  it("falls back to localhost", () => {
    expect(getSiteUrl(env({}))).toBe("http://localhost:3000");
  });
});
