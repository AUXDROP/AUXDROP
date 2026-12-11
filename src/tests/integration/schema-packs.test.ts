/**
 * Stage 3 + 4 (migration 20261213000000_packs_inquiries): https-only pack
 * store links, structured creator-tested labels, studio inquiries (privacy,
 * reply address, limits, blocks), admin label removal, search.
 * Runs only when TEST_DATABASE_URL is set (npm run test:db).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Client } from "pg";
import { randomUUID } from "node:crypto";

const url = process.env.TEST_DATABASE_URL;
const NIGHTSHIFT = "00000000-0000-4000-a000-000000000001"; // open to work
const LENA = "00000000-0000-4000-a000-000000000002"; // open to work
const FOLEYFORM = "00000000-0000-4000-a000-000000000003"; // not open to work, has a seed pack
const MIRA = "00000000-0000-4000-a000-000000000005";
const NS_PROJECT = "00000000-0000-4000-b000-000000000001";
const LENA_PROJECT = "00000000-0000-4000-b000-000000000002";
const HUD_PACK = "00000000-0000-4000-8c00-000000000001"; // foleyform's
const NS_PACK = "00000000-0000-4000-8c00-000000000002"; // nightshift's

describe.skipIf(!url)("stage 3/4: packs + inquiries schema", () => {
  let db: Client;

  async function as<T>(uid: string | null, fn: () => Promise<T>, admins: string[] = []): Promise<T> {
    await db.query("begin");
    try {
      for (const a of admins) await db.query("insert into admin_users (user_id) values ($1)", [a]);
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
  async function rejects(run: () => Promise<unknown>, pattern: RegExp) {
    await db.query("savepoint expect_fail");
    try {
      await expect(run()).rejects.toThrow(pattern);
    } finally {
      await db.query("rollback to savepoint expect_fail");
    }
  }

  const pack = (extra: Record<string, unknown> = {}) => ({
    id: randomUUID(),
    slug: `kit-${randomUUID().slice(0, 8)}`,
    title: "Blaster Kit",
    category: "sfx",
    cover_image_path: "/seed/art/after-hours-tape.jpg",
    store_url: "https://nightshift.itch.io/blaster-kit",
    license_type: "royalty_free_unlimited",
    rights_confirmed: true,
    ai_disclosure: "Human-Performed",
    file_formats: ["wav"],
    items: [NS_PROJECT],
    deliverables: [],
    ...extra,
  });
  const savePack = (p: unknown) => db.query("select save_pack($1::jsonb) as r", [JSON.stringify(p)]);
  const label = (extra: Record<string, unknown> = {}) => ({ target: "unity", engine_version: "6.0", tested_on: "2026-11-20", attested: true, ...extra });

  const inquiry = (recipient: string, extra: Record<string, unknown> = {}) => {
    const row = { recipient_id: recipient, kind: "commission", subject: "UI set", message: "We need forty UI sounds for a roguelike deckbuilder.", reply_email: "spoof@evil.test", ...extra };
    const cols = Object.keys(row);
    return db.query(`insert into inquiries (${cols.join(", ")}) values (${cols.map((_, i) => `$${i + 1}`).join(", ")}) returning *`, Object.values(row));
  };

  beforeAll(async () => {
    db = new Client({ connectionString: url });
    await db.connect();
  });
  afterAll(async () => db?.end());

  describe("packs", () => {
    it("seed packs are public with their preview items", async () => {
      await as(null, async () => {
        const { rows } = await db.query("select p.slug, count(i.*)::int as n from packs p join pack_items i on i.pack_id = p.id group by p.slug order by p.slug");
        expect(rows.length).toBeGreaterThanOrEqual(3);
        expect(rows.every((r) => r.n >= 1)).toBe(true);
      });
    });

    it("saves a pack with structured labels (engine + version + date + attestation)", async () => {
      await as(NIGHTSHIFT, async () => {
        const p = pack({ deliverables: [label(), label({ target: "fmod", engine_version: " 2.02 " })] });
        await savePack(p);
        const { rows } = await db.query("select target, engine_version, tested_on::text from pack_deliverables where pack_id = $1 order by target", [p.id]);
        expect(rows).toEqual([
          { target: "fmod", engine_version: "2.02", tested_on: "2026-11-20" },
          { target: "unity", engine_version: "6.0", tested_on: "2026-11-20" },
        ]);
        // Exact engine match for studio filters.
        const { rows: unity } = await db.query("select distinct pack_id from pack_deliverables where target = 'unity'");
        expect(unity.map((r) => r.pack_id)).toContain(p.id);
      });
    });

    it.each(["javascript:alert(1)", "http://nightshift.itch.io/x", "data:text/html,hi", "https://has space.com", "ftp://x.com/a"])(
      "rejects store link %s",
      async (store_url) => {
        await as(NIGHTSHIFT, async () => {
          await rejects(() => savePack(pack({ store_url })), /store_url|check constraint/i);
        });
      },
    );

    it("rejects labels without a version, an attestation, a known engine, or with a future date", async () => {
      await as(NIGHTSHIFT, async () => {
        await rejects(() => savePack(pack({ deliverables: [label({ engine_version: "" })] })), /engine_version|check/i);
        await rejects(() => savePack(pack({ deliverables: [label({ engine_version: null })] })), /null|engine_version/i);
        await rejects(() => savePack(pack({ deliverables: [label({ attested: false })] })), /attested|check/i);
        await rejects(() => savePack(pack({ deliverables: [label({ target: "unity 6" })] })), /target|check/i);
        await rejects(() => savePack(pack({ deliverables: [label({ tested_on: "2999-01-01" })] })), /future/i);
        await rejects(() => savePack(pack({ deliverables: [label(), label({ engine_version: "2022.3" })] })), /duplicate|unique/i);
      });
    });

    it("previews must be the owner's published projects; covers stay in the owner's folder", async () => {
      await as(NIGHTSHIFT, async () => {
        await rejects(() => savePack(pack({ items: [LENA_PROJECT] })), /own published projects/);
        await rejects(() => savePack(pack({ cover_image_path: `${LENA}/x.png` })), /own images/);
        await rejects(() => savePack(pack({ items: [] })), /1 to 12/);
      });
    });

    it("only the owner edits or deletes a pack", async () => {
      await as(LENA, async () => {
        await rejects(() => savePack(pack({ id: NS_PACK, items: [LENA_PROJECT], cover_image_path: `${LENA}/x.png` })), /own packs|duplicate|policy/i);
        const del = await db.query("delete from packs where id = $1", [NS_PACK]);
        expect(del.rowCount).toBe(0);
      });
    });

    it("admins remove a misleading label and it is logged", async () => {
      await as(
        MIRA,
        async () => {
          await switchTo(NIGHTSHIFT);
          const p = pack({ deliverables: [label()] });
          await savePack(p);
          const { rows } = await db.query("select id from pack_deliverables where pack_id = $1", [p.id]);
          await rejects(() => db.query("select remove_pack_label($1, 'x')", [rows[0].id]), /Admins only/);
          await switchTo(MIRA);
          await db.query("select remove_pack_label($1, 'not tested')", [rows[0].id]);
          const left = await db.query("select count(*)::int as n from pack_deliverables where pack_id = $1", [p.id]);
          expect(left.rows[0].n).toBe(0);
          const log = await db.query("select action, target_type from moderation_actions where target_id = $1", [p.id]);
          expect(log.rows).toEqual([{ action: "label_remove", target_type: "pack" }]);
        },
        [MIRA],
      );
    });

    it("search finds packs", async () => {
      await as(null, async () => {
        const { rows } = await db.query("select * from search_catalog('hud', 24)");
        expect(rows).toContainEqual(expect.objectContaining({ kind: "pack", id: HUD_PACK }));
      });
    });
  });

  describe("inquiries", () => {
    it("forces sender and reply address from the account; no creator email is stored", async () => {
      await as(LENA, async () => {
        const { rows } = await inquiry(NIGHTSHIFT, { sender_id: MIRA, email_status: "sent", read_at: "2020-01-01" });
        expect(rows[0]).toMatchObject({ sender_id: LENA, reply_email: "lena-mixes@seed.auxdrop.invalid", email_status: "pending", read_at: null });
        expect(JSON.stringify(rows[0])).not.toContain("nightshift@seed.auxdrop.invalid");
        const cols = await db.query("select column_name from information_schema.columns where table_schema = 'public' and table_name in ('profiles','inquiries') and column_name ~ 'email$'");
        expect(cols.rows.map((r) => r.column_name)).toEqual(["reply_email"]);
      });
    });

    it("limits a studio to 2 per creator and 10 per day", async () => {
      await as(MIRA, async () => {
        await inquiry(NIGHTSHIFT);
        await inquiry(NIGHTSHIFT);
        await rejects(() => inquiry(NIGHTSHIFT), /same creator/);
        // Fill up to 10 with rows inserted as the server (no auth.uid(), so the trigger skips its checks).
        await db.query("reset role");
        await db.query("select set_config('request.jwt.claim.sub', '', true)");
        for (let i = 0; i < 8; i++) {
          await db.query(
            "insert into inquiries (sender_id, recipient_id, kind, subject, message, reply_email) values ($1, $2, 'question', 'Hello', 'A question about your work, thanks.', 'x@y.z')",
            [MIRA, i % 2 ? LENA : FOLEYFORM],
          );
        }
        await switchTo(MIRA);
        await rejects(() => inquiry(LENA), /10 inquiries per day/);
      });
    });

    it("reaches only open-to-work creators, or about their own pack; blocked senders are refused", async () => {
      await as(LENA, async () => {
        await rejects(() => inquiry(FOLEYFORM), /not taking inquiries/);
        await inquiry(FOLEYFORM, { kind: "license", pack_id: HUD_PACK });
        await rejects(() => inquiry(FOLEYFORM, { pack_id: NS_PACK }), /Pack not found/);
        await rejects(() => inquiry(LENA), /not_to_self|check constraint/);
        await rejects(() => inquiry(NIGHTSHIFT, { project_url: "javascript:alert(1)" }), /project_url|check/);
        await switchTo(NIGHTSHIFT);
        await db.query("insert into inquiry_blocks (blocker_id, blocked_id) values ($1, $2)", [NIGHTSHIFT, LENA]);
        await switchTo(LENA);
        await rejects(() => inquiry(NIGHTSHIFT), /not taking inquiries/);
      });
    });

    it("only sender and recipient read it; the recipient can only mark it read", async () => {
      await as(LENA, async () => {
        const { rows } = await inquiry(NIGHTSHIFT);
        const id = rows[0].id;
        await switchTo(MIRA);
        expect((await db.query("select * from inquiries where id = $1", [id])).rowCount).toBe(0);
        await switchTo(null);
        await rejects(() => db.query("select * from inquiries"), /permission denied/);
        await switchTo(NIGHTSHIFT);
        await db.query("update inquiries set read_at = now(), message = 'tampered message text here', reply_email = 'x@y.z' where id = $1", [id]);
        const r = await db.query("select message, reply_email, read_at from inquiries where id = $1", [id]);
        expect(r.rows[0].message).not.toMatch(/tampered/);
        expect(r.rows[0].reply_email).toBe("lena-mixes@seed.auxdrop.invalid");
        expect(r.rows[0].read_at).not.toBeNull();
        await switchTo(LENA);
        const upd = await db.query("update inquiries set read_at = now() where id = $1", [id]);
        expect(upd.rowCount).toBe(0);
      });
    });
  });
});
