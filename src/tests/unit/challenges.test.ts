import { describe, expect, it } from "vitest";
import { challengeStatus, countdownParts, formatCountdown, sortChallenges } from "@/lib/challenges/status";
import { entryMetadataSchema, promoteMetadataSchema } from "@/lib/validation/challenge";
import type { Challenge } from "@/lib/types";

const T = Date.parse("2026-12-07T12:00:00Z");
const ch = (id: string, startH: number, endH: number): Challenge => ({
  id, slug: id, title: id, prompt: "", rules: "", category: "beat_production", coverImageUrl: null,
  startsAt: new Date(T + startH * 3600e3).toISOString(), endsAt: new Date(T + endH * 3600e3).toISOString(),
  allowPortfolioPromotion: true, entryCount: 0,
});

describe("challenge status + countdown", () => {
  it("derives status from the window (inclusive end)", () => {
    expect(challengeStatus(ch("a", 1, 5), T)).toBe("upcoming");
    expect(challengeStatus(ch("a", -1, 5), T)).toBe("open");
    expect(challengeStatus(ch("a", -5, 0), T)).toBe("open");
    expect(challengeStatus(ch("a", -5, -1), T)).toBe("closed");
  });

  it("formats a countdown with days and zero-padded parts", () => {
    const target = T + (3 * 86400 + 4 * 3600 + 5 * 60 + 9) * 1000;
    expect(countdownParts(target, T)).toMatchObject({ days: 3, hours: 4, minutes: 5, seconds: 9 });
    expect(formatCountdown(target, T)).toBe("3d 04h 05m 09s");
    expect(formatCountdown(T + 61_000, T)).toBe("00h 01m 01s");
    expect(formatCountdown(T - 1000, T)).toBe("00h 00m 00s");
  });

  it("orders open (closing soonest) → upcoming (soonest) → closed (most recent)", () => {
    const list = [ch("closed-old", -100, -50), ch("up-late", 50, 90), ch("open-late", -1, 40), ch("closed-new", -20, -2), ch("open-soon", -1, 3), ch("up-soon", 5, 9)];
    expect(sortChallenges(list, T).map((c) => c.id)).toEqual(["open-soon", "open-late", "up-soon", "up-late", "closed-new", "closed-old"]);
  });
});

describe("entry + promotion schemas", () => {
  it("requires a title and AI disclosure; label is optional", () => {
    expect(entryMetadataSchema.safeParse({ title: "", aiDisclosure: "Human-Performed" }).success).toBe(false);
    expect(entryMetadataSchema.safeParse({ title: "Take 1" }).success).toBe(false);
    const ok = entryMetadataSchema.parse({ title: " Take 1 ", aiDisclosure: "AI-Assisted", audioLabel: "" });
    expect(ok).toEqual({ title: "Take 1", notes: "", aiDisclosure: "AI-Assisted", audioLabel: null });
    expect(entryMetadataSchema.safeParse({ title: "x", aiDisclosure: "Human-Performed", audioLabel: "x".repeat(41) }).success).toBe(false);
  });

  it("promotion never takes an AI disclosure from the client", () => {
    const parsed = promoteMetadataSchema.parse({ title: "Rhodes", category: "beat_production", aiDisclosure: "Human-Performed" });
    expect(parsed).not.toHaveProperty("aiDisclosure");
  });
});
