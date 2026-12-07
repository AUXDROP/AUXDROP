import { z } from "zod";
import { AI_DISCLOSURES, PROJECT_CATEGORIES, SORT_OPTIONS } from "../types";

export const aiDisclosureSchema = z.enum(AI_DISCLOSURES);
export const categorySchema = z.enum(PROJECT_CATEGORIES);

export const httpsUrlSchema = z
  .string()
  .trim()
  .url()
  .refine((u) => u.startsWith("https://"), "Links must use https://");

export const creditSchema = z.object({
  creditedName: z.string().trim().min(1).max(80),
  roleLabel: z.string().trim().min(1).max(60),
  creditedUsername: z.string().trim().optional(),
});

export const projectInputSchema = z.object({
  title: z.string().trim().min(1, "Add a title").max(120),
  description: z.string().trim().max(2000).default(""),
  productionNotes: z.string().trim().max(4000).default(""),
  category: categorySchema,
  genres: z.array(z.string().trim().min(1).max(30)).max(8).default([]),
  bpm: z.number().int().min(20).max(400).nullable().default(null),
  aiDisclosure: aiDisclosureSchema,
  externalUrl: httpsUrlSchema.nullable().default(null),
  credits: z.array(creditSchema).max(20).default([]),
});
export type ProjectInput = z.infer<typeof projectInputSchema>;

/** URL-safe slug from a title; append a short suffix to avoid collisions. */
export function slugify(title: string, suffix?: string): string {
  const base = title
    .normalize("NFKD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/&/g, " and ")
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60)
    .replace(/-+$/g, "");
  const slug = base || "project";
  return suffix ? `${slug}-${suffix}` : slug;
}

/** Explore query params: ?sort=trending|latest&category=<key>&q=<text>. Invalid values fall back safely. */
export const exploreParamsSchema = z.object({
  sort: z.enum(SORT_OPTIONS).catch("trending"),
  category: categorySchema.nullable().catch(null),
  q: z
    .string()
    .trim()
    .max(80)
    .catch("")
    .transform((s) => s),
});
export type ExploreParams = z.infer<typeof exploreParamsSchema>;

export function parseExploreParams(raw: Record<string, string | string[] | undefined>): ExploreParams {
  const pick = (k: string) => {
    const v = raw[k];
    return Array.isArray(v) ? v[0] : v;
  };
  return exploreParamsSchema.parse({
    sort: pick("sort") ?? "trending",
    category: pick("category") ?? null,
    q: pick("q") ?? "",
  });
}
