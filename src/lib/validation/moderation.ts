/**
 * Reporting + admin schemas, shared by the forms (client) and server actions.
 * The database repeats these limits (moderation_reports / challenges CHECKs,
 * migration 20261207120000_slice4_moderation_admin.sql).
 */
import { z } from "zod";
import { categorySchema } from "./project";
import { MAX_IMAGE_BYTES } from "./audio";

export const REPORT_TARGETS = ["project", "profile", "challenge_submission", "pack"] as const;
export type ReportTarget = (typeof REPORT_TARGETS)[number];

export const REPORT_TARGET_LABELS: Record<ReportTarget, string> = {
  project: "Project",
  profile: "Profile",
  challenge_submission: "Challenge entry",
  pack: "Pack",
};

export const REPORT_REASONS = [
  "copyright",
  "non_consensual_voice_likeness",
  "spam",
  "misleading_ai",
  "misleading_compatibility",
  "other",
] as const;
export type ReportReason = (typeof REPORT_REASONS)[number];

export const REPORT_REASON_LABELS: Record<ReportReason, { label: string; hint: string }> = {
  copyright: { label: "Copyright", hint: "Uses my work, or someone else's, without permission." },
  non_consensual_voice_likeness: {
    label: "Voice or likeness without consent",
    hint: "Clones or imitates a real person's voice or likeness without their OK.",
  },
  spam: { label: "Spam", hint: "Ads, scams, repeated uploads, or junk." },
  misleading_ai: { label: "Misleading AI disclosure", hint: "The AI label doesn't match how this was made." },
  misleading_compatibility: {
    label: "Misleading engine label",
    hint: "A creator-tested engine or middleware label doesn't hold up (wrong version, files don't load).",
  },
  other: { label: "Something else", hint: "Tell us what's wrong below." },
};

export const REPORT_STATUSES = ["open", "reviewing", "resolved", "dismissed"] as const;
export type ReportStatus = (typeof REPORT_STATUSES)[number];

export const REPORT_STATUS_LABELS: Record<ReportStatus, string> = {
  open: "Open",
  reviewing: "Reviewing",
  resolved: "Resolved",
  dismissed: "Dismissed",
};

export const reportSchema = z
  .object({
    targetType: z.enum(REPORT_TARGETS),
    targetId: z.string().uuid(),
    reason: z.enum(REPORT_REASONS, { message: "Pick a reason" }),
    details: z.string().trim().max(2000, "2,000 characters max").default(""),
  })
  .refine((r) => r.reason !== "other" || r.details.length >= 10, {
    path: ["details"],
    message: "Tell us a little more (at least 10 characters)",
  });
export type ReportInput = z.infer<typeof reportSchema>;

export const reviewSchema = z.object({
  reportId: z.string().uuid(),
  status: z.enum(REPORT_STATUSES),
  note: z.string().trim().max(1000, "1,000 characters max").default(""),
});

export const hideSchema = z.object({
  targetType: z.enum(REPORT_TARGETS),
  targetId: z.string().uuid(),
  hidden: z.boolean(),
  reportId: z.string().uuid().nullable().default(null),
  note: z.string().trim().max(1000).default(""),
});

const SLUG = /^[a-z0-9]+(-[a-z0-9]+)*$/;

export const challengeSchema = z
  .object({
    title: z.string().trim().min(1, "Add a title").max(120, "120 characters max"),
    slug: z
      .string()
      .trim()
      .toLowerCase()
      .max(80, "80 characters max")
      .refine((s) => s === "" || SLUG.test(s), "Lowercase letters, numbers, and single hyphens only")
      .default(""),
    prompt: z.string().trim().min(1, "Add a prompt").max(2000, "2,000 characters max"),
    rules: z.string().trim().min(1, "Add the rules").max(4000, "4,000 characters max"),
    category: categorySchema,
    startsAt: z.string().datetime({ offset: true, message: "Pick a start time" }),
    endsAt: z.string().datetime({ offset: true, message: "Pick an end time" }),
    allowPortfolioPromotion: z.boolean().default(true),
  })
  .refine((c) => Date.parse(c.endsAt) > Date.parse(c.startsAt), { path: ["endsAt"], message: "End must be after start" });
export type ChallengeInput = z.infer<typeof challengeSchema>;

export const saveChallengeSchema = z.object({
  /** Missing = create. */
  id: z.string().uuid().nullable().default(null),
  challenge: challengeSchema,
  /** project-artwork path from prepareChallengeCover; undefined = keep, null = remove. */
  coverPath: z.string().min(1).max(300).nullable().optional(),
});

export const prepareCoverSchema = z.object({
  artwork: z.object({
    name: z.string().min(1).max(255),
    type: z.string().max(100),
    size: z.number().int().positive().max(MAX_IMAGE_BYTES, "Artwork must be 5 MB or smaller."),
  }),
});
