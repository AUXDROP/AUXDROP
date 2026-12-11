/**
 * Pack listing rules (Stage 3), independent of the backend. A pack groups
 * 1-12 of the creator's own published projects as previews and links out to
 * the creator's own store. AUXDROP hosts no pack files and takes no payment.
 * The database repeats every rule (save_pack(), RLS, triggers, CHECKs).
 */
import { randomBytes, randomUUID } from "node:crypto";
import { fieldErrors } from "../auth/schemas";
import { slugify } from "../validation/project";
import { savePackSchema, type PackInput } from "../validation/pack";
import type { Result } from "../publish/service";

export interface PackRowPayload {
  id: string;
  slug: string;
  title: string;
  summary: string;
  description: string;
  category: string;
  cover_image_path: string;
  store_url: string | null;
  price_label: string | null;
  license_type: string;
  license_notes: string;
  rights_confirmed: boolean;
  ai_disclosure: string;
  file_count: number | null;
  file_formats: string[];
  sample_rate_hz: number | null;
  bit_depth: number | null;
  loopable: boolean | null;
  ucs_named: boolean;
  /** Preview project ids in order. */
  items: string[];
  deliverables: { target: string; engine_version: string; includes: string; tested_on: string; attested: boolean }[];
}

export interface PackBackend {
  userId: string;
  /** App-level limiter (10 new packs/hour, like the DB trigger). */
  checkRateLimit(): boolean;
  /** Which of these ids are the caller's own published projects (with cover paths). */
  ownPublishedProjects(ids: string[]): Promise<{ id: string; coverImagePath: string }[]>;
  /** The caller's pack by id (null if missing or someone else's). */
  findOwnPack(id: string): Promise<{ id: string; slug: string } | null>;
  slugTaken(slug: string): Promise<boolean>;
  savePack(row: PackRowPayload, isNew: boolean): Promise<Result<{ slug: string }>>;
  deletePack(id: string): Promise<Result<object>>;
}

export function toPackRow(id: string, slug: string, coverPath: string, p: PackInput): PackRowPayload {
  return {
    id,
    slug,
    title: p.title,
    summary: p.summary,
    description: p.description,
    category: p.category,
    cover_image_path: coverPath,
    store_url: p.storeUrl,
    price_label: p.priceLabel,
    license_type: p.licenseType,
    license_notes: p.licenseNotes,
    rights_confirmed: p.rightsConfirmed,
    ai_disclosure: p.aiDisclosure,
    file_count: p.fileCount,
    file_formats: p.fileFormats,
    sample_rate_hz: p.sampleRateHz,
    bit_depth: p.bitDepth,
    loopable: p.loopable,
    ucs_named: p.ucsNamed,
    items: p.itemIds,
    deliverables: p.deliverables.map((d) => ({
      target: d.target,
      engine_version: d.engineVersion,
      includes: d.includes,
      tested_on: d.testedOn,
      attested: d.attested,
    })),
  };
}

export async function savePack(backend: PackBackend, raw: unknown): Promise<Result<{ slug: string }>> {
  const parsed = savePackSchema.safeParse(raw);
  if (!parsed.success) {
    const fe = fieldErrors(parsed.error);
    return { ok: false, error: Object.values(fe)[0] ?? "Check the form.", fieldErrors: fe };
  }
  const { packId, pack } = parsed.data;

  const own = await backend.ownPublishedProjects(pack.itemIds);
  const ownIds = new Set(own.map((o) => o.id));
  if (pack.itemIds.some((id) => !ownIds.has(id))) {
    return { ok: false, error: "Previews must be your own published projects.", fieldErrors: { itemIds: "Pick from your projects" } };
  }
  // The cover is the first preview's artwork (already verified when it was published).
  const coverPath = own.find((o) => o.id === pack.itemIds[0])!.coverImagePath;

  if (packId) {
    const existing = await backend.findOwnPack(packId);
    if (!existing) return { ok: false, error: "Pack not found." };
    return backend.savePack(toPackRow(existing.id, existing.slug, coverPath, pack), false);
  }

  if (!backend.checkRateLimit()) return { ok: false, error: "You've hit the hourly limit for new packs. Try again later." };
  let slug = slugify(pack.title);
  if (await backend.slugTaken(slug)) slug = slugify(pack.title, randomBytes(3).toString("hex"));
  return backend.savePack(toPackRow(randomUUID(), slug, coverPath, pack), true);
}

export async function deletePack(backend: PackBackend, id: unknown): Promise<Result<object>> {
  if (typeof id !== "string" || !/^[0-9a-f-]{36}$/i.test(id)) return { ok: false, error: "Pack not found." };
  const existing = await backend.findOwnPack(id);
  if (!existing) return { ok: false, error: "Pack not found." };
  return backend.deletePack(id);
}

/** Maps Postgres errors from save_pack() onto messages a creator can act on. */
export function friendlyPackError(message: string | undefined): string {
  const m = message ?? "";
  if (/Rate limit/i.test(m)) return "You've hit the hourly limit for new packs. Try again later.";
  if (/packs_slug_key|duplicate key/i.test(m)) return "A pack with that title already exists. Try a different title.";
  if (/published projects/i.test(m)) return "Previews must be your own published projects.";
  if (/future/i.test(m)) return "Tested dates can't be in the future.";
  if (/row-level security|own packs|own images/i.test(m)) return "You can only edit your own packs.";
  if (/check constraint/i.test(m)) return "Some pack details are out of range. Check the form and try again.";
  return "Saving the pack failed. Please try again.";
}
