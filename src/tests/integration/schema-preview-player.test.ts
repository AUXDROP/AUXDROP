/**
 * Migration 20261217000000_preview_player: audio_media.waveform_peaks and
 * loop points, their CHECKs, and publish_project() storing them.
 * Runs only when TEST_DATABASE_URL is set (npm run test:db).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Client } from "pg";
import { randomUUID } from "node:crypto";

const url = process.env.TEST_DATABASE_URL;
const NIGHTSHIFT = "00000000-0000-4000-a000-000000000001";

describe.skipIf(!url)("preview player schema", () => {
  let db: Client;

  async function as<T>(uid: string, fn: () => Promise<T>): Promise<T> {
    await db.query("begin");
    try {
      await db.query("set local role authenticated");
      await db.query("select set_config('request.jwt.claim.sub', $1, true)", [uid]);
      return await fn();
    } finally {
      await db.query("rollback");
    }
  }

  function payload(extra: Record<string, unknown>) {
    const id = randomUUID();
    return {
      id,
      slug: `lab-${id.slice(0, 8)}`,
      title: "Lab",
      category: "sfx",
      ai_disclosure: "Human-Performed",
      cover_image_path: `${NIGHTSHIFT}/${id}-cover.png`,
      audio: [
        {
          variant: "primary",
          label: "Main",
          storage_path: `${NIGHTSHIFT}/${id}/primary-abc.wav`,
          mime_type: "audio/wav",
          file_size_bytes: 1000,
          duration_seconds: 4,
          ...extra,
        },
      ],
    };
  }
  const publish = (p: unknown) => db.query("select publish_project($1::jsonb) as r", [JSON.stringify(p)]);

  beforeAll(async () => {
    db = new Client({ connectionString: url });
    await db.connect();
  });
  afterAll(async () => db?.end());

  it("publish_project stores peaks and loop points", async () => {
    await as(NIGHTSHIFT, async () => {
      const peaks = Array.from({ length: 800 }, (_, i) => i % 101);
      const p = payload({ waveform_peaks: peaks, loop_start_seconds: 0.5, loop_end_seconds: 3.5 });
      await publish(p);
      const { rows } = await db.query("select waveform_peaks, loop_start_seconds, loop_end_seconds from audio_media where project_id = $1", [p.id]);
      expect(rows[0].waveform_peaks).toEqual(peaks);
      expect(rows[0].loop_start_seconds).toBe(0.5);
      expect(rows[0].loop_end_seconds).toBe(3.5);
    });
  });

  it("leaves both NULL when not given", async () => {
    await as(NIGHTSHIFT, async () => {
      const p = payload({});
      await publish(p);
      const { rows } = await db.query("select waveform_peaks, loop_start_seconds from audio_media where project_id = $1", [p.id]);
      expect(rows[0]).toEqual({ waveform_peaks: null, loop_start_seconds: null });
    });
  });

  it.each([
    ["too few peaks", { waveform_peaks: [1, 2, 3] }],
    ["too many peaks", { waveform_peaks: new Array(801).fill(1) }],
    ["peak over 100", { waveform_peaks: [...new Array(20).fill(1), 101] }],
    ["negative peak", { waveform_peaks: [...new Array(20).fill(1), -1] }],
    ["loop end before start", { loop_start_seconds: 2, loop_end_seconds: 1 }],
    ["loop past the file", { loop_start_seconds: 0, loop_end_seconds: 9 }],
    ["only a loop start", { loop_start_seconds: 1 }],
  ])("rejects %s", async (_name, extra) => {
    await as(NIGHTSHIFT, async () => {
      await expect(publish(payload(extra))).rejects.toThrow();
    });
  });

  it("seed audio has stored peaks", async () => {
    const { rows } = await db.query("select count(*)::int as n from audio_media where variant <> 'stem' and waveform_peaks is null and project_id::text like '00000000-0000-4000-b000-%'");
    expect(rows[0].n).toBe(0);
  });

  it("profiles.hourly_rate_usd accepts 1..1000 or null", async () => {
    await as(NIGHTSHIFT, async () => {
      await db.query("update profiles set hourly_rate_usd = 65 where id = $1", [NIGHTSHIFT]);
      await db.query("update profiles set hourly_rate_usd = null where id = $1", [NIGHTSHIFT]);
    });
    for (const bad of [0, 1001]) {
      await as(NIGHTSHIFT, async () => {
        await expect(db.query("update profiles set hourly_rate_usd = $2 where id = $1", [NIGHTSHIFT, bad])).rejects.toThrow(/profiles_hourly_rate/);
      });
    }
  });

  describe("apply_pack_file_metadata()", () => {
    async function withFiles<T>(fn: (pack: { id: string; creator_id: string }, ids: string[]) => Promise<T>) {
      await db.query("begin");
      try {
        const { rows } = await db.query("select id, creator_id from packs order by created_at limit 1");
        const pack = rows[0];
        const ids: string[] = [];
        for (const name of ["A.wav", "B.wav"]) {
          const id = randomUUID();
          await db.query(
            `insert into pack_files (id, pack_id, creator_id, storage_path, original_name, display_name, file_size_bytes, duration_seconds, sample_rate_hz, bit_depth, channels)
             values ($1, $2, $3, $4, $5, $5, 1000, 1, 48000, 24, 2)`,
            [id, pack.id, pack.creator_id, `${pack.creator_id}/${pack.id}/${id}.wav`, name],
          );
          ids.push(id);
        }
        await db.query("set local role authenticated");
        await db.query("select set_config('request.jwt.claim.sub', $1, true)", [pack.creator_id]);
        return await fn(pack, ids);
      } finally {
        await db.query("rollback");
      }
    }
    const apply = (pack: string, rows: unknown) => db.query("select apply_pack_file_metadata($1, $2::jsonb) as n", [pack, JSON.stringify(rows)]);

    it("updates only the given fields of every row", async () => {
      await withFiles(async (pack, [a, b]) => {
        const r = await apply(pack.id, [
          { id: a, display_name: "Alpha", bpm: 120, musical_key: "C", tags: ["ui", "click"] },
          { id: b, folder: "Loops", loopable: true, ucs_cat_id: null },
        ]);
        expect(r.rows[0].n).toBe(2);
        const { rows } = await db.query("select display_name, folder, bpm, musical_key, tags, loopable from pack_files where id = any($1) order by original_name", [[a, b]]);
        expect(rows[0]).toMatchObject({ display_name: "Alpha", folder: "", bpm: 120, musical_key: "C", tags: ["ui", "click"], loopable: false });
        expect(rows[1]).toMatchObject({ display_name: "B.wav", folder: "Loops", bpm: null, tags: [], loopable: true });
      });
    });

    it("is all-or-nothing: one bad row rolls back the rest", async () => {
      await withFiles(async (pack, [a, b]) => {
        await db.query("savepoint s");
        await expect(apply(pack.id, [{ id: a, display_name: "Alpha" }, { id: b, bpm: 9000 }])).rejects.toThrow(/pack_files_bpm/);
        await db.query("rollback to savepoint s");
        await expect(apply(pack.id, [{ id: a, display_name: "Alpha" }, { id: randomUUID(), display_name: "Ghost" }])).rejects.toThrow(/not in this pack/);
        await db.query("rollback to savepoint s");
        await expect(apply(pack.id, [{ id: a, tags: ["BAD!"] }])).rejects.toThrow(/pack_files_tags/);
        await db.query("rollback to savepoint s");
        const { rows } = await db.query("select display_name from pack_files where id = $1", [a]);
        expect(rows[0].display_name).toBe("A.wav");
      });
    });

    it("refuses someone else's pack", async () => {
      await withFiles(async (pack, [a]) => {
        const other = pack.creator_id === NIGHTSHIFT ? "00000000-0000-4000-a000-000000000002" : NIGHTSHIFT;
        await db.query("select set_config('request.jwt.claim.sub', $1, true)", [other]);
        await expect(apply(pack.id, [{ id: a, display_name: "Mine" }])).rejects.toThrow(/own packs/);
      });
    });
  });
});
