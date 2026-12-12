import { z } from "zod";

/**
 * Marketing lead pipeline (migration 20261219040000_marketing_leads.sql).
 * The daily lead jobs (Vercel Cron) find public posts and listings, the app classifies them and
 * drafts a message, and an admin reviews and sends by hand. Nothing is ever
 * posted or sent automatically.
 */

export const LEAD_SOURCES = ["reddit", "itch", "discord", "manual"] as const;
export type LeadSource = (typeof LEAD_SOURCES)[number];

export const LEAD_STATUSES = ["new", "drafted", "contacted", "replied", "dismissed", "opted_out"] as const;
export type LeadStatus = (typeof LEAD_STATUSES)[number];

export const LEAD_STATUS_LABELS: Record<LeadStatus, string> = {
  new: "New",
  drafted: "Drafted",
  contacted: "Contacted",
  replied: "Replied",
  dismissed: "Dismissed",
  opted_out: "Opted out",
};

export const LEAD_SIGNALS = ["packaging", "loop_seams", "fees", "pricing", "hiring", "for_hire", "unbundled_pack", "other"] as const;
export type LeadSignal = (typeof LEAD_SIGNALS)[number];

export const LEAD_SIGNAL_LABELS: Record<LeadSignal, string> = {
  packaging: "Engine import / packaging",
  loop_seams: "Loop seams",
  fees: "Marketplace fees",
  pricing: "Freelance pricing",
  hiring: "Studio needs audio",
  for_hire: "Creator for hire",
  unbundled_pack: "Raw WAV pack",
  other: "Other",
};

export type LeadAudience = "creator" | "studio";
/** reddit_reply = a public, helpful reply on the thread; direct = a one-to-one message through a channel the person lists publicly. */
export type DraftChannel = "reddit_reply" | "direct";
export type DraftSource = "template" | "claude" | "admin";

export const OPT_OUT_SOURCES = ["reddit", "itch", "discord", "email", "any"] as const;
export type OptOutSource = (typeof OPT_OUT_SOURCES)[number];

export interface Lead {
  id: string;
  source: LeadSource;
  externalId: string;
  url: string;
  title: string;
  excerpt: string;
  authorHandle: string | null;
  authorUrl: string | null;
  community: string | null;
  audience: LeadAudience;
  signal: LeadSignal;
  matchedKeywords: string[];
  score: number;
  postedAt: string | null;
  status: LeadStatus;
  draft: string | null;
  draftChannel: DraftChannel | null;
  draftSource: DraftSource | null;
  draftedAt: string | null;
  contactedAt: string | null;
  notes: string;
  createdAt: string;
}

/** What the database stores for a new lead (after classification). */
export interface LeadInsert {
  source: LeadSource;
  externalId: string;
  url: string;
  title: string;
  excerpt: string;
  authorHandle: string | null;
  authorUrl: string | null;
  community: string | null;
  audience: LeadAudience;
  signal: LeadSignal;
  matchedKeywords: string[];
  score: number;
  postedAt: string | null;
}

const https = z
  .string()
  .trim()
  .max(500)
  .refine((v) => {
    try {
      return new URL(v).protocol === "https:";
    } catch {
      return false;
    }
  }, "Must be an https:// URL");

/** One item as the workflows send it: raw post / listing text, classified by the app. */
export const rawLeadSchema = z.object({
  source: z.enum(["reddit", "itch", "discord"]),
  externalId: z.string().trim().min(1).max(200),
  url: https,
  title: z.string().trim().max(1000).default(""),
  text: z.string().max(20_000).default(""),
  author: z.string().trim().max(100).optional().nullable(),
  authorUrl: https.optional().nullable(),
  community: z.string().trim().max(100).optional().nullable(),
  postedAt: z.iso.datetime({ offset: true }).optional().nullable(),
});
export type RawLead = z.infer<typeof rawLeadSchema>;

export const MAX_INGEST_BATCH = 50;
export const ingestBodySchema = z.object({ leads: z.array(z.unknown()).min(1).max(MAX_INGEST_BATCH) });

export const draftBodySchema = z.object({
  draft: z.string().max(4000).optional().nullable(),
  source: z.enum(["claude", "template"]).default("template"),
});

export const leadStatusUpdateSchema = z.object({
  id: z.uuid(),
  status: z.enum(["contacted", "replied", "dismissed", "new"]),
});

export const leadDraftUpdateSchema = z.object({
  id: z.uuid(),
  draft: z.string().trim().min(1, "Write a message first.").max(2000),
  notes: z.string().max(2000).optional(),
});

export const optOutRequestSchema = z.object({
  source: z.enum(OPT_OUT_SOURCES),
  handle: z.string().trim().min(1, "Enter your username or profile link.").max(300),
  reason: z.string().trim().max(500).optional().default(""),
});

export type IngestResult = "created" | "duplicate" | "opted_out" | "irrelevant" | "invalid";
