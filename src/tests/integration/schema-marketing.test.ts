/**
 * Marketing leads (migration 20261219040000_marketing_leads): admin-only RLS,
 * service-role-only ingest, opt-outs, contact guards, retention purge.
 * Runs only when TEST_DATABASE_URL is set (npm run test:db).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Client } from "pg";

const url = process.env.TEST_DATABASE_URL;
const ADMIN = "00000000-0000-4000-a000-000000000001";
const LENA = "00000000-0000-4000-a000-000000000002";

describe.skipIf(!url)("marketing leads schema", () => {
  let db: Client;

  async function tx<T>(fn: () => Promise<T>): Promise<T> {
    await db.query("begin");
    try {
      await db.query("insert into admin_users (user_id) values ($1)", [ADMIN]);
      return await fn();
    } finally {
      await db.query("rollback");
    }
  }
  async function as(role: "anon" | "authenticated" | "service_role", uid = "") {
    await db.query(`set local role ${role}`);
    await db.query("select set_config('request.jwt.claim.sub', $1, true)", [uid]);
  }
  async function rejects(run: () => Promise<unknown>, pattern: RegExp) {
    await db.query("savepoint expect_fail");
    try {
      await expect(run()).rejects.toThrow(pattern);
    } finally {
      await db.query("rollback to savepoint expect_fail");
    }
  }
  const lead = (id: string, author = "soundguy", source = "reddit") => ({
    source,
    external_id: id,
    url: `https://www.reddit.com/r/GameAudio/comments/${id}`,
    title: "Loop seam help",
    excerpt: "pop at the loop",
    author_handle: author,
    signal: "loop_seams",
    matched_keywords: ["loop seam"],
    score: 40,
  });
  const ingest = async (p: object) =>
    (await db.query("select * from ingest_marketing_lead($1::jsonb)", [JSON.stringify(p)])).rows[0] as { result: string; lead_id: string | null };

  beforeAll(async () => {
    db = new Client({ connectionString: url });
    await db.connect();
  });
  afterAll(async () => db?.end());

  it("only the service role can ingest; anon and users can't", async () => {
    await tx(async () => {
      await as("anon");
      await rejects(() => ingest(lead("a")), /permission denied/);
    });
    await tx(async () => {
      await as("authenticated", ADMIN);
      await rejects(() => ingest(lead("a")), /permission denied/);
    });
    await tx(async () => {
      await as("service_role");
      expect((await ingest(lead("a"))).result).toBe("created");
      expect((await ingest(lead("a"))).result).toBe("duplicate");
      await rejects(() => ingest({ ...lead("b"), url: "http://insecure" }), /check constraint/);
    });
  });

  it("leads are visible and editable by admins only", async () => {
    await tx(async () => {
      await as("service_role");
      const { lead_id } = await ingest(lead("a"));
      await as("anon");
      await rejects(() => db.query("select * from marketing_leads"), /permission denied/);
      await as("authenticated", LENA);
      expect((await db.query("select * from marketing_leads")).rowCount).toBe(0);
      expect((await db.query("update marketing_leads set status = 'dismissed'")).rowCount).toBe(0);
      await rejects(() => db.query("insert into marketing_opt_outs (source, handle) values ('any', 'x')"), /row-level security/);
      await as("authenticated", ADMIN);
      expect((await db.query("select * from marketing_leads")).rowCount).toBe(1);
      await db.query("update marketing_leads set draft = 'hello there', status = 'drafted' where id = $1", [lead_id]);
      const { rows } = await db.query("select drafted_at from marketing_leads where id = $1", [lead_id]);
      expect(rows[0].drafted_at).not.toBeNull();
      await rejects(() => db.query("update marketing_leads set url = 'https://evil.example' where id = $1", [lead_id]), /read-only/);
      await rejects(() => db.query("insert into marketing_leads (source, external_id, url, signal) values ('manual', 'x', 'https://a.b', 'other')"), /permission denied/);
    });
  });

  it("opt-outs mark leads, clear drafts, block contact, and stop future ingest", async () => {
    await tx(async () => {
      await as("service_role");
      const { lead_id } = await ingest(lead("a", "SoundGuy"));
      await ingest(lead("b", "other"));
      await as("authenticated", ADMIN);
      await db.query("update marketing_leads set draft = 'hi', status = 'drafted' where id = $1", [lead_id]);
      await rejects(() => db.query("insert into marketing_opt_outs (source, handle) values ('reddit', 'SoundGuy')"), /check constraint/);
      await db.query("insert into marketing_opt_outs (source, handle) values ('reddit', 'soundguy')");
      const { rows } = await db.query("select status, draft from marketing_leads where id = $1", [lead_id]);
      expect(rows[0]).toEqual({ status: "opted_out", draft: null });
      await rejects(() => db.query("update marketing_leads set status = 'contacted' where id = $1", [lead_id]), /opted out/);
      await rejects(() => db.query("update marketing_leads set status = 'new' where id = $1", [lead_id]), /opted out/);
      expect((await db.query("select count(*)::int as n from marketing_leads where status = 'opted_out'")).rows[0].n).toBe(1);
      await as("service_role");
      expect((await ingest(lead("c", "@SoundGuy"))).result).toBe("opted_out");
      expect((await ingest(lead("d", "soundguy", "itch"))).result).toBe("created");
    });
  });

  it("contact guards: once per person per 30 days, 25 per 24 hours", async () => {
    await tx(async () => {
      await as("service_role");
      const a = (await ingest(lead("a", "lena"))).lead_id;
      const b = (await ingest(lead("b", "Lena"))).lead_id;
      await as("authenticated", ADMIN);
      await db.query("update marketing_leads set status = 'contacted' where id = $1", [a]);
      const { rows } = await db.query("select contacted_at, contacted_by from marketing_leads where id = $1", [a]);
      expect(rows[0].contacted_at).not.toBeNull();
      expect(rows[0].contacted_by).toBe(ADMIN);
      await rejects(() => db.query("update marketing_leads set status = 'contacted' where id = $1", [b]), /30 days/);
      await as("service_role");
      expect((await ingest(lead("c", "LENA"))).result).toBe("duplicate");

      for (let i = 0; i < 24; i++) await ingest(lead(`n${i}`, `person${i}`));
      await db.query("reset role");
      await db.query("set local session_replication_role = replica"); // skip the guard trigger for test setup
      await db.query("update marketing_leads set contacted_at = now(), status = 'contacted' where author_handle like 'person%'");
      await db.query("set local session_replication_role = origin");
      await as("service_role");
      const extra = (await ingest(lead("z", "someone"))).lead_id;
      await as("authenticated", ADMIN);
      await rejects(() => db.query("update marketing_leads set status = 'contacted' where id = $1", [extra]), /25 contacts/);
    });
  });

  it("purge drops stale leads but keeps opt-outs; only the service role may run it", async () => {
    await tx(async () => {
      await as("service_role");
      await ingest(lead("a"));
      await ingest(lead("b", "other"));
      await db.query("reset role");
      await db.query("set local session_replication_role = replica"); // skip the guard trigger for test setup
      await db.query("set local session_replication_role = origin");
      await db.query("insert into marketing_opt_outs (source, handle) values ('any', 'other')");
      await db.query("set local session_replication_role = replica");
      await db.query("update marketing_leads set created_at = now() - interval '91 days' where external_id = 'a'");
      await db.query("update marketing_leads set updated_at = now() - interval '31 days' where external_id = 'b'");
      await db.query("set local session_replication_role = origin");
      await as("authenticated", ADMIN);
      await rejects(() => db.query("select purge_marketing_leads()"), /permission denied/);
      await as("service_role");
      expect((await db.query("select purge_marketing_leads() as n")).rows[0].n).toBe(2);
      expect((await db.query("select count(*)::int as n from marketing_opt_outs")).rows[0].n).toBe(1);
    });
  });

  it("cron run log: service role writes, admins read, nobody else sees it", async () => {
    await tx(async () => {
      await as("service_role");
      const { rows } = await db.query("insert into marketing_cron_runs (job, trigger) values ('reddit', 'cron') returning id");
      await db.query("update marketing_cron_runs set status = 'ok', stats = '{\"created\": 2}', finished_at = now() where id = $1", [rows[0].id]);
      await rejects(() => db.query("insert into marketing_cron_runs (job) values ('tweet')"), /check constraint/);
      await rejects(() => db.query("insert into marketing_cron_runs (job, stats) values ('itch', '[]')"), /check constraint/);
      await as("authenticated", ADMIN);
      expect((await db.query("select status, stats from marketing_cron_runs")).rows).toEqual([{ status: "ok", stats: { created: 2 } }]);
      await rejects(() => db.query("insert into marketing_cron_runs (job) values ('itch')"), /permission denied/);
      await as("authenticated", LENA);
      expect((await db.query("select * from marketing_cron_runs")).rowCount).toBe(0);
      await as("anon");
      await rejects(() => db.query("select * from marketing_cron_runs"), /permission denied/);
    });
  });
});
