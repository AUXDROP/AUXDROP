/**
 * Stage 1 (migration 20261211000000_game_audio_reframe): game-audio
 * categories, project game credit + technical columns, new roles, open to
 * work, publish_project(), search_catalog(), and creator_directory().
 * Runs only when TEST_DATABASE_URL is set (npm run test:db).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Client } from "pg";
import { randomUUID } from "node:crypto";

const url = process.env.TEST_DATABASE_URL;
const NIGHTSHIFT = "00000000-0000-4000-a000-000000000001";
const LENA = "00000000-0000-4000-a000-000000000002";

describe.skipIf(!url)("stage 1: game-audio schema", () => {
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

  function payload(uid: string, overrides: Record<string, unknown> = {}) {
    const id = randomUUID();
    return {
      id,
      slug: `game-${id.slice(0, 8)}`,
      title: "Reactor Alarms",
      category: "ui_audio",
      ai_disclosure: "Human-Performed",
      cover_image_path: `${uid}/${id}-cover.png`,
      audio: [
        { variant: "primary", label: "Reel", storage_path: `${uid}/${id}/primary-a.wav`, mime_type: "audio/wav", file_size_bytes: 1000, duration_seconds: 12 },
      ],
      game_title: "Reactor Nine",
      studio_name: "Northwall Interactive",
      game_url: "https://store.example/reactor-nine",
      tools_used: ["FMOD Studio", "Unity"],
      loopable: false,
      sample_rate_hz: 48000,
      bit_depth: 24,
      channel_layout: "mono",
      ...overrides,
    };
  }
  const publish = (p: unknown) => db.query("select publish_project($1::jsonb) as r", [JSON.stringify(p)]);

  beforeAll(async () => {
    db = new Client({ connectionString: url });
    await db.connect();
  });
  afterAll(async () => db?.end());

  it("publish_project stores the game credit and technical specs", async () => {
    await as(NIGHTSHIFT, async () => {
      const p = payload(NIGHTSHIFT);
      await publish(p);
      const { rows } = await db.query(
        "select category, game_title, studio_name, game_url, tools_used, loopable, sample_rate_hz, bit_depth, channel_layout from projects where id = $1",
        [p.id],
      );
      expect(rows[0]).toEqual({
        category: "ui_audio",
        game_title: "Reactor Nine",
        studio_name: "Northwall Interactive",
        game_url: "https://store.example/reactor-nine",
        tools_used: ["FMOD Studio", "Unity"],
        loopable: false,
        sample_rate_hz: 48000,
        bit_depth: 24,
        channel_layout: "mono",
      });
    });
  });

  it("leaves the new fields empty when they are not sent", async () => {
    await as(NIGHTSHIFT, async () => {
      const p = payload(NIGHTSHIFT);
      for (const k of ["game_title", "studio_name", "game_url", "tools_used", "loopable", "sample_rate_hz", "bit_depth", "channel_layout"]) {
        delete (p as Record<string, unknown>)[k];
      }
      await publish(p);
      const { rows } = await db.query("select game_title, tools_used, loopable, sample_rate_hz from projects where id = $1", [p.id]);
      expect(rows[0]).toEqual({ game_title: null, tools_used: [], loopable: null, sample_rate_hz: null });
    });
  });

  it("rejects the old music categories and out-of-range specs", async () => {
    for (const bad of [
      { category: "beat_production" },
      { category: "vocals" },
      { game_url: "http://insecure.example" },
      { sample_rate_hz: 12345 },
      { bit_depth: 8 },
      { channel_layout: "9.1" },
      { tools_used: Array.from({ length: 9 }, (_, i) => `Tool ${i}`) },
    ]) {
      await expect(as(NIGHTSHIFT, () => publish(payload(NIGHTSHIFT, bad)))).rejects.toThrow(/check constraint/);
    }
  });

  it("challenges use the same categories, defaulting to sfx", async () => {
    const { rows } = await db.query("select column_default from information_schema.columns where table_name = 'challenges' and column_name = 'category'");
    expect(rows[0].column_default).toMatch(/'sfx'/);
    const seeded = await db.query("select distinct category from challenges");
    for (const r of seeded.rows) expect(["sfx", "ui_audio", "ambience", "foley", "game_music", "adaptive_music", "implementation"]).toContain(r.category);
  });

  it("profiles accept the game-audio roles and owners can set open_to_work", async () => {
    await as(LENA, async () => {
      await db.query("update profiles set roles = array['audio_implementer','foley_artist','dialogue_editor'], open_to_work = true where id = $1", [LENA]);
      const { rows } = await db.query("select roles, open_to_work from profiles where id = $1", [LENA]);
      expect(rows[0]).toEqual({ roles: ["audio_implementer", "foley_artist", "dialogue_editor"], open_to_work: true });
    });
    await expect(
      as(LENA, () => db.query("update profiles set roles = array['ceo'] where id = $1", [LENA])),
    ).rejects.toThrow(/check constraint/);
  });

  it("creator_directory filters to creators open to work (anon)", async () => {
    await as(null, async () => {
      const dir = (open: boolean, role: string | null = null) =>
        db.query("select username, open_to_work from creator_directory($1, null, 48, 0, 'projects', $2)", [role, open]);
      const open = (await dir(true)).rows;
      expect(open.length).toBeGreaterThan(0);
      expect(open.every((r) => r.open_to_work)).toBe(true);
      expect(open.map((r) => r.username)).toContain("lena.mixes");
      expect(open.map((r) => r.username)).not.toContain("arcscore");
      expect((await dir(false)).rows).toHaveLength(6);
      expect((await dir(true, "foley_artist")).rows.map((r) => r.username)).toEqual(["keysforhire"]);
    });
  });

  it("search_catalog matches game titles, studios, and tools (anon)", async () => {
    await as(null, async () => {
      const search = (q: string) =>
        db.query("select p.slug from search_catalog($1) s join projects p on p.id = s.id where s.kind = 'project' order by s.score desc", [q]);
      expect((await search("midnight caf")).rows[0]?.slug).toBe("after-hours-tape");
      expect((await search("northwall")).rows.map((r) => r.slug)).toContain("glass-district-before-after");
      expect((await search("fmod")).rows.map((r) => r.slug)).toContain("glass-district-before-after");
    });
  });
});
