/**
 * Publish-flow schemas, shared by the /publish form (client) and the server
 * actions. The database repeats the important limits as CHECK constraints.
 */
import { z } from "zod";
import { MIN_PEAK_POINTS, PEAK_POINTS } from "../audio/peaks";
import { AUDIO_VARIANTS, BIT_DEPTHS, CHANNEL_LAYOUTS, MAX_STEM_SECONDS, MAX_STEMS, SAMPLE_RATES, type AudioVariant } from "../types";
import { USERNAME_PATTERN } from "../auth/schemas";
import { aiDisclosureSchema, categorySchema, httpsUrlSchema } from "./project";
import { MAX_AUDIO_BYTES, MAX_AUDIO_SECONDS, MAX_IMAGE_BYTES } from "./audio";

export const externalLinkSchema = z.object({
  label: z.string().trim().min(1, "Add a label").max(40),
  url: httpsUrlSchema.pipe(z.string().max(500)),
});

/** A collaborator credit. `creditedUsername` (optional, "@" allowed) links an AUXDROP profile. */
export const publishCreditSchema = z.object({
  creditedName: z.string().trim().min(1, "Add a name").max(80),
  roleLabel: z.string().trim().min(1, "Add a role").max(60),
  creditedUsername: z
    .string()
    .trim()
    .toLowerCase()
    .transform((u) => u.replace(/^@/, ""))
    .pipe(z.union([z.literal(""), z.string().regex(USERNAME_PATTERN, "Not a valid AUXDROP username")]))
    .optional()
    .transform((u) => (u ? u : undefined)),
});

const genresSchema = z
  .array(z.string().trim().toLowerCase().min(1).max(30))
  .max(8, "Up to 8 tags")
  .transform((g) => [...new Set(g)]);

/** "" and whitespace become null, so optional text fields stay optional. */
const optionalText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullable()
    .default(null)
    .transform((v) => (v ? v : null));

/**
 * Optional game credit + technical specs. All creator-declared; AUXDROP shows
 * them as facts about the creator's work, never as engine compatibility.
 */
export const gameAudioSchema = z.object({
  gameTitle: optionalText(120),
  studioName: optionalText(80),
  gameUrl: z
    .union([z.literal(""), httpsUrlSchema.pipe(z.string().max(500))])
    .nullable()
    .default(null)
    .transform((v) => (v ? v : null)),
  toolsUsed: z
    .array(z.string().trim().min(1).max(40, "Each tool up to 40 characters"))
    .max(8, "Up to 8 tools")
    .default([])
    .transform((t) => [...new Set(t)]),
  loopable: z.boolean().nullable().default(null),
  sampleRateHz: z
    .number()
    .refine((n) => (SAMPLE_RATES as readonly number[]).includes(n), "Pick a sample rate from the list")
    .nullable()
    .default(null),
  bitDepth: z
    .number()
    .refine((n) => (BIT_DEPTHS as readonly number[]).includes(n), "Pick a bit depth from the list")
    .nullable()
    .default(null),
  channelLayout: z.enum(CHANNEL_LAYOUTS).nullable().default(null),
});
export type GameAudioInput = z.infer<typeof gameAudioSchema>;

export const publishMetadataSchema = gameAudioSchema.extend({
  title: z.string().trim().min(1, "Add a title").max(120),
  description: z.string().trim().max(2000).default(""),
  productionNotes: z.string().trim().max(4000).default(""),
  daw: z
    .string()
    .trim()
    .max(80)
    .nullable()
    .default(null)
    .transform((d) => (d ? d : null)),
  category: categorySchema,
  genres: genresSchema.default([]),
  bpm: z.number().int().min(20, "BPM must be 20–400").max(400, "BPM must be 20–400").nullable().default(null),
  aiDisclosure: aiDisclosureSchema,
  credits: z.array(publishCreditSchema).max(20).default([]),
  externalLinks: z.array(externalLinkSchema).max(8, "Up to 8 links").default([]),
});
export type PublishMetadata = z.infer<typeof publishMetadataSchema>;

/** Splits "boom bap, lo-fi" style input into tags. */
export function parseTags(input: string): string[] {
  return input
    .split(",")
    .map((t) => t.trim())
    .filter(Boolean);
}

// ---------------------------------------------------------------------------
// Audio variants: one primary, or an A/B pair (optionally with a primary).
// ---------------------------------------------------------------------------

export function variantSetError(variants: AudioVariant[]): string | null {
  if (variants.length === 0) return "Add an audio file.";
  if (new Set(variants).size !== variants.length) return "Each audio slot can only be used once.";
  const a = variants.includes("comparison_a");
  const b = variants.includes("comparison_b");
  if (a !== b) return "A/B comparisons need both an A and a B file.";
  if (!a && !variants.includes("primary")) return "Add a main audio file.";
  return null;
}

const variantSchema = z.enum(AUDIO_VARIANTS);

// ---------------------------------------------------------------------------
// Stems (Stage 2 mixer): optional, 2 to 6 layers, each up to 120 s, all the
// same length (the server re-checks lengths from the file headers).
// ---------------------------------------------------------------------------

/** Stems whose lengths differ by more than this can't stay in sync when looped. */
export const STEM_SYNC_TOLERANCE_SECONDS = 0.05;

/**
 * Browsers report MP3 lengths a little loosely, so checks on client-measured
 * durations use this wider tolerance; the server's header check uses the strict one.
 */
export const STEM_CLIENT_TOLERANCE_SECONDS = 0.25;

export function stemSetError(durations: number[], tolerance = STEM_SYNC_TOLERANCE_SECONDS): string | null {
  if (durations.length === 0) return null;
  if (durations.length === 1) return "Add at least two stems, or remove the one you added.";
  if (durations.length > MAX_STEMS) return `Up to ${MAX_STEMS} stems.`;
  if (durations.some((d) => d > MAX_STEM_SECONDS + 0.5)) return "Each stem must be 2 minutes or shorter.";
  const spread = Math.max(...durations) - Math.min(...durations);
  if (spread > tolerance) return "All stems must be exactly the same length. Export them from the same session range.";
  return null;
}

export const stemLabelSchema = z.string().trim().min(1, "Name each stem").max(40);

const fileDescriptorSchema = z.object({
  name: z.string().min(1).max(255),
  type: z.string().max(100),
  size: z.number().int().positive(),
});

export const prepareUploadsSchema = z
  .object({
    projectId: z.string().uuid(),
    artwork: fileDescriptorSchema.extend({ size: z.number().int().positive().max(MAX_IMAGE_BYTES, "Artwork must be 5 MB or smaller.") }),
    audio: z
      .array(
        fileDescriptorSchema.extend({
          variant: variantSchema,
          size: z.number().int().positive().max(MAX_AUDIO_BYTES, "Audio files must be 25 MB or smaller."),
          durationSeconds: z.number().positive().max(MAX_AUDIO_SECONDS, "Audio must be 10 minutes or shorter."),
        }),
      )
      .min(1)
      .max(3),
    stems: z
      .array(
        fileDescriptorSchema.extend({
          size: z.number().int().positive().max(MAX_AUDIO_BYTES, "Audio files must be 25 MB or smaller."),
          durationSeconds: z.number().positive(),
        }),
      )
      .max(MAX_STEMS, `Up to ${MAX_STEMS} stems.`)
      .default([]),
  })
  .superRefine((v, ctx) => {
    const err = variantSetError(v.audio.map((a) => a.variant));
    if (err) ctx.addIssue({ code: "custom", path: ["audio"], message: err });
    const stemErr = stemSetError(v.stems.map((s) => s.durationSeconds), STEM_CLIENT_TOLERANCE_SECONDS);
    if (stemErr) ctx.addIssue({ code: "custom", path: ["stems"], message: stemErr });
    if (v.stems.length > 0 && !v.audio.some((a) => a.variant === "primary")) {
      ctx.addIssue({ code: "custom", path: ["audio"], message: "Stems need a main mix too." });
    }
  });
export type PrepareUploadsInput = z.infer<typeof prepareUploadsSchema>;

export const publishPayloadSchema = z
  .object({
    projectId: z.string().uuid(),
    metadata: publishMetadataSchema,
    artworkPath: z.string().min(1).max(300),
    audio: z
      .array(
        z.object({
          variant: variantSchema,
          label: z.string().trim().max(40).default(""),
          path: z.string().min(1).max(300),
          /** Waveform peaks the browser computed from this file (0..100, 16 to 800 points). Cosmetic; optional. */
          peaks: z.array(z.number().int().min(0).max(100)).min(MIN_PEAK_POINTS).max(PEAK_POINTS).nullish(),
        }),
      )
      .min(1)
      .max(3),
    stems: z
      .array(z.object({ label: stemLabelSchema, path: z.string().min(1).max(300) }))
      .max(MAX_STEMS, `Up to ${MAX_STEMS} stems.`)
      .default([]),
  })
  .superRefine((v, ctx) => {
    const err = variantSetError(v.audio.map((a) => a.variant));
    if (err) ctx.addIssue({ code: "custom", path: ["audio"], message: err });
    if (v.stems.length === 1) ctx.addIssue({ code: "custom", path: ["stems"], message: "Add at least two stems, or remove the one you added." });
    if (v.stems.length > 0 && !v.audio.some((a) => a.variant === "primary")) {
      ctx.addIssue({ code: "custom", path: ["audio"], message: "Stems need a main mix too." });
    }
  });
export type PublishPayload = z.input<typeof publishPayloadSchema>;

export const DEFAULT_VARIANT_LABELS: Record<AudioVariant, string> = {
  primary: "Main Mix",
  comparison_a: "Version A",
  comparison_b: "Version B",
};
