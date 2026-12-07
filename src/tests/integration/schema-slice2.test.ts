/**
 * Slice 2 database rules: publish_project(), folder-scoped paths, protected
 * columns, sign-up username handling, upload quota, and link validation.
 * Runs only when TEST_DATABASE_URL is set (npm run test:db).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Client } from "pg";
import { randomUUID } from "node:crypto";

const url = process.env.TEST_DATABASE_URL;
const NIGHTSHIFT = "00000000-0000-4000-a000-000000000001";
const LENA = "00000000-0000-4000-a000-000000000002";

describe.skipIf(!url)("slice 2: auth + publish database rules", () => {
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
      slug: `test-${id.slice(0, 8)}`,
      title: "Night Drive",
      description: "desc",
      production_notes: "notes",
      daw: "Ableton Live 12",
      category: "beat_production",
      genres: ["lo-fi", "boom bap"],
      bpm: 92,
      ai_disclosure: "AI-Assisted",
      cover_image_path: `${uid}/${id}-cover.png`,
      external_links: [{ label: "Bandcamp", url: "https://x.bandcamp.com/t" }],
      audio: [
        { variant: "primary", label: "Main Mix", storage_path: `${uid}/${id}/primary-a.mp3`, mime_type: "audio/mpeg", file_size_bytes: 1000, duration_seconds: 120 },
      ],
      credits: [
        { credited_name: "Lena Ortiz", role_label: "Mix Engineer", credited_username: "lena.mixes" },
        { credited_name: "Sam", role_label: "Keys", credited_username: null },
      ],
      ...overrides,
    };
  }

  const publish = (p: unknown) => db.query("select publish_project($1::jsonb) as r", [JSON.stringify(p)]);

  beforeAll(async () => {
    db = new Client({ connectionString: url });
    await db.connect();
  });
  afterAll(async () => db?.end());

  it("publish_project creates the project, audio, and linked credits in one call", async () => {
    await as(NIGHTSHIFT, async () => {
      const p = payload(NIGHTSHIFT);
      const { rows } = await publish(p);
      expect(rows[0].r).toEqual({ id: p.id, slug: p.slug });
      const proj = await db.query("select daw, external_links, plays_count, genres from projects where id = $1", [p.id]);
      expect(proj.rows[0]).toMatchObject({ daw: "Ableton Live 12", plays_count: 0, genres: ["lo-fi", "boom bap"] });
      const credits = await db.query("select credited_name, credited_profile_id, sort_order from project_credits where project_id = $1 order by sort_order", [p.id]);
      expect(credits.rows).toEqual([
        { credited_name: "Lena Ortiz", credited_profile_id: LENA, sort_order: 0 },
        { credited_name: "Sam", credited_profile_id: null, sort_order: 1 },
      ]);
    });
  });

  it("publish_project rolls back when A/B is incomplete or audio is missing", async () => {
    await as(NIGHTSHIFT, async () => {
      const p = payload(NIGHTSHIFT);
      const onlyA = { ...p, audio: [{ ...p.audio[0], variant: "comparison_a", storage_path: `${NIGHTSHIFT}/${p.id}/comparison_a-x.mp3` }] };
      await expect(publish(onlyA)).rejects.toThrow(/both an A and a B/);
    });
    await as(NIGHTSHIFT, async () => {
      await expect(publish(payload(NIGHTSHIFT, { audio: [] }))).rejects.toThrow(/at least one audio/);
    });
  });

  it("anonymous callers cannot publish", async () => {
    await as(null, async () => {
      await expect(publish(payload(NIGHTSHIFT))).rejects.toThrow(/permission denied|Not signed in/);
    });
  });

  it("artwork and audio must live in the caller's own Storage folder", async () => {
    await as(LENA, async () => {
      await expect(publish(payload(LENA, { cover_image_path: `${NIGHTSHIFT}/stolen.png` }))).rejects.toThrow(/row-level security/);
    });
    await as(LENA, async () => {
      const p = payload(LENA);
      p.audio[0]!.storage_path = `${NIGHTSHIFT}/${p.id}/primary-stolen.mp3`;
      await expect(publish(p)).rejects.toThrow(/row-level security/);
    });
  });

  it("clients cannot forge plays, timestamps, or ownership", async () => {
    await as(NIGHTSHIFT, async () => {
      const p = payload(NIGHTSHIFT);
      await publish(p);
      await db.query("update projects set plays_count = 99999, created_at = '2000-01-01' where id = $1", [p.id]);
      const { rows } = await db.query("select plays_count, created_at > now() - interval '1 minute' as fresh from projects where id = $1", [p.id]);
      expect(rows[0]).toEqual({ plays_count: 0, fresh: true });
      const moved = await db.query("update projects set creator_id = $2 where id = $1", [p.id, LENA]).catch((e) => e);
      expect(moved instanceof Error ? moved.message : "updated").toMatch(/row-level security|updated/);
      const owner = await db.query("select creator_id from projects where id = $1", [p.id]);
      expect(owner.rows[0].creator_id).toBe(NIGHTSHIFT);
    });
  });

  it("only https external links are stored", async () => {
    await as(NIGHTSHIFT, async () => {
      await expect(publish(payload(NIGHTSHIFT, { external_links: [{ label: "x", url: "http://insecure.example" }] }))).rejects.toThrow(/external_links_valid/);
    });
    await as(NIGHTSHIFT, async () => {
      await expect(publish(payload(NIGHTSHIFT, { external_links: [{ label: "x", url: "javascript:alert(1)" }] }))).rejects.toThrow(/external_links_valid/);
    });
  });

  it("sign-up always creates a profile: invalid usernames are replaced and duplicates get a suffix", async () => {
    await db.query("begin");
    try {
      const dup = randomUUID();
      const bad = randomUUID();
      await db.query(
        `insert into auth.users (id, email, raw_user_meta_data) values
           ($1, 'dup@example.com', '{"username":"nightshift","display_name":"Copycat"}'),
           ($2, 'bad@example.com', '{"username":"Bad Name!"}')`,
        [dup, bad],
      );
      const { rows } = await db.query("select id, username, display_name from profiles where id = any($1::uuid[])", [[dup, bad]]);
      const byId = Object.fromEntries(rows.map((r) => [r.id, r]));
      expect(byId[dup]).toMatchObject({ username: "nightshift-1", display_name: "Copycat" });
      expect(byId[bad].username).toMatch(/^user[0-9a-f]{10}$/);
    } finally {
      await db.query("rollback");
    }
  });

  it("username_available is callable by anon and respects the format", async () => {
    await as(null, async () => {
      const { rows } = await db.query(
        "select username_available('nightshift') a, username_available('fresh.name') b, username_available('No') c",
      );
      expect(rows[0]).toEqual({ a: false, b: true, c: false });
    });
  });

  it("upload_log is folder-scoped and capped at 40 files per hour", async () => {
    await as(LENA, async () => {
      await expect(
        db.query("insert into upload_log (user_id, bucket, path) values ($1, 'project-audio', $2)", [LENA, `${NIGHTSHIFT}/x.mp3`]),
      ).rejects.toThrow(/row-level security/);
    });
    await expect(
      as(LENA, async () => {
        for (let i = 0; i < 41; i++) {
          await db.query("insert into upload_log (user_id, bucket, path) values ($1, 'project-audio', $2)", [LENA, `${LENA}/p/${i}.mp3`]);
        }
      }),
    ).rejects.toThrow(/Rate limit/);
  });

  it("data export includes upload history", async () => {
    await as(LENA, async () => {
      await db.query("insert into upload_log (user_id, bucket, path) values ($1, 'project-artwork', $2)", [LENA, `${LENA}/c.png`]);
      const { rows } = await db.query("select export_my_data() d");
      expect(rows[0].d.uploads).toHaveLength(1);
      expect(rows[0].d.account.id).toBe(LENA);
    });
  });

  it("anon cannot call export or delete", async () => {
    await as(null, async () => {
      await expect(db.query("select export_my_data()")).rejects.toThrow(/permission denied/);
    });
    await as(null, async () => {
      await expect(db.query("select delete_my_account()")).rejects.toThrow(/permission denied/);
    });
  });

  it("challenge entries must use the entrant's own folder", async () => {
    const { rows } = await db.query(
      `insert into challenges (slug, title, prompt, rules, starts_at, ends_at)
       values ($1, 'Open', 'p', 'r', now() - interval '1 day', now() + interval '1 day') returning id`,
      [`open-${randomUUID().slice(0, 8)}`],
    );
    const cid = rows[0].id as string;
    try {
      await as(LENA, async () => {
        await expect(
          db.query(
            `insert into challenge_submissions (challenge_id, creator_id, title, ai_disclosure, audio_storage_path, duration_seconds)
             values ($1, $2, 'Entry', 'Human-Performed', $3, 30)`,
            [cid, LENA, `${cid}/${NIGHTSHIFT}/x.mp3`],
          ),
        ).rejects.toThrow(/row-level security/);
      });
      await as(LENA, async () => {
        const ok = await db.query(
          `insert into challenge_submissions (challenge_id, creator_id, title, ai_disclosure, audio_storage_path, duration_seconds)
           values ($1, $2, 'Entry', 'Human-Performed', $3, 30)`,
          [cid, LENA, `${cid}/${LENA}/x.mp3`],
        );
        expect(ok.rowCount).toBe(1);
      });
    } finally {
      await db.query("delete from challenges where id = $1", [cid]);
    }
  });
});
