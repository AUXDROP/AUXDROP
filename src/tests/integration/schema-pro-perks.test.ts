/**
 * Creator Pro perks (migration 20261216000000_creator_pro_perks): anonymous
 * daily counters written only by the server, readable only by their Pro
 * creator; Pro boost + flag in search_catalog(); Pro-first creator_directory().
 * Runs only when TEST_DATABASE_URL is set (npm run test:db).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Client } from "pg";

const url = process.env.TEST_DATABASE_URL;
const NIGHTSHIFT = "00000000-0000-4000-a000-000000000001"; // owns PROJECT + NS_PACK
const LENA = "00000000-0000-4000-a000-000000000002";
const PROJECT = "00000000-0000-4000-b000-000000000001";
const NS_PACK = "00000000-0000-4000-8c00-000000000002";

describe.skipIf(!url)("creator pro perks schema", () => {
  let db: Client;

  async function as<T>(uid: string | null, fn: () => Promise<T>, setup?: () => Promise<void>): Promise<T> {
    await db.query("begin");
    try {
      if (setup) await setup();
      await switchTo(uid);
      return await fn();
    } finally {
      await db.query("rollback");
    }
  }
  async function switchTo(uid: string | null) {
    await db.query(`set local role ${uid ? "authenticated" : "anon"}`);
    await db.query("select set_config('request.jwt.claim.sub', $1, true)", [uid ?? ""]);
  }
  async function asServer() {
    await db.query("reset role");
    await db.query("select set_config('request.jwt.claim.sub', '', true)");
  }
  async function rejects(run: () => Promise<unknown>, pattern: RegExp) {
    await db.query("savepoint expect_fail");
    try {
      await expect(run()).rejects.toThrow(pattern);
    } finally {
      await db.query("rollback to savepoint expect_fail");
    }
  }
  const record = (metric: string, id: string, viewer: string | null = null) =>
    db.query("select record_creator_stat($1, $2, $3) as ok", [metric, id, viewer]).then((r) => r.rows[0].ok as boolean);
  const pro = (uid: string) => db.query("insert into creator_plans (user_id, plan, status) values ($1, 'pro', 'active')", [uid]);

  beforeAll(async () => {
    db = new Client({ connectionString: url });
    await db.connect();
  });
  afterAll(async () => db?.end());

  describe("creator_stats_daily", () => {
    it("only the server can record; browsers can't call record_creator_stat()", async () => {
      await as(null, async () => {
        await rejects(() => record("play", PROJECT), /permission denied/);
      });
      await as(LENA, async () => {
        await rejects(() => record("play", PROJECT), /permission denied/);
      });
    });

    it("counts per subject + day + metric, skips the owner and unknown or hidden subjects", async () => {
      await as(null, async () => {
        await asServer();
        expect(await record("play", PROJECT, LENA)).toBe(true);
        expect(await record("play", PROJECT)).toBe(true);
        expect(await record("audition", PROJECT)).toBe(true);
        expect(await record("pack_view", NS_PACK)).toBe(true);
        expect(await record("store_click", NS_PACK)).toBe(true);
        expect(await record("play", PROJECT, NIGHTSHIFT)).toBe(false); // own play
        expect(await record("play", NS_PACK)).toBe(false); // wrong subject type
        expect(await record("pack_view", "00000000-0000-4000-8c00-0000000000ff")).toBe(false);
        await rejects(() => record("like", PROJECT), /unknown metric/);
        const { rows } = await db.query("select metric, count, creator_id, project_id, pack_id from creator_stats_daily order by metric");
        expect(rows).toEqual([
          { metric: "audition", count: 1, creator_id: NIGHTSHIFT, project_id: PROJECT, pack_id: null },
          { metric: "pack_view", count: 1, creator_id: NIGHTSHIFT, project_id: null, pack_id: NS_PACK },
          { metric: "play", count: 2, creator_id: NIGHTSHIFT, project_id: PROJECT, pack_id: null },
          { metric: "store_click", count: 1, creator_id: NIGHTSHIFT, project_id: null, pack_id: NS_PACK },
        ]);
        // No column can hold a viewer.
        const cols = (await db.query("select column_name from information_schema.columns where table_name = 'creator_stats_daily' order by 1")).rows.map((r) => r.column_name);
        expect(cols).toEqual(["count", "creator_id", "day", "metric", "pack_id", "project_id", "subject_id"]);

        await db.query("update projects set hidden_at = now() where id = $1", [PROJECT]);
        expect(await record("play", PROJECT)).toBe(false);
        await db.query("update projects set hidden_at = null, is_published = false where id = $1", [PROJECT]);
        expect(await record("play", PROJECT)).toBe(false);
      });
    });

    it("creators read only their own stats, and only while on Pro; nobody can write", async () => {
      const seed = async () => {
        await record("play", PROJECT);
        await record("pack_view", NS_PACK);
      };
      await as(NIGHTSHIFT, async () => {
        expect((await db.query("select * from creator_stats_daily")).rowCount).toBe(0); // free plan
        await rejects(() => db.query("insert into creator_stats_daily (creator_id, day, metric, project_id, count) values ($1, current_date, 'play', $2, 5)", [NIGHTSHIFT, PROJECT]), /permission denied/);
      }, seed);
      await as(NIGHTSHIFT, async () => {
        expect((await db.query("select * from creator_stats_daily")).rowCount).toBe(2);
        await rejects(() => db.query("update creator_stats_daily set count = 999"), /permission denied/);
        await rejects(() => db.query("delete from creator_stats_daily"), /permission denied/);
      }, async () => {
        await seed();
        await pro(NIGHTSHIFT);
      });
      await as(LENA, async () => {
        expect((await db.query("select * from creator_stats_daily")).rowCount).toBe(0); // Pro, but not theirs
      }, async () => {
        await seed();
        await pro(LENA);
      });
      await as(null, async () => {
        await rejects(() => db.query("select * from creator_stats_daily"), /permission denied/);
      });
    });

    it("rows go away with the project", async () => {
      await as(null, async () => {
        await asServer();
        await record("play", PROJECT);
        await db.query("delete from projects where id = $1", [PROJECT]);
        expect((await db.query("select * from creator_stats_daily where subject_id = $1", [PROJECT])).rowCount).toBe(0);
      });
    });
  });

  describe("priority placement", () => {
    it("search_catalog() adds +0.1 for Pro matches that already pass, and flags them", async () => {
      const search = (q: string) => db.query("select kind, id, score, pro from search_catalog($1)", [q]).then((r) => r.rows);
      const before = await as(null, () => search("nightshift"));
      const after = await as(null, () => search("nightshift"), () => pro(NIGHTSHIFT).then(() => undefined));
      const creatorBefore = before.find((r) => r.kind === "creator" && r.id === NIGHTSHIFT)!;
      const creatorAfter = after.find((r) => r.kind === "creator" && r.id === NIGHTSHIFT)!;
      expect(creatorBefore.pro).toBe(false);
      expect(creatorAfter.pro).toBe(true);
      expect(creatorAfter.score).toBeCloseTo(creatorBefore.score + 0.1, 5);
      expect(after.filter((r) => r.pro).length).toBeGreaterThan(0);
      expect(after.length).toBe(before.length); // no new (weak) matches pulled in
      expect(before.every((r) => r.pro === false)).toBe(true);
    });

    it("creator_directory() lists Pro creators first in the default sort only", async () => {
      const dir = (sort: string) => db.query("select username, is_pro from creator_directory(null, null, 100, 0, $1)", [sort]).then((r) => r.rows);
      const base = await as(null, () => dir("projects"));
      const newestBase = await as(null, () => dir("newest"));
      const last = base.at(-1)!;
      const lastId = (await db.query("select id from profiles where username = $1", [last.username])).rows[0].id;
      const boosted = await as(null, () => dir("projects"), () => pro(lastId).then(() => undefined));
      expect(boosted[0]).toEqual({ username: last.username, is_pro: true });
      expect(boosted.slice(1).map((r) => r.username)).toEqual(base.slice(0, -1).map((r) => r.username));
      const newest = await as(null, () => dir("newest"), () => pro(lastId).then(() => undefined));
      expect(newest.map((r) => r.username)).toEqual(newestBase.map((r) => r.username));
    });

    it("pro_creator_ids() is public and returns only active Pro creators", async () => {
      const ids = await as(null, () => db.query("select * from pro_creator_ids($1::uuid[])", [[NIGHTSHIFT, LENA]]).then((r) => r.rows.map((x) => x.pro_creator_ids)), async () => {
        await pro(NIGHTSHIFT);
        await db.query("insert into creator_plans (user_id, plan, status) values ($1, 'pro', 'canceled')", [LENA]);
      });
      expect(ids).toEqual([NIGHTSHIFT]);
    });
  });
});
