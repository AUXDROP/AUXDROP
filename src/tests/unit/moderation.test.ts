import { describe, expect, it } from "vitest";
import { challengeSchema, reportSchema, REPORT_REASONS, REPORT_REASON_LABELS } from "@/lib/validation/moderation";
import { friendlyReportError } from "@/lib/moderation/service";
import { fromLocalInput, toLocalInput } from "@/components/admin/ChallengeForm";
import { RATE_LIMITS } from "@/lib/rate-limit";

const id = "00000000-0000-4000-b000-000000000001";

describe("reportSchema", () => {
  it("accepts every database reason (same list as the moderation_reports CHECK)", () => {
    expect(REPORT_REASONS).toEqual(["copyright", "non_consensual_voice_likeness", "spam", "misleading_ai", "misleading_compatibility", "other"]);
    for (const reason of REPORT_REASONS) {
      expect(REPORT_REASON_LABELS[reason].label).toBeTruthy();
      expect(reportSchema.safeParse({ targetType: "project", targetId: id, reason, details: "Long enough details" }).success).toBe(true);
    }
  });

  it("needs a reason, a known target type, and details for 'other'", () => {
    expect(reportSchema.safeParse({ targetType: "project", targetId: id }).success).toBe(false);
    expect(reportSchema.safeParse({ targetType: "challenge", targetId: id, reason: "spam" }).success).toBe(false);
    expect(reportSchema.safeParse({ targetType: "project", targetId: "nope", reason: "spam" }).success).toBe(false);
    expect(reportSchema.safeParse({ targetType: "project", targetId: id, reason: "other", details: "  short " }).success).toBe(false);
    expect(reportSchema.safeParse({ targetType: "project", targetId: id, reason: "spam", details: "x".repeat(2001) }).success).toBe(false);
    expect(reportSchema.parse({ targetType: "profile", targetId: id, reason: "spam" }).details).toBe("");
  });

  it("matches the 20/hour limit in the migration", () => {
    expect(RATE_LIMITS.report.limit).toBe(20);
  });
});

describe("friendlyReportError", () => {
  it("maps database errors to plain messages", () => {
    expect(friendlyReportError("Rate limit: at most 20 moderation_reports per hour")).toMatch(/a lot of reports/);
    expect(friendlyReportError("duplicate key value violates unique constraint", "23505")).toMatch(/already reported/);
    expect(friendlyReportError("You cannot report your own content")).toMatch(/own work/);
    expect(friendlyReportError("Report target not found")).toMatch(/no longer exists/);
    expect(friendlyReportError("boom")).toMatch(/Couldn't send/);
  });
});

describe("challengeSchema", () => {
  const base = {
    title: "Flip It",
    prompt: "Do the thing.",
    rules: "Free entry.",
    category: "game_music",
    startsAt: "2026-12-01T10:00:00.000Z",
    endsAt: "2026-12-14T10:00:00.000Z",
  };
  it("accepts a valid challenge and lowercases the slug", () => {
    expect(challengeSchema.parse({ ...base, slug: "Flip-It" }).slug).toBe("flip-it");
  });
  it("rejects end before start, bad slugs, and long titles", () => {
    expect(challengeSchema.safeParse({ ...base, endsAt: base.startsAt }).success).toBe(false);
    expect(challengeSchema.safeParse({ ...base, slug: "two--hyphens" }).success).toBe(false);
    expect(challengeSchema.safeParse({ ...base, title: "x".repeat(121) }).success).toBe(false);
    expect(challengeSchema.safeParse({ ...base, startsAt: "tomorrow" }).success).toBe(false);
  });
});

describe("datetime-local helpers", () => {
  it("round-trips through the browser time zone at minute precision", () => {
    const iso = "2026-12-07T18:45:00.000Z";
    expect(fromLocalInput(toLocalInput(iso))).toBe(iso);
    expect(fromLocalInput("")).toBe("");
    expect(fromLocalInput("garbage")).toBe("");
  });
});
