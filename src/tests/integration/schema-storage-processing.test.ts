/**
 * Migration 20261218500000_storage_processing: per-file storage backend,
 * preview + loudness columns (server-written only), processing_jobs RLS and
 * one-active-job rule, Opus in project-audio.
 * Runs only when TEST_DATABASE_URL is set (npm run test:db).
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { Client } from "pg";
import { randomUUID } from "node:crypto";

const url = process.env.TEST_DATABASE_URL;
const NIGHTSHIFT = "00000000-0000-4000-a000-000000000001"; // owns NS_PACK
const LENA = "00000000-0000-4000-a000-000000000002";
const NS_PACK = "00000000-0000-4000-8c00-000000000002";

describe.skipIf(!url)("storage + processing schema", () => {
  let db: Client;
  let audioId: string;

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
  async function server<T>(fn: () => Promise<T>): Promise<T> {
    await db.query("begin");
    try {
      return await fn();
    } finally {
      await db.query("rollback");
    }
  }
  async function rejects(run: () => Promise<unknown>, pattern: RegExp) {
    await db.query("savepoint expect_fail");
    try {
      await expect(run()).rejects.toThrow(pattern);
    } finally {
      await db.query("rollback to savepoint expect_fail");
    }
  }
  const preview = (job = randomUUID()) => ({ mp3: `${NIGHTSHIFT}/previews/${audioId}/${job}.mp3`, opus: `${NIGHTSHIFT}/previews/${audioId}/${job}.opus` });
  const insertJob = (extra: Record<string, unknown> = {}) => {
    const row = { subject_type: "audio_media", subject_id: audioId, creator_id: NIGHTSHIFT, kind: "preview", ...extra };
    const cols = Object.keys(row);
    return db.query(`insert into processing_jobs (${cols.join(", ")}) values (${cols.map((_, i) => `$${i + 1}`).join(", ")}) returning *`, Object.values(row));
  };

  beforeAll(async () => {
    db = new Client({ connectionString: url });
    await db.connect();
    const { rows } = await db.query(
      "select a.id from audio_media a join projects p on p.id = a.project_id where p.creator_id = $1 and a.variant = 'primary' limit 1",
      [NIGHTSHIFT],
    );
    audioId = rows[0].id;
  });
  afterAll(async () => db?.end());

  it("existing rows default to Supabase storage and have no preview", async () => {
    const { rows } = await db.query("select count(*)::int as n from pack_files where storage_backend <> 'supabase'");
    expect(rows[0].n).toBe(0);
    const a = (await db.query("select preview_mp3_path, preview_storage, integrated_lufs from audio_media where id = $1", [audioId])).rows[0];
    expect(a).toEqual({ preview_mp3_path: null, preview_storage: null, integrated_lufs: null });
  });

  it("the server can store a preview; paths and storage are checked", async () => {
    await server(async () => {
      const p = preview();
      await db.query(
        "update audio_media set preview_mp3_path = $2, preview_opus_path = $3, preview_storage = 'r2', integrated_lufs = -23.44, true_peak_db = -1.04 where id = $1",
        [audioId, p.mp3, p.opus],
      );
      const row = (await db.query("select integrated_lufs, preview_storage from audio_media where id = $1", [audioId])).rows[0];
      expect(row).toEqual({ integrated_lufs: "-23.4", preview_storage: "r2" });
      await rejects(() => db.query("update audio_media set preview_mp3_path = 'elsewhere/x.mp3' where id = $1", [audioId]), /audio_media_preview/);
      await rejects(() => db.query("update audio_media set preview_storage = 's3' where id = $1", [audioId]), /audio_media_preview/);
      await rejects(() => db.query("update audio_media set preview_storage = null where id = $1", [audioId]), /audio_media_preview/);
      await rejects(() => db.query("update audio_media set integrated_lufs = 40 where id = $1", [audioId]), /audio_media_loudness/);
    });
  });

  it("creators can't write preview or loudness columns on their own audio", async () => {
    await as(NIGHTSHIFT, async () => {
      const p = preview();
      await db.query("update audio_media set label = 'Renamed', preview_mp3_path = $2, preview_storage = 'supabase', integrated_lufs = -1 where id = $1", [audioId, p.mp3]);
      const row = (await db.query("select label, preview_mp3_path, integrated_lufs from audio_media where id = $1", [audioId])).rows[0];
      expect(row).toEqual({ label: "Renamed", preview_mp3_path: null, integrated_lufs: null });
    });
  });

  it("pack files: creators pick the backend on insert, but can't move files or fake loudness later", async () => {
    await as(NIGHTSHIFT, async () => {
      const id = randomUUID();
      await db.query(
        `insert into pack_files (id, pack_id, storage_path, original_name, display_name, file_size_bytes, duration_seconds, sample_rate_hz, bit_depth, channels, storage_backend, integrated_lufs)
         values ($1, $2, $3, 'a.wav', 'A', 1000, 1.5, 48000, 24, 2, 'r2', -3)`,
        [id, NS_PACK, `${NIGHTSHIFT}/${NS_PACK}/${id}.wav`],
      );
      let row = (await db.query("select storage_backend, integrated_lufs from pack_files where id = $1", [id])).rows[0];
      expect(row).toEqual({ storage_backend: "r2", integrated_lufs: null });
      await db.query("update pack_files set storage_backend = 'supabase', integrated_lufs = -10, display_name = 'B' where id = $1", [id]);
      row = (await db.query("select storage_backend, integrated_lufs, display_name from pack_files where id = $1", [id])).rows[0];
      expect(row).toEqual({ storage_backend: "r2", integrated_lufs: null, display_name: "B" });
      await rejects(
        () =>
          db.query(
            `insert into pack_files (pack_id, storage_path, original_name, display_name, file_size_bytes, duration_seconds, sample_rate_hz, bit_depth, channels, storage_backend)
             values ($1, $2, 'a.wav', 'A', 1000, 1.5, 48000, 24, 2, 'gcs')`,
            [NS_PACK, `${NIGHTSHIFT}/${NS_PACK}/${randomUUID()}.wav`],
          ),
        /pack_files_storage_backend/,
      );
    });
  });

  it("processing_jobs: only the server writes; creators read their own; anon sees nothing", async () => {
    await db.query("begin");
    try {
      await insertJob();
      await db.query("set local role authenticated");
      await db.query("select set_config('request.jwt.claim.sub', $1, true)", [NIGHTSHIFT]);
      expect((await db.query("select count(*)::int as n from processing_jobs")).rows[0].n).toBe(1);
      await rejects(() => insertJob(), /permission denied/);
      await rejects(() => db.query("update processing_jobs set status = 'done'"), /permission denied/);
      await db.query("select set_config('request.jwt.claim.sub', $1, true)", [LENA]);
      expect((await db.query("select count(*)::int as n from processing_jobs")).rows[0].n).toBe(0);
      await db.query("set local role anon");
      await rejects(() => db.query("select * from processing_jobs"), /permission denied/);
    } finally {
      await db.query("rollback");
    }
  });

  it("one queued/processing job per subject; finished ones don't block; kind must match the subject", async () => {
    await server(async () => {
      const first = (await insertJob()).rows[0];
      await rejects(() => insertJob(), /processing_jobs_one_active/);
      await db.query("update processing_jobs set status = 'failed' where id = $1", [first.id]);
      const second = (await insertJob({ status: "processing" })).rows[0];
      expect(second.attempts).toBe(1);
      await rejects(() => insertJob({ subject_id: randomUUID(), kind: "analyze" }), /processing_jobs_kind_matches/);
      await rejects(() => insertJob({ subject_id: randomUUID(), status: "lost" }), /check/);
    });
  });

  it("deleting the audio removes its jobs", async () => {
    await server(async () => {
      await insertJob();
      await db.query("delete from audio_media where id = $1", [audioId]);
      expect((await db.query("select count(*)::int as n from processing_jobs where subject_id = $1", [audioId])).rows[0].n).toBe(0);
    });
  });

  it("project-audio accepts Opus previews", async () => {
    const { rows } = await db.query("select allowed_mime_types from storage.buckets where id = 'project-audio'");
    expect(rows[0].allowed_mime_types).toContain("audio/ogg");
  });
});
