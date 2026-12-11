/**
 * Verifies the Supabase migration against real Postgres: constraints, RLS,
 * rate limits, data export, and account deletion.
 *
 * Runs only when TEST_DATABASE_URL is set (scripts/verify-db.sh sets it after
 * applying a Supabase stub + all migrations + seed.sql to a throwaway DB).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Client } from "pg";
import { randomUUID } from "node:crypto";

const url = process.env.TEST_DATABASE_URL;
const NIGHTSHIFT = "00000000-0000-4000-a000-000000000001";
const LENA = "00000000-0000-4000-a000-000000000002";

describe.skipIf(!url)("database schema + RLS", () => {
  let db: Client;

  /** Runs fn inside a transaction as the given user (or anon), then rolls back. */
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

  beforeAll(async () => {
    db = new Client({ connectionString: url });
    await db.connect();
  });
  afterAll(async () => db?.end());

  it("seeds 6 creators and 10 published projects", async () => {
    const { rows } = await db.query(
      "select (select count(*) from profiles)::int as creators, (select count(*) from projects where is_published)::int as projects",
    );
    expect(rows[0]).toEqual({ creators: 6, projects: 10 });
  });

  it("anon can read published projects but not drafts", async () => {
    await db.query("update projects set is_published = false where slug = 'neon-runner'");
    try {
      const count = await as(null, async () => (await db.query("select count(*)::int as n from projects")).rows[0].n);
      expect(count).toBe(9);
      const own = await as(NIGHTSHIFT, async () =>
        (await db.query("select count(*)::int as n from projects where slug = 'neon-runner'")).rows[0].n,
      );
      expect(own).toBe(1);
    } finally {
      await db.query("update projects set is_published = true where slug = 'neon-runner'");
    }
  });

  it("only owners can update their projects", async () => {
    const updatedByOther = await as(LENA, async () =>
      (await db.query("update projects set title = 'hijack' where slug = 'after-hours-tape'")).rowCount,
    );
    expect(updatedByOther).toBe(0);
    const updatedByOwner = await as(NIGHTSHIFT, async () =>
      (await db.query("update projects set title = 'renamed' where slug = 'after-hours-tape'")).rowCount,
    );
    expect(updatedByOwner).toBe(1);
  });

  it("users cannot insert projects for someone else", async () => {
    await expect(
      as(LENA, () =>
        db.query(
          `insert into projects (creator_id, slug, title, category, ai_disclosure, cover_image_path)
           values ($1, 'spoof', 'Spoof', 'sfx', 'Human-Performed', 'x.png')`,
          [NIGHTSHIFT],
        ),
      ),
    ).rejects.toThrow(/row-level security/);
  });

  it("rejects disallowed audio MIME types, oversize files, and over-long audio", async () => {
    const pid = "00000000-0000-4000-b000-000000000001";
    for (const [mime, size, secs] of [
      ["audio/ogg", 1000, 10],
      ["audio/mpeg", 26214401, 10],
      ["audio/mpeg", 1000, 601],
    ] as const) {
      await expect(
        as(NIGHTSHIFT, () =>
          db.query(
            `insert into audio_media (project_id, variant, storage_path, mime_type, file_size_bytes, duration_seconds)
             values ($1, 'comparison_a', $5, $2, $3, $4)`,
            [pid, mime, size, secs, `${NIGHTSHIFT}/${pid}/comparison_a-x.mp3`],
          ),
        ),
      ).rejects.toThrow(/check constraint/);
    }
  });

  it("rejects an unknown AI disclosure label", async () => {
    await expect(
      as(NIGHTSHIFT, () =>
        db.query(
          `insert into projects (creator_id, slug, title, category, ai_disclosure, cover_image_path)
           values ($1, 'bad-ai', 'Bad', 'sfx', 'Mostly Human', $2)`,
          [NIGHTSHIFT, `${NIGHTSHIFT}/x.png`],
        ),
      ),
    ).rejects.toThrow(/check constraint/);
  });

  it("rate-limits project creation to 10 per hour per user", async () => {
    await expect(
      as(NIGHTSHIFT, async () => {
        for (let i = 0; i < 11; i++) {
          await db.query(
            `insert into projects (creator_id, slug, title, category, ai_disclosure, cover_image_path)
             values ($1, $2, 'Burst', 'sfx', 'Human-Performed', $3)`,
            [NIGHTSHIFT, `burst-${i}`, `${NIGHTSHIFT}/x.png`],
          );
        }
      }),
    ).rejects.toThrow(/Rate limit/);
  });

  it("only accepts challenge entries while the challenge is open", async () => {
    const { rows } = await db.query(
      `insert into challenges (slug, title, prompt, rules, starts_at, ends_at)
       values ($1, 'Closed', 'p', 'r', now() - interval '10 days', now() - interval '1 day') returning id`,
      [`closed-${randomUUID().slice(0, 8)}`],
    );
    await expect(
      as(LENA, () =>
        db.query(
          `insert into challenge_submissions (challenge_id, creator_id, title, ai_disclosure, audio_storage_path, duration_seconds)
           values ($1, $2, 'Late', 'Human-Performed', $3, 30)`,
          [rows[0].id, LENA, `${rows[0].id}/${LENA}/late.mp3`],
        ),
      ),
    ).rejects.toThrow(/row-level security/);
    await db.query("delete from challenges where id = $1", [rows[0].id]);
  });

  it("exports the calling user's data (v4: account + uploads + packs + inquiries + commerce)", async () => {
    const data = await as(NIGHTSHIFT, async () => (await db.query("select export_my_data() as d")).rows[0].d);
    expect(data.format_version).toBe(4);
    expect(data.account.email).toBe("nightshift@seed.auxdrop.invalid");
    expect(data.uploads).toEqual([]);
    expect(data.packs).toHaveLength(1);
    expect(data.inquiries_received).toEqual([]);
    expect(data.profile.username).toBe("nightshift");
    expect(data.projects).toHaveLength(2);
    expect(data.projects[0].audio.length).toBeGreaterThan(0);
    expect(data.purchases).toEqual([]);
    expect(data.commissions).toEqual([]);
  });

  it("deleting an account cascades owned content and unlinks credits elsewhere", async () => {
    await db.query("begin");
    try {
      await db.query("set local role authenticated");
      await db.query("select set_config('request.jwt.claim.sub', $1, true)", ["00000000-0000-4000-a000-000000000006"]);
      await db.query("select delete_my_account()");
      await db.query("reset role");
      const { rows } = await db.query(`
        select (select count(*) from profiles where username = 'keysforhire')::int as profile,
               (select count(*) from projects where slug = 'pocket-bass-session')::int as project,
               (select count(*) from project_credits where credited_name = 'Theo Banks' and credited_profile_id is null)::int as unlinked`);
      expect(rows[0]).toEqual({ profile: 0, project: 0, unlinked: 1 });
    } finally {
      await db.query("rollback");
    }
  });
});
