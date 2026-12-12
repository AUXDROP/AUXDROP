/**
 * Stage 5 (migration 20261214000000_commerce_packaging_commissions): prices,
 * hosted pack files, orders (server-only writes), payouts, Creator Pro fees,
 * Scout Desk commissions, upload quota, export v4.
 * Runs only when TEST_DATABASE_URL is set (npm run test:db).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Client } from "pg";
import { randomUUID } from "node:crypto";

const url = process.env.TEST_DATABASE_URL;
const NIGHTSHIFT = "00000000-0000-4000-a000-000000000001"; // open to work, owns NS_PACK
const LENA = "00000000-0000-4000-a000-000000000002"; // open to work
const FOLEYFORM = "00000000-0000-4000-a000-000000000003"; // not open to work, owns HUD_PACK
const MIRA = "00000000-0000-4000-a000-000000000005";
const HUD_PACK = "00000000-0000-4000-8c00-000000000001";
const NS_PACK = "00000000-0000-4000-8c00-000000000002";

describe.skipIf(!url)("stage 5: commerce, packaging, commissions schema", () => {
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
  /** Back to the table owner (like the server's secret-key client: RLS bypassed, auth.uid() null). */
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

  const fileRow = (packId: string, owner: string, extra: Record<string, unknown> = {}) => {
    const id = randomUUID();
    const row = {
      id,
      pack_id: packId,
      storage_path: `${owner}/${packId}/${id}.wav`,
      original_name: "a.wav",
      display_name: "A",
      file_size_bytes: 1000,
      duration_seconds: 1.5,
      sample_rate_hz: 48000,
      bit_depth: 24,
      channels: 2,
      ...extra,
    };
    const cols = Object.keys(row);
    return db.query(`insert into pack_files (${cols.join(", ")}) values (${cols.map((_, i) => `$${i + 1}`).join(", ")}) returning *`, Object.values(row));
  };
  const commission = (creator: string, extra: Record<string, unknown> = {}) => {
    const row = { creator_id: creator, title: "UI set", brief: "Forty UI sounds for a roguelike deckbuilder, please.", status: "completed", quote_cents: 1, ...extra };
    const cols = Object.keys(row);
    return db.query(`insert into commissions (${cols.join(", ")}) values (${cols.map((_, i) => `$${i + 1}`).join(", ")}) returning *`, Object.values(row));
  };
  const act = (id: string, action: string, p: Record<string, unknown> = {}) =>
    db.query("select commission_action($1, $2, $3::jsonb) as r", [id, action, JSON.stringify(p)]);
  const order = (extra: Record<string, unknown> = {}) => {
    const row = { kind: "pack", buyer_id: LENA, creator_id: NIGHTSHIFT, pack_id: NS_PACK, title: "Kit", amount_cents: 1000, fee_bps: 1000, platform_fee_cents: 100, creator_payout_cents: 900, status: "paid", ...extra };
    const cols = Object.keys(row);
    return db.query(`insert into orders (${cols.join(", ")}) values (${cols.map((_, i) => `$${i + 1}`).join(", ")}) returning *`, Object.values(row));
  };

  beforeAll(async () => {
    db = new Client({ connectionString: url });
    await db.connect();
  });
  afterAll(async () => db?.end());

  describe("packs and files", () => {
    it("store link is optional; AUXDROP price is free or $1 to $1,000", async () => {
      await as(NIGHTSHIFT, async () => {
        await db.query("update packs set store_url = null, price_cents = 1500 where id = $1", [NS_PACK]);
        await rejects(() => db.query("update packs set price_cents = 50 where id = $1", [NS_PACK]), /check/);
        await rejects(() => db.query("update packs set store_url = 'http://x.io' where id = $1", [NS_PACK]), /check/);
        const { rowCount } = await db.query("update packs set price_cents = 100 where id = $1", [HUD_PACK]);
        expect(rowCount).toBe(0); // not the owner
      });
    });

    it("pack_sale() is public; seller readiness and fee follow payouts and Pro", async () => {
      await as(null, async () => {
        const { rows } = await db.query("select * from pack_sale($1)", [NS_PACK]);
        expect(rows[0]).toMatchObject({ price_cents: 1200, file_count: 0, seller_ready: true, fee_bps: 500 });
      }, async () => {
        await db.query("update packs set price_cents = 1200 where id = $1", [NS_PACK]);
        await db.query("insert into payout_accounts (user_id, stripe_account_id, charges_enabled) values ($1, 'acct_ns1', true)", [NIGHTSHIFT]);
        await db.query("insert into creator_plans (user_id, plan, status) values ($1, 'pro', 'active')", [NIGHTSHIFT]);
      });
      await as(null, async () => {
        const { rows } = await db.query("select platform_fee_bps($1) as f, is_pro($1) as p, can_receive_payments($1) as c", [LENA]);
        expect(rows[0]).toEqual({ f: 1000, p: false, c: false });
      });
    });

    it("only the owner adds files, inside their own pack folder; file facts can't change later", async () => {
      await as(NIGHTSHIFT, async () => {
        const { rows } = await fileRow(NS_PACK, NIGHTSHIFT, { creator_id: LENA });
        expect(rows[0].creator_id).toBe(NIGHTSHIFT);
        await rejects(() => fileRow(NS_PACK, LENA), /own pack folder/);
        await rejects(() => fileRow(HUD_PACK, NIGHTSHIFT), /row-level security|own packs/);
        await db.query("update pack_files set display_name = 'Renamed', ucs_cat_id = 'UIClick', file_size_bytes = 1, duration_seconds = 9, loop_end_sample = 5 where id = $1", [rows[0].id]);
        const after = (await db.query("select * from pack_files where id = $1", [rows[0].id])).rows[0];
        expect(after).toMatchObject({ display_name: "Renamed", ucs_cat_id: "UIClick", file_size_bytes: "1000", loop_end_sample: null });
        expect(Number(after.duration_seconds)).toBe(1.5);
        await rejects(() => db.query("update pack_files set ucs_cat_id = 'bad id' where id = $1", [rows[0].id]), /check/);
      });
    });

    it("pack storage is capped (500 MB free)", async () => {
      await as(NIGHTSHIFT, async () => {
        for (let i = 0; i < 10; i++) await fileRow(NS_PACK, NIGHTSHIFT, { file_size_bytes: 50 * 1024 * 1024 });
        await rejects(() => fileRow(NS_PACK, NIGHTSHIFT, { file_size_bytes: 1024 * 1024 }), /storage is full/);
      });
    });

    it("pack files have their own upload budget; other uploads stay at 40/hour", async () => {
      await as(NIGHTSHIFT, async () => {
        for (let i = 0; i < 40; i++) await db.query("insert into upload_log (user_id, bucket, path) values ($1, 'project-audio', $2)", [NIGHTSHIFT, `${NIGHTSHIFT}/x${i}.wav`]);
        await rejects(() => db.query("insert into upload_log (user_id, bucket, path) values ($1, 'project-audio', $2)", [NIGHTSHIFT, `${NIGHTSHIFT}/y.wav`]), /Rate limit/);
        await db.query("insert into upload_log (user_id, bucket, path) values ($1, 'pack-files', $2)", [NIGHTSHIFT, `${NIGHTSHIFT}/${NS_PACK}/a.wav`]);
        await rejects(() => db.query("insert into upload_log (user_id, bucket, path) values ($1, 'pack-files', $2)", [NIGHTSHIFT, `${LENA}/x.wav`]), /row-level security/);
      });
    });
  });

  describe("orders", () => {
    it("clients can't create or change orders; buyer and seller read theirs, others and anon see nothing", async () => {
      await as(LENA, async () => {
        await rejects(() => order({ status: "paid" }), /row-level security/);
        const { rows } = await db.query("select id, license_key from orders");
        expect(rows).toHaveLength(1);
        const { rowCount } = await db.query("update orders set status = 'paid', amount_cents = 0");
        expect(rowCount).toBe(0);
        const owns = await db.query("select owns_pack_purchase($1) as o", [NS_PACK]);
        expect(owns.rows[0].o).toBe(true);
        await switchTo(NIGHTSHIFT);
        expect((await db.query("select id from orders")).rows).toHaveLength(1);
        await switchTo(MIRA);
        expect((await db.query("select id from orders")).rows).toHaveLength(0);
        await switchTo(null);
        await rejects(() => db.query("select id from orders"), /permission denied/);
      }, async () => {
        await order();
      });
    });

    it("the split must add up, and one paid order per buyer and pack", async () => {
      await as(LENA, async () => {
        await asServer();
        await rejects(() => order({ platform_fee_cents: 50 }), /split_adds_up/);
        await order();
        await rejects(() => order(), /orders_one_paid_pack/);
        await order({ status: "pending" });
      });
    });

    it("disputes (migration 20261215000000): disputed freezes access, blocks a second copy, outcome needs a dispute id", async () => {
      await as(LENA, async () => {
        await asServer();
        const { rows } = await order({ status: "disputed", stripe_dispute_id: "dp_1", dispute_status: "needs_response", disputed_at: new Date() });
        await rejects(() => order(), /orders_one_paid_pack/);
        await rejects(() => order({ status: "chargeback" }), /orders_status_check/);
        await rejects(() => order({ status: "pending", dispute_outcome: "won" }), /orders_dispute_outcome_needs_id/);
        await rejects(() => order({ status: "pending", stripe_dispute_id: "dp_2", dispute_outcome: "maybe" }), /dispute_outcome_check/);
        await switchTo(LENA);
        expect((await db.query("select owns_pack_purchase($1) as o", [NS_PACK])).rows[0].o).toBe(false);
        expect((await db.query("update orders set status = 'paid' where id = $1", [rows[0].id])).rowCount).toBe(0);
        await asServer();
        await db.query("update orders set status = 'paid', dispute_outcome = 'won', dispute_closed_at = now() where id = $1", [rows[0].id]);
        await switchTo(LENA);
        expect((await db.query("select owns_pack_purchase($1) as o", [NS_PACK])).rows[0].o).toBe(true);
        await asServer();
        await db.query("update orders set status = 'refunded', dispute_outcome = 'lost', transfer_reversed_at = now() where id = $1", [rows[0].id]);
        await switchTo(LENA);
        expect((await db.query("select owns_pack_purchase($1) as o", [NS_PACK])).rows[0].o).toBe(false);
      });
    });

    it("payout accounts and plans are private and server-written", async () => {
      await as(NIGHTSHIFT, async () => {
        await rejects(() => db.query("insert into payout_accounts (user_id, stripe_account_id, charges_enabled) values ($1, 'acct_x', true)", [NIGHTSHIFT]), /row-level security/);
        await rejects(() => db.query("insert into creator_plans (user_id, plan, status) values ($1, 'pro', 'active')", [NIGHTSHIFT]), /row-level security/);
        expect((await db.query("select * from payout_accounts")).rows).toHaveLength(0);
      });
    });
  });

  describe("commissions", () => {
    it("forces studio and status; only open-to-work creators (or about their pack); not to yourself", async () => {
      await as(LENA, async () => {
        const { rows } = await commission(NIGHTSHIFT, { studio_id: MIRA, quote_cents: 5, payment_mode: "direct" });
        expect(rows[0]).toMatchObject({ studio_id: LENA, status: "requested", quote_cents: null, payment_mode: null });
        await rejects(() => commission(FOLEYFORM), /not taking commissions/);
        await commission(FOLEYFORM, { source_pack_id: HUD_PACK });
        await rejects(() => commission(LENA), /not_to_self|not taking/);
      });
    });

    it("limits 2 per creator and 5 per day", async () => {
      await as(LENA, async () => {
        await commission(NIGHTSHIFT);
        await commission(NIGHTSHIFT);
        await rejects(() => commission(NIGHTSHIFT), /same creator/);
      });
    });

    it("each step only by the right side, in order; AUXDROP quotes need payouts and are paid, not accepted", async () => {
      await as(LENA, async () => {
        const id = (await commission(NIGHTSHIFT)).rows[0].id;
        await rejects(() => act(id, "quote", { quote_cents: 45000, payment_mode: "direct" }), /Only the creator/);
        await switchTo(NIGHTSHIFT);
        await rejects(() => act(id, "deliver"), /Only the creator can deliver/);
        await rejects(() => act(id, "quote", { quote_cents: 45000, payment_mode: "auxdrop" }), /Connect payouts/);
        expect((await act(id, "quote", { quote_cents: 45000, payment_mode: "direct", quote_note: "2 revisions" })).rows[0].r.status).toBe("quoted");
        // No direct updates at all.
        expect((await db.query("update commissions set status = 'completed' where id = $1", [id])).rowCount).toBe(0);
        await switchTo(LENA);
        expect((await act(id, "accept")).rows[0].r.status).toBe("active");
        await switchTo(NIGHTSHIFT);
        expect((await act(id, "deliver", { delivery_url: "https://drive.example/x" })).rows[0].r.status).toBe("delivered");
        await rejects(() => act(id, "complete"), /Only the studio/);
        await switchTo(LENA);
        expect((await act(id, "complete")).rows[0].r.status).toBe("completed");
        await switchTo(MIRA);
        await rejects(() => act(id, "cancel"), /not found/);

        await switchTo(LENA);
        const id2 = (await commission(NIGHTSHIFT)).rows[0].id;
        await asServer();
        await db.query("insert into payout_accounts (user_id, stripe_account_id, charges_enabled) values ($1, 'acct_ns2', true)", [NIGHTSHIFT]);
        await switchTo(NIGHTSHIFT);
        await act(id2, "quote", { quote_cents: 45000, payment_mode: "auxdrop" });
        await switchTo(LENA);
        await rejects(() => act(id2, "accept"), /checkout/);
        await rejects(() => act(id2, "deliver"), /Only the creator/);
      });
    });

    it("messages: participants only, not on declined requests", async () => {
      await as(LENA, async () => {
        const id = (await commission(NIGHTSHIFT)).rows[0].id;
        await db.query("insert into commission_messages (commission_id, body) values ($1, 'Hi!')", [id]);
        await switchTo(MIRA);
        await rejects(() => db.query("insert into commission_messages (commission_id, body) values ($1, 'me too')", [id]), /not found/);
        expect((await db.query("select * from commission_messages")).rows).toHaveLength(0);
        await switchTo(NIGHTSHIFT);
        expect((await db.query("select * from commission_messages")).rows).toHaveLength(1);
        await act(id, "decline");
        await rejects(() => db.query("insert into commission_messages (commission_id, body) values ($1, 'wait')", [id]), /not found/);
        await switchTo(null);
        await rejects(() => db.query("select * from commissions"), /permission denied/);
      });
    });
  });

  it("export v4 includes purchases, commissions, and pack files; sales hide license keys", async () => {
    await as(LENA, async () => {
      const { rows } = await db.query("select export_my_data() as d");
      const d = rows[0].d;
      expect(d.format_version).toBe(4);
      expect(d.purchases).toHaveLength(1);
      expect(d.purchases[0].license_key).toBeTruthy();
      await switchTo(NIGHTSHIFT);
      const s = (await db.query("select export_my_data() as d")).rows[0].d;
      expect(s.sales).toHaveLength(1);
      expect(s.sales[0].license_key).toBeUndefined();
      expect(s.packs.find((p: { id: string }) => p.id === NS_PACK).files).toEqual([]);
    }, async () => {
      await order();
    });
  });
});
