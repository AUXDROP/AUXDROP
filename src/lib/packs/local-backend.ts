/** In-memory PackBackend (local demo + tests). Mirrors save_pack() and the pack triggers. */
import { limiter } from "../rate-limit";
import { SEED_PACKS } from "../seed/data";
import { localStore, type LocalPack } from "../local/store";
import { latestTestDate } from "../validation/pack";
import type { EngineTarget, LicenseType, PackFileFormat, ProjectCategory, AiDisclosure } from "../types";
import type { PackBackend } from "./service";

export function createLocalPackBackend(userId: string): PackBackend {
  const s = localStore();
  return {
    userId,
    checkRateLimit: () => limiter("pack").check(`pack:${userId}`).allowed,
    async ownPublishedProjects(ids) {
      return ids
        .map((id) => s.projects.get(id))
        .filter((p): p is NonNullable<typeof p> => !!p && p.creatorId === userId)
        .map((p) => ({ id: p.id, coverImagePath: p.coverImagePath }));
    },
    async findOwnPack(id) {
      const p = s.packs.get(id);
      return p && p.creatorId === userId ? { id: p.id, slug: p.slug } : null;
    },
    async slugTaken(slug) {
      if (SEED_PACKS.some((p) => p.slug === slug)) return true;
      for (const p of s.packs.values()) if (p.slug === slug) return true;
      return false;
    },
    async savePack(row, isNew) {
      // Same checks as the database: items 1..12, own published projects, own cover,
      // custom license needs terms, labels need version + date (not future) + attestation.
      if (row.items.length < 1 || row.items.length > 12) return { ok: false, error: "A pack needs 1 to 12 preview projects." };
      if (row.items.some((id) => s.projects.get(id)?.creatorId !== userId)) {
        return { ok: false, error: "Previews must be your own published projects." };
      }
      if (!row.cover_image_path.startsWith(`${userId}/`) && !row.cover_image_path.startsWith("/seed/")) {
        return { ok: false, error: "You can only edit your own packs." };
      }
      if (!row.rights_confirmed) return { ok: false, error: "Confirm you own or can license every sound in this pack." };
      if (row.license_type === "custom" && row.license_notes.trim().length < 10) {
        return { ok: false, error: "Describe the custom terms (at least 10 characters)." };
      }
      if (row.deliverables.some((d) => !d.attested || !d.engine_version.trim() || d.tested_on > latestTestDate())) {
        return { ok: false, error: "Tested dates can't be in the future." };
      }
      const now = new Date().toISOString();
      const existing = s.packs.get(row.id);
      if (isNew) {
        if (existing || [...s.packs.values()].some((p) => p.slug === row.slug)) {
          return { ok: false, error: "A pack with that title already exists. Try a different title." };
        }
        const hourAgo = Date.now() - 3600_000;
        const recent = [...s.packs.values()].filter((p) => p.creatorId === userId && Date.parse(p.createdAt) > hourAgo).length;
        if (recent >= 10) return { ok: false, error: "You've hit the hourly limit for new packs. Try again later." };
      } else if (!existing || existing.creatorId !== userId) {
        return { ok: false, error: "You can only edit your own packs." };
      }
      const pack: LocalPack = {
        id: row.id,
        creatorId: userId,
        slug: existing?.slug ?? row.slug,
        title: row.title,
        summary: row.summary,
        description: row.description,
        category: row.category as ProjectCategory,
        coverImagePath: row.cover_image_path,
        storeUrl: row.store_url,
        priceLabel: row.price_label,
        licenseType: row.license_type as LicenseType,
        licenseNotes: row.license_notes,
        aiDisclosure: row.ai_disclosure as AiDisclosure,
        fileCount: row.file_count,
        fileFormats: row.file_formats as PackFileFormat[],
        sampleRateHz: row.sample_rate_hz,
        bitDepth: row.bit_depth,
        loopable: row.loopable,
        ucsNamed: row.ucs_named,
        itemIds: row.items,
        deliverables: row.deliverables.map((d, i) => ({
          id: `${row.id}:label${i}`,
          target: d.target as EngineTarget,
          engineVersion: d.engine_version.trim(),
          includes: d.includes,
          testedOn: d.tested_on,
        })),
        createdAt: existing?.createdAt ?? now,
        updatedAt: now,
      };
      s.packs.set(pack.id, pack);
      return { ok: true, slug: pack.slug };
    },
    async deletePack(id) {
      const p = s.packs.get(id);
      if (!p || p.creatorId !== userId) return { ok: false, error: "Pack not found." };
      s.packs.delete(id);
      return { ok: true };
    },
  };
}
