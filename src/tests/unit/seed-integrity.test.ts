import { describe, expect, it } from "vitest";
import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import {
  SEED_CHALLENGES,
  SEED_CHALLENGE_ENTRIES,
  SEED_CREATORS,
  SEED_PROJECTS,
  seedChallengeCoverPath,
  seedEntryAudioPath,
} from "@/lib/seed/data";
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

  it("has open, upcoming, and closed challenges with valid entries (one per creator per challenge)", () => {
    const now = Date.now();
    const day = 86400e3;
    const states = SEED_CHALLENGES.map((c) => (c.startsInDays * day > 0 ? "upcoming" : c.endsInDays * day < 0 ? "closed" : "open"));
    expect(new Set(states)).toEqual(new Set(["open", "upcoming", "closed"]));
    expect(now).toBeGreaterThan(0);
    const challengeIds = new Set(SEED_CHALLENGES.map((c) => c.id));
    const creatorIds = new Set(SEED_CREATORS.map((c) => c.id));
    const pairs = new Set<string>();
    for (const e of SEED_CHALLENGE_ENTRIES) {
      expect(challengeIds.has(e.challengeId)).toBe(true);
      expect(creatorIds.has(e.creatorId)).toBe(true);
      pairs.add(`${e.challengeId}:${e.creatorId}`);
      const file = path.join(root, "public", seedEntryAudioPath(e));
      expect(existsSync(file), file).toBe(true);
      const size = readFileSync(file).byteLength;
      expect(validateAudioFile({ name: file, type: "audio/mpeg", size, durationSeconds: e.durationSeconds })).toEqual({ ok: true });
    }
    expect(pairs.size).toBe(SEED_CHALLENGE_ENTRIES.length);
    for (const c of SEED_CHALLENGES) expect(existsSync(path.join(root, "public", seedChallengeCoverPath(c)))).toBe(true);
  });

  it("supabase/seed.sql contains every seed challenge and entry", () => {
    const sql = readFileSync(path.join(root, "supabase/seed.sql"), "utf8");
    for (const c of SEED_CHALLENGES) expect(sql).toContain(`'${c.slug}'`);
    for (const e of SEED_CHALLENGE_ENTRIES) expect(sql).toContain(`'${e.id}'`);
  });
});
