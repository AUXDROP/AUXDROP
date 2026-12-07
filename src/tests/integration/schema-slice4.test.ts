/**
 * Slice 4 database rules: reports, admin moderation (hide / review), the
 * audit log, and admin challenge management.
 * Runs only when TEST_DATABASE_URL is set (npm run test:db).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Client } from "pg";

const url = process.env.TEST_DATABASE_URL;
const NIGHTSHIFT = "00000000-0000-4000-a000-000000000001";
const LENA = "00000000-0000-4000-a000-000000000002";
const MIRA = "00000000-0000-4000-a000-000000000005";
const ADMIN = MIRA; // made an admin inside the tests that need one
const PROJECT = "00000000-0000-4000-b000-000000000001"; // by NIGHTSHIFT
const FLIP = "00000000-0000-4000-8000-000000000001"; // open, has entries
const NIGHTSHIFT_ENTRY = "00000000-0000-4000-9000-000000000001"; // in FLIP

describe.skipIf(!url)("slice 4: reports, moderation, admin challenges", () => {
  let db: Client;

  /** Runs fn as uid (null = anon) inside a rolled-back transaction. `admins` are granted first. */
  async function as<T>(uid: string | null, fn: () => Promise<T>, admins: string[] = []): Promise<T> {
    await db.query("begin");
    try {
      for (const a of admins) await db.query("insert into admin_users (user_id) values ($1)", [a]);
      await db.query(`set local role ${uid ? "authenticated" : "anon"}`);
      await db.query("select set_config('request.jwt.claim.sub', $1, true)", [uid ?? ""]);
      return await fn();
    } finally {
      await db.query("rollback");
    }
  }
  const switchTo = async (uid: string | null) => {
    await db.query(`set local role ${uid ? "authenticated" : "anon"}`);
    await db.query("select set_config('request.jwt.claim.sub', $1, true)", [uid ?? ""]);
  };

  /** Expects a statement to fail without aborting the surrounding transaction. */
  async function rejects(run: () => Promise<unknown>, pattern: RegExp) {
    await db.query("savepoint expect_fail");
    try {
      await expect(run()).rejects.toThrow(pattern);
    } finally {
      await db.query("rollback to savepoint expect_fail");
    }
  }

  const report = (reporter: string, extra: Record<string, unknown> = {}) => {
    const row = { reporter_id: reporter, target_type: "project", target_id: PROJECT, reason: "copyright", details: "My sample", ...extra };
    const cols = Object.keys(row);
    return db.query(
      `insert into moderation_reports (${cols.join(", ")}) values (${cols.map((_, i) => `$${i + 1}`).join(", ")}) returning *`,
      Object.values(row),
    );
  };

  beforeAll(async () => {
    db = new Client({ connectionString: url });
    await db.connect();
  });
  afterAll(async () => db?.end());

  describe("filing reports", () => {
    it("lets a signed-in user report content and forces a fresh open status", async () => {
      await as(LENA, async () => {
        const { rows } = await report(LENA, { status: "resolved", resolution_note: "forged", created_at: "2020-01-01" });
        expect(rows[0]).toMatchObject({ status: "open", resolution_note: "", reviewed_by: null });
        expect(new Date(rows[0].created_at).getFullYear()).toBeGreaterThan(2025);
      });
    });

    it("rejects anonymous, impersonated, self, missing-target, and unknown-reason reports", async () => {
      await as(null, async () => {
        await rejects(() => report(LENA), /permission denied|row-level security/);
      });
      for (const [extra, pattern] of [
        [{ reporter_id: NIGHTSHIFT }, /row-level security/],
        [{ target_id: "00000000-0000-4000-b000-0000000000ff" }, /target not found/],
        [{ reason: "dislike" }, /check constraint/],
        [{ target_type: "challenge" }, /check constraint|not found/],
      ] as const) {
        await as(LENA, async () => {
          await rejects(() => report(LENA, extra), pattern);
        });
      }
      await as(NIGHTSHIFT, async () => {
        await rejects(() => report(NIGHTSHIFT), /own content/);
        await rejects(() => report(NIGHTSHIFT, { target_type: "profile", target_id: NIGHTSHIFT }), /own content/);
      });
    });

    it("allows one open report per reporter and target", async () => {
      await as(LENA, async () => {
        await report(LENA);
        await rejects(() => report(LENA, { reason: "spam" }), /duplicate key/);
        await report(LENA, { target_type: "challenge_submission", target_id: NIGHTSHIFT_ENTRY });
      });
    });

    it("caps reports at 20 per hour per user", async () => {
      await as(LENA, async () => {
        // 20 earlier reports this hour (inserted as the service role, already dismissed).
        await db.query("reset role");
        await db.query("select set_config('request.jwt.claim.sub', '', true)");
        for (let i = 0; i < 20; i++) await report(LENA, { status: "dismissed" });
        await switchTo(LENA);
        await rejects(() => report(LENA), /Rate limit/);
      });
    });

    it("reporters see only their own reports; admins see all", async () => {
      await as(LENA, async () => {
        await report(LENA);
        await switchTo(MIRA);
        expect((await db.query("select * from moderation_reports")).rowCount).toBe(0);
        await switchTo(LENA);
        expect((await db.query("select * from moderation_reports")).rowCount).toBe(1);
      });
      await as(LENA, async () => {
        await report(LENA);
        await switchTo(ADMIN);
        expect((await db.query("select * from moderation_reports")).rowCount).toBe(1);
      }, [ADMIN]);
    });

    it("blocks direct status edits by anyone through the API", async () => {
      await as(LENA, async () => {
        const { rows } = await report(LENA);
        expect((await db.query("update moderation_reports set status = 'dismissed' where id = $1", [rows[0].id])).rowCount).toBe(0);
        await switchTo(ADMIN);
        expect((await db.query("update moderation_reports set status = 'dismissed' where id = $1", [rows[0].id])).rowCount).toBe(0);
      }, [ADMIN]);
    });
  });

  describe("admins", () => {
    it("is_admin() is true only for rows in admin_users, which clients cannot write", async () => {
      await as(LENA, async () => {
        expect((await db.query("select is_admin() as a")).rows[0].a).toBe(false);
        await rejects(() => db.query("insert into admin_users (user_id) values ($1)", [LENA]), /row-level security|permission denied/);
      });
      await as(ADMIN, async () => {
        expect((await db.query("select is_admin() as a")).rows[0].a).toBe(true);
        expect((await db.query("select * from admin_users")).rowCount).toBe(1);
      }, [ADMIN]);
      await as(null, async () => {
        expect((await db.query("select is_admin() as a")).rows[0].a).toBe(false);
      });
    });

    it("review_report() sets status, reviewer, and note, and logs it; non-admins are refused", async () => {
      await as(LENA, async () => {
        const { rows } = await report(LENA);
        const id = rows[0].id;
        await rejects(() => db.query("select review_report($1, 'dismissed', '')", [id]), /Admins only/);
        await switchTo(ADMIN);
        await db.query("select review_report($1, 'reviewing', 'Checking the sample')", [id]);
        await rejects(() => db.query("select review_report($1, 'closed', '')", [id]), /Unknown status/);
        await db.query("select review_report($1, 'dismissed', 'Licensed sample')", [id]);
        const r = (await db.query("select * from moderation_reports where id = $1", [id])).rows[0];
        expect(r).toMatchObject({ status: "dismissed", reviewed_by: ADMIN, resolution_note: "Licensed sample" });
        const log = await db.query("select action, detail from moderation_actions where report_id = $1 order by created_at", [id]);
        expect(log.rows.map((l) => l.detail)).toEqual(["reviewing: Checking the sample", "dismissed: Licensed sample"]);
        await switchTo(LENA);
        expect((await db.query("select * from moderation_actions")).rowCount).toBe(0);
      }, [ADMIN]);
    });
  });

  describe("hiding content", () => {
    it("hides a project from the public, keeps it for its owner and admins, and resolves its open reports", async () => {
      await as(LENA, async () => {
        const { rows } = await report(LENA);
        await switchTo(ADMIN);
        await db.query("select set_content_hidden('project', $1, true, $2, 'Copyright claim upheld')", [PROJECT, rows[0].id]);
        expect((await db.query("select status from moderation_reports where id = $1", [rows[0].id])).rows[0].status).toBe("resolved");
        expect((await db.query("select hidden_by from projects where id = $1", [PROJECT])).rows[0].hidden_by).toBe(ADMIN);

        await switchTo(null);
        expect((await db.query("select 1 from projects where id = $1", [PROJECT])).rowCount).toBe(0);
        expect((await db.query("select 1 from audio_media where project_id = $1", [PROJECT])).rowCount).toBe(0);
        const search = await db.query("select * from search_catalog('after hours', 24) where id = $1", [PROJECT]);
        expect(search.rowCount).toBe(0);
        await switchTo(LENA);
        expect((await db.query("select 1 from projects where id = $1", [PROJECT])).rowCount).toBe(0);
        await switchTo(NIGHTSHIFT);
        expect((await db.query("select hidden_at from projects where id = $1", [PROJECT])).rows[0].hidden_at).not.toBeNull();

        await switchTo(ADMIN);
        await db.query("select set_content_hidden('project', $1, false)", [PROJECT]);
        await switchTo(null);
        expect((await db.query("select 1 from projects where id = $1", [PROJECT])).rowCount).toBe(1);
      }, [ADMIN]);
    });

    it("hiding a profile hides the creator's projects and entries too", async () => {
      await as(ADMIN, async () => {
        await db.query("select set_content_hidden('profile', $1, true)", [NIGHTSHIFT]);
        await switchTo(null);
        expect((await db.query("select 1 from profiles where id = $1", [NIGHTSHIFT])).rowCount).toBe(0);
        expect((await db.query("select 1 from projects where creator_id = $1", [NIGHTSHIFT])).rowCount).toBe(0);
        expect((await db.query("select 1 from challenge_submissions where creator_id = $1", [NIGHTSHIFT])).rowCount).toBe(0);
        expect((await db.query("select 1 from creator_directory() where id = $1", [NIGHTSHIFT])).rowCount).toBe(0);
        await switchTo(NIGHTSHIFT); // the owner can still see their own profile
        expect((await db.query("select 1 from profiles where id = $1", [NIGHTSHIFT])).rowCount).toBe(1);
      }, [ADMIN]);
    });

    it("hides a single challenge entry", async () => {
      await as(ADMIN, async () => {
        await db.query("select set_content_hidden('challenge_submission', $1, true)", [NIGHTSHIFT_ENTRY]);
        await switchTo(null);
        expect((await db.query("select 1 from challenge_submissions where id = $1", [NIGHTSHIFT_ENTRY])).rowCount).toBe(0);
      }, [ADMIN]);
    });

    it("owners cannot hide, unhide, or pre-hide their own content; non-admins cannot call set_content_hidden", async () => {
      await as(NIGHTSHIFT, async () => {
        await rejects(() => db.query("select set_content_hidden('project', $1, false)", [PROJECT]), /Admins only/);
        await db.query("update projects set hidden_at = now() where id = $1", [PROJECT]);
        expect((await db.query("select hidden_at from projects where id = $1", [PROJECT])).rows[0].hidden_at).toBeNull();
        await db.query("update profiles set hidden_at = now() where id = $1", [NIGHTSHIFT]);
        expect((await db.query("select hidden_at from profiles where id = $1", [NIGHTSHIFT])).rows[0].hidden_at).toBeNull();
      });
      await as(ADMIN, async () => {
        await db.query("select set_content_hidden('project', $1, true)", [PROJECT]);
        await switchTo(NIGHTSHIFT);
        await db.query("update projects set hidden_at = null, title = 'Renamed' where id = $1", [PROJECT]);
        const p = (await db.query("select title, hidden_at from projects where id = $1", [PROJECT])).rows[0];
        expect(p.title).toBe("Renamed");
        expect(p.hidden_at).not.toBeNull();
      }, [ADMIN]);
      await as(ADMIN, async () => {
        await rejects(() => db.query("select set_content_hidden('project', $1, true)", ["00000000-0000-4000-b000-0000000000ff"]), /not found/);
        await rejects(() => db.query("select set_content_hidden('challenge', $1, true)", [FLIP]), /Unknown target/);
      }, [ADMIN]);
    });
  });

  describe("challenge admin", () => {
    const newChallenge = (extra: Record<string, unknown> = {}) => {
      const row = {
        slug: "admin-made",
        title: "Admin Made",
        prompt: "Make a beat.",
        rules: "Free entry.",
        category: "sound_design",
        starts_at: new Date(Date.now() - 3600_000).toISOString(),
        ends_at: new Date(Date.now() + 86400_000).toISOString(),
        ...extra,
      };
      const cols = Object.keys(row);
      return db.query(
        `insert into challenges (${cols.join(", ")}) values (${cols.map((_, i) => `$${i + 1}`).join(", ")}) returning *`,
        Object.values(row),
      );
    };

    it("only admins create, edit, and delete challenges; each change is logged", async () => {
      await as(LENA, async () => {
        await rejects(() => newChallenge(), /row-level security/);
        expect((await db.query("update challenges set title = 'x' where id = $1", [FLIP])).rowCount).toBe(0);
      });
      await as(ADMIN, async () => {
        const { rows } = await newChallenge();
        await db.query("update challenges set title = 'Admin Made v2' where id = $1", [rows[0].id]);
        expect((await db.query("delete from challenges where id = $1", [rows[0].id])).rowCount).toBe(1);
        const log = await db.query("select action from moderation_actions where target_id = $1 order by created_at, action", [rows[0].id]);
        expect(log.rows.map((r) => r.action).sort()).toEqual(["challenge_create", "challenge_delete", "challenge_update"]);
      }, [ADMIN]);
    });

    it("cannot delete a challenge that has entries, or break the window or text limits", async () => {
      await as(ADMIN, async () => {
        expect((await db.query("delete from challenges where id = $1", [FLIP])).rowCount).toBe(0);
        await rejects(() => newChallenge({ ends_at: new Date(Date.now() - 7200_000).toISOString() }), /check constraint/);
        await rejects(() => newChallenge({ title: "x".repeat(121) }), /challenges_text_lengths/);
        await rejects(() => newChallenge({ slug: "Bad Slug" }), /check constraint/);
      }, [ADMIN]);
    });
  });
});
