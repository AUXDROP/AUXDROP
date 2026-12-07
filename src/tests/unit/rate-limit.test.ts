import { describe, expect, it } from "vitest";
import { RATE_LIMITS, createRateLimiter } from "@/lib/rate-limit";

describe("createRateLimiter", () => {
  it("allows up to the limit per window, per key", () => {
    let t = 0;
    const rl = createRateLimiter({ limit: 3, windowMs: 1000 }, () => t);
    expect([1, 2, 3].map(() => rl.check("a").allowed)).toEqual([true, true, true]);
    expect(rl.check("a")).toMatchObject({ allowed: false, remaining: 0 });
    expect(rl.check("b").allowed).toBe(true);
    t = 1000;
    expect(rl.check("a")).toMatchObject({ allowed: true, remaining: 2 });
  });

  it("uses 10 uploads per hour for MVP", () => {
    expect(RATE_LIMITS.upload).toEqual({ limit: 10, windowMs: 3_600_000 });
  });
});
