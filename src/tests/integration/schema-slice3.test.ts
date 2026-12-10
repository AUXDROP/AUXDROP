/**
 * Slice 3 database rules: challenge entries, portfolio promotion, profile
 * guards, fuzzy search, creator directory, and the rls_auto_enable revoke.
 * Runs only when TEST_DATABASE_URL is set (npm run test:db).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Client } from "pg";
import { randomUUID } from "node:crypto";

const url = process.env.TEST_DATABASE_URL;
const NIGHTSHIFT = "00000000-0000-4000-a000-000000000001";
const LENA = "00000000-0000-4000-a000-000000000002";
const MIRA = "00000000-0000-4000-a000-000000000005";
const FLIP = "00000000-0000-4000-8000-000000000001"; // open
const STING = "00000000-0000-4000-8000-000000000003"; // upcoming
const NIGHT_DRIVE = "00000000-0000-4000-8000-000000000004"; // closed
const NIGHTSHIFT_ENTRY = "00000000-0000-4000-9000-000000000001"; // in FLIP
const LENA_CLOSED_ENTRY = "00000000-0000-4000-9000-000000000005"; // in NIGHT_DRIVE

describe.skipIf(!url)("slice 3: challenges, promotion, profiles, search", () => {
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

  const entry = (uid: string, challenge = FLIP, extra: Record<string, unknown> = {}) => ({
    challenge_id: challenge,
    creator_id: uid,
    title: "Mira's Flip",
    ai_disclosure: "Human-Performed",
    audio_storage_path: `${challenge}/${uid}/abcd-flip.wav`,
    mime_type: "audio/wav",
    file_size_bytes: 12345,
    duration_seconds: 42,
    audio_label: "Final Mix",
    ...extra,
  });
  const insertEntry = (e: Record<string, unknown>) => {
    const cols = Object.keys(e);
    return db.query(
      `insert into challenge_submissions (${cols.join(", ")}) values (${cols.map((_, i) => `$${i + 1}`).join(", ")}) returning *`,
      Object.values(e),
    );
  };
  const promote = (submissionId: string, uid: string, extra: Record<string, unknown> = {}) => {
    const id = randomUUID();
    return db.query("select promote_challenge_entry($1::jsonb) as r", [
      JSON.stringify({
        submission_id: submissionId,
        id,
        slug: `promoted-${id.slice(0, 8)}`,
        title: "Rhodes in the Rain",
        category: "game_music",
        genres: ["lo-fi"],
        cover_image_path: `${uid}/${id}-cover.png`,
        credits: [{ credited_name: "Lena Ortiz", role_label: "Mix", credited_username: "lena.mixes" }],
        ...extra,
      }),
    ]);
  };

  beforeAll(async () => {
    db = new Client({ connectionString: url });
    await db.connect();
  });
  afterAll(async () => db?.end());

  it("revokes public execute on public.rls_auto_enable()", async () => {
    const { rows } = await db.query(
      `select has_function_privilege('anon', 'public.rls_auto_enable()', 'execute') as anon,
              has_function_privilege('authenticated', 'public.rls_auto_enable()', 'execute') as auth`,
    );
    expect(rows[0]).toEqual({ anon: false, auth: false });
  });

  describe("challenge entries", () => {
    it("accepts an entry in an open challenge and stores format, size, and label", async () => {
      await as(MIRA, async () => {
        const { rows } = await insertEntry(entry(MIRA, FLIP, { created_at: "2020-01-01", promoted_project_id: null }));
        expect(rows[0]).toMatchObject({ mime_type: "audio/wav", file_size_bytes: "12345", audio_label: "Final Mix", promoted_project_id: null });
        expect(new Date(rows[0].created_at).getFullYear()).toBeGreaterThan(2025); // can't backdate to dodge the hourly limit
      });
    });

    it("rejects upcoming and closed challenges, foreign paths, and a second entry", async () => {
      for (const [e, pattern] of [
        [entry(MIRA, STING), /row-level security/],
        [entry(MIRA, NIGHT_DRIVE), /row-level security/],
        [entry(MIRA, FLIP, { audio_storage_path: `${FLIP}/${LENA}/x.wav` }), /row-level security/],
        [entry(MIRA, FLIP, { creator_id: LENA, audio_storage_path: `${FLIP}/${LENA}/x.wav` }), /row-level security/],
        [entry(MIRA, FLIP, { mime_type: "audio/ogg" }), /check constraint/],
        [entry(MIRA, FLIP, { duration_seconds: 601 }), /check constraint/],
      ] as const) {
        await as(MIRA, async () => {
          await expect(insertEntry(e)).rejects.toThrow(pattern);
        });
      }
      await as(NIGHTSHIFT, async () => {
        await expect(insertEntry(entry(NIGHTSHIFT))).rejects.toThrow(/duplicate key/);
      });
    });

    it("lets creators edit text but not swap audio, challenge, or file facts", async () => {
      await as(NIGHTSHIFT, async () => {
        await db.query(
          `update challenge_submissions set title = 'Renamed', audio_storage_path = 'x/y/z.mp3', challenge_id = $2,
             duration_seconds = 1, mime_type = 'audio/flac', audio_label = 'Alt Mix' where id = $1`,
          [NIGHTSHIFT_ENTRY, NIGHT_DRIVE],
        );
        const { rows } = await db.query("select * from challenge_submissions where id = $1", [NIGHTSHIFT_ENTRY]);
        expect(rows[0]).toMatchObject({
          title: "Renamed",
          audio_label: "Alt Mix",
          audio_storage_path: "/seed/challenge/entry-0001.mp3",
          challenge_id: FLIP,
          duration_seconds: 9,
          mime_type: "audio/mpeg",
        });
      });
    });

    it("withdraws open entries only", async () => {
      await as(NIGHTSHIFT, async () => {
        expect((await db.query("delete from challenge_submissions where id = $1", [NIGHTSHIFT_ENTRY])).rowCount).toBe(1);
      });
      await as(LENA, async () => {
        expect((await db.query("delete from challenge_submissions where id = $1", [LENA_CLOSED_ENTRY])).rowCount).toBe(0);
      });
      await as(MIRA, async () => {
        expect((await db.query("delete from challenge_submissions where id = $1", [NIGHTSHIFT_ENTRY])).rowCount).toBe(0);
      });
    });
  });

  describe("promote_challenge_entry()", () => {
    it("creates a project that reuses the entry's challenge-audio file and AI disclosure", async () => {
      await as(NIGHTSHIFT, async () => {
        const { rows } = await promote(NIGHTSHIFT_ENTRY, NIGHTSHIFT, { ai_disclosure: "AI-Generated" });
        const projectId = rows[0].r.id;
        const p = await db.query("select ai_disclosure, source_challenge_submission_id, creator_id from projects where id = $1", [projectId]);
        expect(p.rows[0]).toEqual({ ai_disclosure: "Human-Performed", source_challenge_submission_id: NIGHTSHIFT_ENTRY, creator_id: NIGHTSHIFT });
        const a = await db.query("select bucket, storage_path, variant, label, duration_seconds from audio_media where project_id = $1", [projectId]);
        expect(a.rows).toEqual([
          { bucket: "challenge-audio", storage_path: "/seed/challenge/entry-0001.mp3", variant: "primary", label: "Challenge Entry", duration_seconds: 9 },
        ]);
        const c = await db.query("select credited_profile_id from project_credits where project_id = $1", [projectId]);
        expect(c.rows[0].credited_profile_id).toBe(LENA);
        const s = await db.query("select promoted_project_id from challenge_submissions where id = $1", [NIGHTSHIFT_ENTRY]);
        expect(s.rows[0].promoted_project_id).toBe(projectId);

        // Once only; can't be detached or withdrawn afterwards.
        await db.query("savepoint s1");
        await expect(promote(NIGHTSHIFT_ENTRY, NIGHTSHIFT)).rejects.toThrow(/already in your portfolio/);
        await db.query("rollback to savepoint s1");
        await db.query("update challenge_submissions set promoted_project_id = null where id = $1", [NIGHTSHIFT_ENTRY]);
        expect((await db.query("select promoted_project_id from challenge_submissions where id = $1", [NIGHTSHIFT_ENTRY])).rows[0].promoted_project_id).toBe(projectId);
        expect((await db.query("delete from challenge_submissions where id = $1", [NIGHTSHIFT_ENTRY])).rowCount).toBe(0);

        // Deleting the project releases the link (FK set null passes the guard).
        await db.query("delete from projects where id = $1", [projectId]);
        expect((await db.query("select promoted_project_id from challenge_submissions where id = $1", [NIGHTSHIFT_ENTRY])).rows[0].promoted_project_id).toBeNull();
      });
    });

    it("works for closed challenges but not for other people's entries", async () => {
      await as(LENA, async () => {
        const { rows } = await promote(LENA_CLOSED_ENTRY, LENA);
        expect(rows[0].r.slug).toMatch(/^promoted-/);
      });
      await as(MIRA, async () => {
        await expect(promote(NIGHTSHIFT_ENTRY, MIRA)).rejects.toThrow(/Entry not found/);
      });
      await as(null, async () => {
        await expect(promote(NIGHTSHIFT_ENTRY, NIGHTSHIFT)).rejects.toThrow(/permission denied/);
      });
    });

    it("refuses when the challenge disallows promotion", async () => {
      await db.query("begin");
      try {
        await db.query("update challenges set allow_portfolio_promotion = false where id = $1", [FLIP]);
        await db.query("set local role authenticated");
        await db.query("select set_config('request.jwt.claim.sub', $1, true)", [NIGHTSHIFT]);
        await expect(promote(NIGHTSHIFT_ENTRY, NIGHTSHIFT)).rejects.toThrow(/does not allow portfolio promotion/);
      } finally {
        await db.query("rollback");
      }
    });

    it("blocks attaching someone else's challenge audio to your own project", async () => {
      await as(MIRA, async () => {
        const id = randomUUID();
        await db.query(
          `insert into projects (id, creator_id, slug, title, category, ai_disclosure, cover_image_path)
           values ($1, $2, $3, 'Mine', 'game_music', 'Human-Performed', $4)`,
          [id, MIRA, `mine-${id.slice(0, 8)}`, `${MIRA}/${id}-c.png`],
        );
        await expect(
          db.query(
            `insert into audio_media (project_id, bucket, storage_path, mime_type, file_size_bytes, duration_seconds)
             values ($1, 'challenge-audio', '/seed/challenge/entry-0001.mp3', 'audio/mpeg', 0, 9)`,
            [id],
          ),
        ).rejects.toThrow(/row-level security/);
      });
    });
  });

  describe("profiles", () => {
    it("lets owners edit their profile but not their username, and keeps images in their folder", async () => {
      await as(MIRA, async () => {
        await db.query(
          `update profiles set username = 'stolen', display_name = 'Mira V', bio = 'New bio', location = 'Paris',
             roles = '{vocalist,producer}', avatar_url = $2, banner_url = $3,
             external_links = '[{"label":"Site","url":"https://mira.example"}]' where id = $1`,
          [MIRA, `${MIRA}/profile-avatar-1-a.png`, `${MIRA}/profile-banner-1-b.png`],
        );
        const { rows } = await db.query("select username, display_name, location, avatar_url from profiles where id = $1", [MIRA]);
        expect(rows[0]).toEqual({ username: "mira.vox", display_name: "Mira V", location: "Paris", avatar_url: `${MIRA}/profile-avatar-1-a.png` });
        await expect(db.query("update profiles set avatar_url = $2 where id = $1", [MIRA, `${LENA}/x.png`])).rejects.toThrow(/profiles_media_paths/);
      });
      await as(MIRA, async () => {
        expect((await db.query("update profiles set bio = 'hijack' where id = $1", [LENA])).rowCount).toBe(0);
      });
    });
  });

  describe("search + directory", () => {
    const search = (q: string) =>
      db.query(
        `select s.kind, coalesce(p.slug, c.username) as key, s.score from search_catalog($1) s
         left join projects p on p.id = s.id left join profiles c on c.id = s.id`,
        [q],
      );

    it("search_catalog is typo-tolerant across creators and projects (anon)", async () => {
      await as(null, async () => {
        const { rows } = await search("nightshfit");
        expect(rows[0]).toMatchObject({ kind: "creator", key: "nightshift" });
        expect(rows.filter((r) => r.kind === "project").map((r) => r.key)).toEqual(expect.arrayContaining(["after-hours-tape", "neon-runner"]));
        const destruction = await search("destruction");
        expect(destruction.rows[0]).toMatchObject({ kind: "project", key: "concrete-bloom" });
        expect(destruction.rows.map((r) => r.key)).not.toContain("drift-ambience-study");
        expect((await search("a")).rows).toHaveLength(0);
        expect((await search("composer")).rows.filter((r) => r.kind === "creator").map((r) => r.key)).toEqual(
          expect.arrayContaining(["arcscore", "nightshift"]),
        );
      });
    });

    it("creator_directory filters by role and location, sorts by projects or newest", async () => {
      await as(null, async () => {
        const dir = (role: string | null, loc: string | null, sort = "projects") =>
          db.query("select username, project_count from creator_directory($1, $2, 48, 0, $3)", [role, loc, sort]);
        expect((await dir("composer", null)).rows.map((r) => r.username).sort()).toEqual(["arcscore", "nightshift"]);
        expect((await dir(null, "tx")).rows.map((r) => r.username)).toEqual(["lena.mixes"]);
        const top = (await dir(null, null)).rows;
        expect(Number(top[0].project_count)).toBeGreaterThanOrEqual(Number(top.at(-1).project_count));
        expect((await dir(null, null, "newest")).rows).toHaveLength(6);
      });
    });
  });
});
