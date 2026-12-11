/**
 * Pack browse filters (/packs and the studio page). Pure, so the Supabase
 * and local read models share them and unit tests cover them.
 */
import { z } from "zod";
import { ENGINE_TARGETS, PACK_FILE_FORMATS, type PackSummary } from "../types";
import { categorySchema } from "../validation/project";

export const PACK_SORTS = ["latest", "title"] as const;

export const packFiltersSchema = z.object({
  category: categorySchema.nullable().catch(null),
  /** Only packs with a creator-tested label for this engine. */
  engine: z.enum(ENGINE_TARGETS).nullable().catch(null),
  format: z.enum(PACK_FILE_FORMATS).nullable().catch(null),
  loopable: z.boolean().catch(false),
  /** Only packs whose creator is open to work (studio page). */
  hire: z.boolean().catch(false),
  sort: z.enum(PACK_SORTS).catch("latest"),
  q: z.string().trim().max(80).catch(""),
});
export type PackFilters = z.infer<typeof packFiltersSchema>;

export function parsePackFilters(raw: Record<string, string | string[] | undefined>): PackFilters {
  const pick = (k: string) => {
    const v = raw[k];
    return Array.isArray(v) ? v[0] : v;
  };
  return packFiltersSchema.parse({
    category: pick("category") || null,
    engine: pick("engine") || null,
    format: pick("format") || null,
    loopable: pick("loop") === "1",
    hire: pick("hire") === "1",
    sort: pick("sort") || "latest",
    q: pick("q") ?? "",
  });
}

/** Query string for a filter state (drops defaults), for links and forms. */
export function packFilterQuery(f: Partial<PackFilters>): string {
  const p = new URLSearchParams();
  if (f.category) p.set("category", f.category);
  if (f.engine) p.set("engine", f.engine);
  if (f.format) p.set("format", f.format);
  if (f.loopable) p.set("loop", "1");
  if (f.hire) p.set("hire", "1");
  if (f.sort && f.sort !== "latest") p.set("sort", f.sort);
  if (f.q) p.set("q", f.q);
  const s = p.toString();
  return s ? `?${s}` : "";
}

export function filterPacks<T extends PackSummary & { creatorOpenToWork?: boolean }>(packs: T[], f: PackFilters): T[] {
  const q = f.q.toLowerCase();
  const out = packs.filter(
    (p) =>
      (!f.category || p.category === f.category) &&
      (!f.engine || p.deliverables.some((d) => d.target === f.engine)) &&
      (!f.format || p.fileFormats.includes(f.format)) &&
      (!f.loopable || p.loopable === true) &&
      (!f.hire || p.creatorOpenToWork === true) &&
      (!q ||
        p.title.toLowerCase().includes(q) ||
        p.summary.toLowerCase().includes(q) ||
        p.creator.displayName.toLowerCase().includes(q) ||
        p.creator.username.includes(q)),
  );
  return out.sort((a, b) => (f.sort === "title" ? a.title.localeCompare(b.title) : b.createdAt.localeCompare(a.createdAt)));
}

/** "WAV · 48 kHz / 24-bit · 64 files" style facts, as described by the creator. */
export function packFormatFacts(p: Pick<PackSummary, "fileFormats" | "sampleRateHz" | "bitDepth" | "fileCount" | "loopable" | "ucsNamed">): string[] {
  const facts: string[] = [];
  if (p.fileFormats.length) facts.push(p.fileFormats.map((f) => f.toUpperCase()).join(" / "));
  if (p.sampleRateHz || p.bitDepth) {
    facts.push([p.sampleRateHz ? `${p.sampleRateHz / 1000} kHz` : null, p.bitDepth ? `${p.bitDepth}-bit` : null].filter(Boolean).join(" / "));
  }
  if (p.fileCount) facts.push(`${p.fileCount.toLocaleString("en-US")} ${p.fileCount === 1 ? "file" : "files"}`);
  if (p.loopable) facts.push("Loopable");
  if (p.ucsNamed) facts.push("UCS names");
  return facts;
}
