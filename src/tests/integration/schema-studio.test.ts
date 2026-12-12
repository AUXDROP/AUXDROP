/**
 * AUXDROP Studio (migration 20261219400000_studio_tier): server-only plan
 * writes, is_studio() / studio_member_ids(), higher inquiry and commission
 * limits for Studio members, private Studio-only shortlist and saved searches.
 * Runs only when TEST_DATABASE_URL is set (npm run test:db).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Client } from "pg";

const url = process.env.TEST_DATABASE_URL;
const NIGHTSHIFT = "00000000-0000-4000-a000-000000000001"; // open to work
const LENA = "00000000-0000-4000-a000-000000000002"; // open to work
const FOLEYFORM = "00000000-0000-4000-a000-000000000003";
const MIRA = "00000000-0000-4000-a000-000000000005";

describe.skipIf(!url)("AUXDROP Studio schema", () => {
  let db: Client;

  async function as<T>(uid: string | null, fn: () => Promise<T>, studios: string[] = []): Promise<T> {
    await db.query("begin");
    try {
      for (const s of studios) await db.query("insert into studio_plans (user_id, plan, status) values ($1, 'studio', 'active')", [s]);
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
  const inquiry = (recipient: string) =>
    db.query(
      "insert into inquiries (recipient_id, kind, subject, message, reply_email) values ($1, 'commission', 'UI set', 'We need forty UI sounds for a roguelike deckbuilder.', 'x@y.z')",
      [recipient],
    );
  const serverInquiries = async (sender: string, n: number) => {
    await asServer();
    for (let i = 0; i < n; i++) {
      await db.query(
        "insert into inquiries (sender_id, recipient_id, kind, subject, message, reply_email) values ($1, $2, 'question', 'Hello', 'A question about your work, thanks.', 'x@y.z')",
        [sender, i % 2 ? LENA : FOLEYFORM],
      );
    }
    await switchTo(sender);
  };
  const commission = (creator: string) =>
    db.query("insert into commissions (creator_id, title, brief) values ($1, 'UI set', 'Forty UI sounds for a roguelike deckbuilder, please.')", [creator]);
  const serverCommissions = async (studio: string, n: number) => {
    await asServer();
    for (let i = 0; i < n; i++) {
      await db.query("insert into commissions (studio_id, creator_id, title, brief) values ($1, $2, 'UI set', 'Forty UI sounds for a roguelike deckbuilder, please.')", [
        studio,
        i % 2 ? LENA : FOLEYFORM,
      ]);
    }
    await switchTo(studio);
  };

  beforeAll(async () => {
    db = new Client({ connectionString: url });
    await db.connect();
  });
  afterAll(async () => db?.end());

  describe("studio_plans", () => {
    it("only the server writes plans; users read only their own; anon reads nothing", async () => {
      await as(MIRA, async () => {
        await rejects(() => db.query("insert into studio_plans (user_id, plan, status) values ($1, 'studio', 'active')", [MIRA]), /permission denied|row-level security/);
        await rejects(() => db.query("update studio_plans set plan = 'studio', status = 'active' where user_id = $1", [LENA]), /permission denied/);
        expect((await db.query("select user_id from studio_plans")).rows).toEqual([]);
      }, [LENA]);
      await as(LENA, async () => {
        expect((await db.query("select user_id, plan from studio_plans")).rows).toEqual([{ user_id: LENA, plan: "studio" }]);
      }, [LENA]);
      await as(null, async () => {
        await rejects(() => db.query("select * from studio_plans"), /permission denied/);
      }, [LENA]);
    });

    it("is_studio() and studio_member_ids() count only active or trialing Studio plans", async () => {
      await as(null, async () => {
        expect((await db.query("select is_studio($1) as a, is_studio($2) as b", [LENA, MIRA])).rows[0]).toEqual({ a: true, b: false });
        const { rows } = await db.query("select studio_member_ids($1::uuid[]) as id", [[LENA, MIRA, NIGHTSHIFT]]);
        expect(rows.map((r) => r.id)).toEqual([LENA]);
        await asServer();
        await db.query("update studio_plans set status = 'past_due' where user_id = $1", [LENA]);
        expect((await db.query("select is_studio($1) as a", [LENA])).rows[0].a).toBe(false);
      }, [LENA]);
    });
  });

  describe("contact limits", () => {
    it("free accounts: 10 inquiries a day; Studio: 30; still 2 per creator", async () => {
      await as(MIRA, async () => {
        await serverInquiries(MIRA, 10);
        await rejects(() => inquiry(NIGHTSHIFT), /at most 10 inquiries per day/);
      });
      await as(MIRA, async () => {
        await serverInquiries(MIRA, 10);
        await inquiry(NIGHTSHIFT);
        await inquiry(NIGHTSHIFT);
        await rejects(() => inquiry(NIGHTSHIFT), /same creator/);
        await serverInquiries(MIRA, 18);
        await rejects(() => inquiry(LENA), /at most 30 inquiries per day/);
      }, [MIRA]);
    });

    it("free accounts: 5 commission requests a day; Studio: 15", async () => {
      await as(MIRA, async () => {
        await serverCommissions(MIRA, 5);
        await rejects(() => commission(NIGHTSHIFT), /at most 5 commission requests per day/);
      });
      await as(MIRA, async () => {
        await serverCommissions(MIRA, 14);
        await commission(NIGHTSHIFT);
        await rejects(() => commission(NIGHTSHIFT), /at most 15 commission requests per day/);
      }, [MIRA]);
    });
  });

  describe("shortlist", () => {
    it("Studio members add and annotate; free accounts can't; nobody else sees it", async () => {
      await as(MIRA, async () => {
        await rejects(() => db.query("insert into studio_shortlist (studio_id, creator_id) values ($1, $2)", [MIRA, NIGHTSHIFT]), /row-level security/);
      });
      await as(MIRA, async () => {
        await db.query("insert into studio_shortlist (studio_id, creator_id, note) values ($1, $2, 'great foley')", [MIRA, NIGHTSHIFT]);
        await rejects(() => db.query("insert into studio_shortlist (studio_id, creator_id) values ($1, $2)", [LENA, NIGHTSHIFT]), /row-level security/);
        await rejects(() => db.query("insert into studio_shortlist (studio_id, creator_id) values ($1, $1)", [MIRA]), /not_self/);
        await rejects(() => db.query("insert into studio_shortlist (studio_id, creator_id, note) values ($1, $2, $3)", [MIRA, LENA, "x".repeat(281)]), /check constraint/);
        // Only the note can change.
        await db.query("update studio_shortlist set note = 'call after GDC', creator_id = $2 where studio_id = $1", [MIRA, LENA]);
        expect((await db.query("select creator_id, note from studio_shortlist")).rows).toEqual([{ creator_id: NIGHTSHIFT, note: "call after GDC" }]);

        // The creator can't see who shortlisted them.
        await switchTo(NIGHTSHIFT);
        expect((await db.query("select * from studio_shortlist")).rows).toEqual([]);
        await switchTo(null);
        await rejects(() => db.query("select * from studio_shortlist"), /permission denied/);

        // Hidden creators can't be added.
        await asServer();
        await db.query("update profiles set hidden_at = now() where id = $1", [FOLEYFORM]);
        await switchTo(MIRA);
        await rejects(() => db.query("insert into studio_shortlist (studio_id, creator_id) values ($1, $2)", [MIRA, FOLEYFORM]), /Creator not found/);

        // After the plan lapses: read and delete still work, edits don't.
        await asServer();
        await db.query("update studio_plans set status = 'canceled' where user_id = $1", [MIRA]);
        await switchTo(MIRA);
        expect((await db.query("update studio_shortlist set note = 'x' where studio_id = $1 returning *", [MIRA])).rows).toEqual([]);
        expect((await db.query("select count(*)::int as n from studio_shortlist")).rows[0].n).toBe(1);
        await db.query("delete from studio_shortlist where studio_id = $1", [MIRA]);
        expect((await db.query("select count(*)::int as n from studio_shortlist")).rows[0].n).toBe(0);
      }, [MIRA]);
    });
  });

  describe("saved searches", () => {
    it("Studio only, private, capped at 25, and the stored query can't hold markup or spaces", async () => {
      const save = (name: string, query = "open=1", scope = "creators") =>
        db.query("insert into studio_saved_searches (studio_id, name, scope, query) values ($1, $2, $3, $4)", [MIRA, name, scope, query]);
      await as(MIRA, async () => {
        await rejects(() => save("Composers"), /row-level security/);
      });
      await as(MIRA, async () => {
        await save("Composers", "role=composer&open=1");
        await rejects(() => save("Composers"), /studio_saved_searches_name/);
        await rejects(() => save("Bad", "<script>"), /check constraint/);
        await rejects(() => save("Bad2", "?open=1"), /check constraint/);
        await rejects(() => save("Bad3", "a b"), /check constraint/);
        await rejects(() => save("Bad4", "open=1", "projects"), /check constraint/);
        await rejects(() => db.query("update studio_saved_searches set name = 'x'"), /permission denied/);
        for (let i = 0; i < 24; i++) await save(`s${i}`);
        await rejects(() => save("one more"), /at most 25/);
        await switchTo(LENA);
        expect((await db.query("select * from studio_saved_searches")).rows).toEqual([]);
        await switchTo(MIRA);
        const out = (await db.query("select export_my_studio_data() as d")).rows[0].d;
        expect(out.plan).toMatchObject({ plan: "studio", status: "active" });
        expect(out.plan).not.toHaveProperty("stripe_customer_id");
        expect(out.saved_searches).toHaveLength(25);
      }, [MIRA]);
    });
  });

  it("account deletion cascades plans, shortlists (both sides), and saved searches", async () => {
    await as(MIRA, async () => {
      await db.query("insert into studio_shortlist (studio_id, creator_id) values ($1, $2)", [MIRA, NIGHTSHIFT]);
      await db.query("insert into studio_saved_searches (studio_id, name, scope, query) values ($1, 'x', 'packs', '')", [MIRA]);
      await asServer();
      await db.query("delete from profiles where id = $1", [NIGHTSHIFT]);
      expect((await db.query("select count(*)::int as n from studio_shortlist")).rows[0].n).toBe(0);
      await db.query("delete from profiles where id = $1", [MIRA]);
      expect((await db.query("select count(*)::int as n from studio_plans where user_id = $1", [MIRA])).rows[0].n).toBe(0);
      expect((await db.query("select count(*)::int as n from studio_saved_searches")).rows[0].n).toBe(0);
    }, [MIRA]);
  });
});
