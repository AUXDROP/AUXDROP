import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { SEED_CREATORS, SEED_PROJECTS } from "@/lib/seed/data";
import { getSeedExploreProjects } from "@/lib/seed/to-explore";
import { validateAudioFile } from "@/lib/validation/audio";
import { PROJECT_CATEGORIES } from "@/lib/types";

const root = path.resolve(import.meta.dirname, "../../..");

describe("seed data", () => {
  it("has unique ids and slugs and valid creators", () => {
    expect(new Set(SEED_PROJECTS.map((p) => p.id)).size).toBe(SEED_PROJECTS.length);
    expect(new Set(SEED_PROJECTS.map((p) => p.slug)).size).toBe(SEED_PROJECTS.length);
    const creatorIds = new Set(SEED_CREATORS.map((c) => c.id));
    for (const p of SEED_PROJECTS) expect(creatorIds.has(p.creatorId)).toBe(true);
  });

  it("covers every Explore category", () => {
    for (const c of PROJECT_CATEGORIES) expect(SEED_PROJECTS.some((p) => p.category === c)).toBe(true);
  });

  it("references audio and artwork files that exist and pass upload guardrails", () => {
    for (const p of getSeedExploreProjects()) {
      expect(existsSync(path.join(root, "public", p.coverImageUrl))).toBe(true);
      for (const a of p.audio) {
        const file = path.join(root, "public", a.url);
        expect(existsSync(file), a.url).toBe(true);
        const size = readFileSync(file).byteLength;
        expect(validateAudioFile({ name: a.url, type: a.mimeType, size, durationSeconds: a.durationSeconds })).toEqual({
          ok: true,
        });
      }
    }
  });

  it("supabase/seed.sql contains every seed project (regenerate with npm run seed:assets)", () => {
    const sql = readFileSync(path.join(root, "supabase/seed.sql"), "utf8");
    for (const p of SEED_PROJECTS) expect(sql).toContain(`'${p.slug}'`);
    for (const c of SEED_CREATORS) expect(sql).toContain(`'${c.username}'`);
  });
});
