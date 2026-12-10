/**
 * Stage 2 (migration 20261212000000_stem_mixer): 'stem' audio rows, layer
 * order, 120 s cap, project-audio only, one primary/A/B per project, and
 * publish_project() stem-set checks.
 * Runs only when TEST_DATABASE_URL is set (npm run test:db).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Client } from "pg";
import { randomUUID } from "node:crypto";

const url = process.env.TEST_DATABASE_URL;
const NIGHTSHIFT = "00000000-0000-4000-a000-000000000001";
const NEON_RUNNER = "00000000-0000-4000-b000-000000000007";

describe.skipIf(!url)("stage 2: stem schema", () => {
  let db: Client;

  async function as<T>(uid: string | null, fn: () => Promise<T>): Promise<T> {
    await db.query("begin");
    try {
      await db.query(`set local role ${uid ? "authenticated" : "anon"}`);
      await db.query("select set_config('request.jwt.claim.sub', $1, true)", [uid ?? ""]);
      return await fn();
    } finally {
      await db.query("rollback");
    }
  }

  function audio(uid: string, id: string, variant: string, extra: Record<string, unknown> = {}) {
    return {
      variant,
      label: variant === "stem" ? "Layer" : "Mix",
      storage_path: `${uid}/${id}/${variant}-${randomUUID().slice(0, 6)}.wav`,
      mime_type: "audio/wav",
      file_size_bytes: 1000,
      duration_seconds: 8,
      ...extra,
    };
  }
  function payload(uid: string, stems: Record<string, unknown>[] | number, withPrimary = true) {
    const id = randomUUID();
    const stemRows =
      typeof stems === "number" ? Array.from({ length: stems }, (_, i) => audio(uid, id, "stem", { sort_order: i })) : stems.map((s) => ({ ...audio(uid, id, "stem"), ...s }));
    return {
      id,
      slug: `stems-${id.slice(0, 8)}`,
      title: "Chase Layers",
      category: "adaptive_music",
      ai_disclosure: "Human-Performed",
      cover_image_path: `${uid}/${id}-cover.png`,
      audio: [
        ...(withPrimary
          ? [audio(uid, id, "primary")]
          : [audio(uid, id, "comparison_a"), audio(uid, id, "comparison_b")]),
        ...stemRows,
      ],
    };
  }
  const publish = (p: unknown) => db.query("select publish_project($1::jsonb) as r", [JSON.stringify(p)]);

  beforeAll(async () => {
    db = new Client({ connectionString: url });
    await db.connect();
  });
  afterAll(async () => db?.end());

  it("publish_project stores a mix plus stems in layer order", async () => {
    await as(NIGHTSHIFT, async () => {
      const p = payload(NIGHTSHIFT, 4);
      await publish(p);
      const { rows } = await db.query(
        "select variant, sort_order, default_gain from audio_media where project_id = $1 order by variant, sort_order",
        [p.id],
      );
      expect(rows.map((r) => [r.variant, r.sort_order])).toEqual([
        ["primary", 0],
        ["stem", 0],
        ["stem", 1],
        ["stem", 2],
        ["stem", 3],
      ]);
    });
  });

  it("rejects one stem, stems without a main mix, more than six, duplicate order, and stems over 120 s", async () => {
    await as(NIGHTSHIFT, async () => {
      await db.query("savepoint s");
      await expect(publish(payload(NIGHTSHIFT, 1))).rejects.toThrow(/at least two stems/);
      await db.query("rollback to savepoint s");
      await expect(publish(payload(NIGHTSHIFT, 2, false))).rejects.toThrow(/main mix/);
      await db.query("rollback to savepoint s");
      await expect(publish(payload(NIGHTSHIFT, 7))).rejects.toThrow(/sort_order|check/);
      await db.query("rollback to savepoint s");
      await expect(publish(payload(NIGHTSHIFT, [{ sort_order: 0 }, { sort_order: 0 }]))).rejects.toThrow(/audio_media_stem_order|duplicate/);
      await db.query("rollback to savepoint s");
      await expect(publish(payload(NIGHTSHIFT, [{ sort_order: 0, duration_seconds: 121 }, { sort_order: 1 }]))).rejects.toThrow(/audio_media_stem_rules/);
      await db.query("rollback to savepoint s");
    });
  });

  it("still allows only one primary / A / B per project", async () => {
    await as(NIGHTSHIFT, async () => {
      const p = payload(NIGHTSHIFT, 0);
      p.audio.push(audio(NIGHTSHIFT, p.id, "primary"));
      await expect(publish(p)).rejects.toThrow(/audio_media_one_per_variant|duplicate/);
    });
  });

  it("stems can't point at challenge audio", async () => {
    await db.query("begin");
    try {
      await expect(
        db.query(
          `insert into audio_media (project_id, variant, label, storage_path, bucket, mime_type, file_size_bytes, duration_seconds, sort_order)
           values ($1, 'stem', 'X', 'c/u/x.wav', 'challenge-audio', 'audio/wav', 10, 8, 5)`,
          [NEON_RUNNER],
        ),
      ).rejects.toThrow(/audio_media_stem_rules/);
    } finally {
      await db.query("rollback");
    }
  });

  it("anyone can read the seed project's stems (public project)", async () => {
    await as(null, async () => {
      const { rows } = await db.query("select label from audio_media where project_id = $1 and variant = 'stem' order by sort_order", [NEON_RUNNER]);
      expect(rows.map((r) => r.label)).toEqual(["Pad", "Bass", "Drums", "Lead"]);
    });
  });
});
