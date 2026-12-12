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
});
