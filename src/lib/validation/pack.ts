/**
 * Pack listing + inquiry schemas, shared by the forms (client) and the server
 * actions. The database repeats the limits (migration 20261213000000_packs_inquiries.sql).
 */
import { z } from "zod";
import {
  BIT_DEPTHS,
  ENGINE_LABELS,
  ENGINE_TARGETS,
  type EngineTarget,
  INQUIRY_KINDS,
  LICENSE_TYPES,
  MAX_PACK_ITEMS,
  PACK_FILE_FORMATS,
  SAMPLE_RATES,
} from "../types";
import { aiDisclosureSchema, categorySchema, httpsUrlSchema } from "./project";

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

/** Today as YYYY-MM-DD (UTC), plus a day of slack for time zones, like the DB trigger. */
export function latestTestDate(now = new Date()): string {
  return new Date(now.getTime() + 24 * 3600 * 1000).toISOString().slice(0, 10);
}

/**
 * One creator-tested label. Every field is required, so a label never exists
 * without a version, a tested date, and the creator's attestation.
 */
export const deliverableSchema = z.object({
  target: z.enum(ENGINE_TARGETS),
  engineVersion: z.string().trim().min(1, "Add the version you tested in").max(40),
  includes: z.string().trim().max(200).default(""),
  testedOn: z
    .string()
    .regex(ISO_DATE, "Add the date you tested it")
    .refine((d) => d >= "2000-01-01" && d <= latestTestDate(), "Tested date can't be in the future"),
  attested: z.literal(true, { message: "Confirm you tested these files yourself" }),
});
export type DeliverableInput = z.infer<typeof deliverableSchema>;

const optionalInt = (check: (n: number) => boolean, message: string) =>
  z.number().int().refine(check, message).nullable().default(null);

export const packSchema = z
  .object({
    title: z.string().trim().min(1, "Add a title").max(100),
    summary: z.string().trim().max(200, "200 characters max").default(""),
    description: z.string().trim().max(4000).default(""),
    category: categorySchema,
    /** Optional: a pack can be sold only on AUXDROP (Stage 5). */
    storeUrl: z
      .string()
      .trim()
      .max(500, "Link is too long")
      .nullable()
      .default("")
      .refine((v) => !v || httpsUrlSchema.safeParse(v).success, "Use a full https:// link")
      .transform((v) => (v ? v : null)),
    priceLabel: z
      .string()
      .trim()
      .max(40, "40 characters max")
      .nullable()
      .default(null)
      .transform((v) => (v ? v : null)),
    licenseType: z.enum(LICENSE_TYPES),
    licenseNotes: z.string().trim().max(1000).default(""),
    rightsConfirmed: z.literal(true, { message: "Confirm you own or can license every sound in this pack" }),
    aiDisclosure: aiDisclosureSchema,
    fileCount: optionalInt((n) => n >= 1 && n <= 10000, "1 to 10,000 files"),
    fileFormats: z
      .array(z.enum(PACK_FILE_FORMATS))
      .max(PACK_FILE_FORMATS.length)
      .default([])
      .transform((f) => [...new Set(f)]),
    sampleRateHz: optionalInt((n) => (SAMPLE_RATES as readonly number[]).includes(n), "Pick a sample rate from the list"),
    bitDepth: optionalInt((n) => (BIT_DEPTHS as readonly number[]).includes(n), "Pick a bit depth from the list"),
    loopable: z.boolean().nullable().default(null),
    ucsNamed: z.boolean().default(false),
    itemIds: z
      .array(z.string().uuid())
      .min(1, "Pick at least one of your projects as a preview")
      .max(MAX_PACK_ITEMS, `Up to ${MAX_PACK_ITEMS} previews`)
      .refine((ids) => new Set(ids).size === ids.length, "Each project can be a preview once"),
    deliverables: z
      .array(deliverableSchema)
      .max(ENGINE_TARGETS.length)
      .default([])
      .refine((ds) => new Set(ds.map((d) => d.target)).size === ds.length, "One label per engine"),
  })
  .refine((p) => p.licenseType !== "custom" || p.licenseNotes.length >= 10, {
    path: ["licenseNotes"],
    message: "Describe the custom terms (at least 10 characters)",
  });
export type PackInput = z.infer<typeof packSchema>;

export const savePackSchema = z.object({
  /** Present when editing. */
  packId: z.string().uuid().nullable().default(null),
  pack: packSchema,
});

// ---------------------------------------------------------------------------
// Inquiries
// ---------------------------------------------------------------------------

export const inquirySchema = z.object({
  recipientUsername: z.string().trim().toLowerCase().min(1).max(40),
  packSlug: z
    .string()
    .trim()
    .max(100)
    .nullable()
    .default(null)
    .transform((v) => (v ? v : null)),
  kind: z.enum(INQUIRY_KINDS),
  studioName: z
    .string()
    .trim()
    .max(80)
    .nullable()
    .default(null)
    .transform((v) => (v ? v : null)),
  projectUrl: z
    .union([z.literal(""), httpsUrlSchema.pipe(z.string().max(500))])
    .nullable()
    .default(null)
    .transform((v) => (v ? v : null)),
  subject: z.string().trim().min(3, "Add a subject (3+ characters)").max(120),
  message: z
    .string()
    .trim()
    .min(20, "Tell them a little more (at least 20 characters)")
    .max(4000, "4,000 characters max"),
});
export type InquiryInput = z.infer<typeof inquirySchema>;

/** Display name of a store from its URL ("itch.io", "Gumroad", or the host). */
export function storeName(url: string): string {
  let host = "";
  try {
    host = new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return "the creator's store";
  }
  if (host === "itch.io" || host.endsWith(".itch.io")) return "itch.io";
  if (host === "gumroad.com" || host.endsWith(".gumroad.com")) return "Gumroad";
  if (host.endsWith("bandcamp.com")) return "Bandcamp";
  if (host === "fab.com" || host.endsWith(".fab.com")) return "Fab";
  if (host === "assetstore.unity.com") return "Unity Asset Store";
  return host || "the creator's store";
}

/** "Unity 6.0" from a target + version, dropping a repeated engine name ("Unity 6.0" typed as the version). */
export function deliverableLabel(target: EngineTarget, version: string): string {
  const name = ENGINE_LABELS[target];
  const aliases = [name, ...(target === "unreal" ? ["Unreal", "UE"] : [])].map((a) => a.toLowerCase());
  let v = version.trim();
  for (const a of aliases) {
    if (v.toLowerCase().startsWith(a + " ") || v.toLowerCase() === a) {
      v = v.slice(a.length).trim();
      break;
    }
  }
  return v ? `${name} ${v}` : name;
}

/**
 * The store URL to put in an href, or null. Stored URLs are already https-only
 * (zod + DB CHECK); this re-checks at render so a bad row can never become a
 * javascript:, data:, or http: link.
 */
export function safeStoreUrl(url: string | null | undefined): string | null {
  if (!url) return null;
  try {
    const u = new URL(url);
    return u.protocol === "https:" && !u.username && !u.password ? u.toString() : null;
  } catch {
    return null;
  }
}
