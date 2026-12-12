/** Profile editor schema (client + server). Mirrors the profiles CHECK constraints. */
import { z } from "zod";
import { CREATOR_ROLES } from "../types";
import { MAX_IMAGE_BYTES } from "./audio";
import { externalLinkSchema } from "./publish";

export const profileSchema = z.object({
  displayName: z.string().trim().min(1, "Add a display name").max(60, "60 characters max"),
  bio: z.string().trim().max(500, "500 characters max").default(""),
  location: z
    .string()
    .trim()
    .max(80, "80 characters max")
    .nullable()
    .default(null)
    .transform((l) => (l ? l : null)),
  roles: z
    .array(z.enum(CREATOR_ROLES))
    .max(CREATOR_ROLES.length)
    .default([])
    .transform((r) => [...new Set(r)]),
  externalLinks: z.array(externalLinkSchema).max(8, "Up to 8 links").default([]),
  /** Shown as an "Open to work" badge and used by the /creators filter. */
  openToWork: z.boolean().default(false),
  /** Optional hourly rate in whole US dollars (profiles.hourly_rate_usd CHECK 1..1000). */
  hourlyRateUsd: z
    .number({ message: "Enter a whole number of dollars" })
    .int("Whole dollars only")
    .min(1, "$1 to $1,000 per hour")
    .max(1000, "$1 to $1,000 per hour")
    .nullable()
    .default(null),
});

/** "65", "$65", " 65 " -> 65; "" -> null; anything else -> NaN (fails validation with a clear message). */
export function parseHourlyRate(input: string): number | null {
  const t = input.trim().replace(/^\$/, "").replace(/\/h(ou)?r$/i, "").trim();
  if (!t) return null;
  return /^\d+(\.\d+)?$/.test(t) ? Number(t) : Number.NaN;
}
export type ProfileInput = z.infer<typeof profileSchema>;

const imageDescriptor = z.object({
  name: z.string().min(1).max(255),
  type: z.string().max(100),
  size: z.number().int().positive().max(MAX_IMAGE_BYTES, "Images must be 5 MB or smaller."),
});

export const prepareProfileImagesSchema = z
  .object({ avatar: imageDescriptor.optional(), banner: imageDescriptor.optional() })
  .refine((v) => v.avatar || v.banner, "Choose an image");

export const saveProfileSchema = z.object({
  profile: profileSchema,
  /** Newly uploaded image path, "remove" to clear, or undefined to keep. */
  avatar: z.union([z.string().min(1).max(300), z.literal("remove")]).optional(),
  banner: z.union([z.string().min(1).max(300), z.literal("remove")]).optional(),
});
export type SaveProfileInput = z.input<typeof saveProfileSchema>;
