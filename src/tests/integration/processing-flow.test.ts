// @vitest-environment node
/**
 * Processing pipeline end to end, with a fake FFmpeg worker (HTTP, verifies
 * the app's signature, uploads through the presigned URLs, calls back signed)
 * and a fake S3 standing in for R2. Also the Supabase → R2 copy tool.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createServer, type Server } from "node:http";
import { randomUUID } from "node:crypto";
import { createS3Client } from "@/lib/storage/s3";
import { createR2Store, type ObjectStore } from "@/lib/storage/objects";
import { migrateBatch, type MigrationItem } from "@/lib/storage/migrate";
import { createHttpDispatcher } from "@/lib/processing/runtime";
import { SIGNATURE_HEADER, signBody, verifyBody } from "@/lib/processing/signature";
import {
  backfill,
  enqueue,
  handleCallback,
  MAX_ATTEMPTS,
  type JobRow,
  type ProcessingDeps,
  type ProcessingStore,
  type StorageAccess,
  type Subject,
  type WorkerRequest,
} from "@/lib/processing/service";
import { startFakeS3, type FakeS3 } from "../helpers/fake-s3";

const SECRET = "processing-secret";
const CREATOR = "00000000-0000-4000-a000-000000000001";

/** In-memory processing_jobs + audio_media/pack_files facts, with the DB's one-active-job rule. */
function memoryStore() {
  const jobs = new Map<string, JobRow & { error?: string | null; result?: unknown }>();
  const audio = new Map<string, { previewMp3: string | null; previewOpus: string | null; storage: "supabase" | "r2" | null; lufs: number | null; peaks: number[] | null }>();
  const packs = new Map<string, { lufs: number | null; truePeak: number | null }>();
  const subjects: Subject[] = [];
  const store: ProcessingStore = {
    async activeJob(type, id) {
      return [...jobs.values()].find((j) => j.subjectType === type && j.subjectId === id && (j.status === "queued" || j.status === "processing")) ?? null;
    },
    async failedAttempts(type, id) {
      return [...jobs.values()].filter((j) => j.subjectType === type && j.subjectId === id && j.status === "failed").length;
    },
    async insertJob(j) {
      if (await store.activeJob(j.subjectType, j.subjectId)) return false;
      jobs.set(j.id, { ...j, status: "queued", updatedAt: new Date().toISOString() });
      return true;
    },
    async updateJob(id, patch) {
      const j = jobs.get(id)!;
      jobs.set(id, { ...j, status: patch.status, error: patch.error ?? j.error, result: patch.result ?? j.result, updatedAt: new Date().toISOString() });
    },
    async getJob(id) {
      return jobs.get(id) ?? null;
    },
    async applyPreview(id, v) {
      const row = audio.get(id);
      if (!row) return null;
      const prev = [row.previewMp3, row.previewOpus].filter((p): p is string => !!p);
      audio.set(id, { previewMp3: v.mp3Path, previewOpus: v.opusPath, storage: v.storage, lufs: v.lufs, peaks: v.peaks });
      return { previous: prev.length && row.storage ? { storage: row.storage, paths: prev } : null };
    },
    async applyAnalysis(id, v) {
      if (!packs.has(id)) return false;
      packs.set(id, { lufs: v.lufs, truePeak: v.truePeak });
      return true;
    },
    async unprocessed(limit) {
      const out: Subject[] = [];
      for (const s of subjects) {
        const done = s.type === "audio_media" ? !!audio.get(s.id)?.previewMp3 : packs.get(s.id)?.lufs != null;
        if (!done && !(await store.activeJob(s.type, s.id)) && (await store.failedAttempts(s.type, s.id)) < MAX_ATTEMPTS) out.push(s);
      }
      return out.slice(0, limit);
    },
    async stale(before) {
      return [...jobs.values()].filter((j) => (j.status === "queued" || j.status === "processing") && new Date(j.updatedAt) < before);
    },
  };
  return { store, jobs, audio, packs, subjects };
}

/** Fake worker: checks the signature, fetches the input, PUTs outputs, and calls back (signed) through `deliver`. */
function fakeWorker(behaviour: { fail?: string; peaks?: number[] } = {}) {
  const received: WorkerRequest[] = [];
  let deliver: (raw: string, sig: string) => Promise<number> = async () => 500;
  const server: Server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", async () => {
      const raw = Buffer.concat(chunks).toString();
      if (!verifyBody(raw, String(req.headers[SIGNATURE_HEADER] ?? ""), SECRET)) {
        res.writeHead(401);
        return res.end();
      }
      const job = JSON.parse(raw) as WorkerRequest;
      received.push(job);
      res.writeHead(202);
      res.end();
      const input = await fetch(job.input.url);
      const bytes = new Uint8Array(await input.arrayBuffer());
      let payload: object;
      if (behaviour.fail || !input.ok) {
        payload = { jobId: job.jobId, status: "failed", error: behaviour.fail ?? `input ${input.status}` };
      } else {
        const outputs: Record<string, { bytes: number }> = {};
        for (const [k, o] of Object.entries(job.outputs)) {
          const body = new TextEncoder().encode(`${k}:${bytes.length}`);
          const put = await fetch(o!.url, { method: "PUT", headers: { "content-type": o!.contentType, "x-upsert": "true" }, body });
          if (put.ok) outputs[k] = { bytes: body.length };
        }
        payload = {
          jobId: job.jobId,
          status: "done",
          result: {
            probe: { codec: "pcm_s24le", sampleRate: 48000, channels: 2, bitDepth: 24, durationSeconds: 4 },
            loudness: { inputI: -23.44, inputTP: -3.06, inputLRA: 2, outputI: -15.02, outputTP: -1.1 },
            peaks: behaviour.peaks ?? Array.from({ length: 800 }, (_, i) => i % 101),
            outputs,
            warnings: [],
          },
        };
      }
      const body = JSON.stringify(payload);
      await deliver(body, signBody(body, SECRET));
    });
  });
  return {
    received,
    server,
    setDeliver(fn: typeof deliver) {
      deliver = fn;
    },
    async start() {
      await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
      const a = server.address();
      return `http://127.0.0.1:${typeof a === "object" && a ? a.port : 0}`;
    },
    close: () => new Promise<void>((r) => server.close(() => r())),
  };
}

describe("processing pipeline (fake worker + fake R2)", () => {
  let s3: FakeS3;
  let r2: ObjectStore;
  beforeAll(async () => {
    s3 = await startFakeS3();
    r2 = createR2Store(createS3Client({ ...s3.creds, endpoint: s3.endpoint, bucket: s3.bucket }), "https://cdn.test");
  });
  afterAll(async () => s3?.close());

  const access = (): StorageAccess => ({
    previewStorage: () => "r2",
    inputUrl: async (input) => (await r2.signedUrl(input.bucket, input.path, 3600))!,
    uploadUrl: async (_s, bucket, path) => (await r2.uploadTarget(bucket, path)).uploadUrl,
    remove: (_s, bucket, paths) => r2.remove(bucket, paths),
  });

  async function setup(behaviour?: Parameters<typeof fakeWorker>[0]) {
    const mem = memoryStore();
    const worker = fakeWorker(behaviour);
    const url = await worker.start();
    const deps: ProcessingDeps = { store: mem.store, storage: access(), dispatcher: createHttpDispatcher({ workerUrl: url, secret: SECRET }), callbackUrl: "https://app.test/api/processing/callback" };
    // The callback route: verify, then handleCallback.
    const callbacks: { status: number; body: string }[] = [];
    let settle: () => void = () => {};
    worker.setDeliver(async (raw, sig) => {
      const status = !verifyBody(raw, sig, SECRET) ? 401 : await handleCallback(deps, JSON.parse(raw)).then((r) => (r.ok ? 200 : r.status));
      callbacks.push({ status, body: raw });
      settle();
      return status;
    });
    const nextCallback = () => new Promise<void>((r) => (settle = r));
    return { mem, worker, deps, callbacks, nextCallback };
  }

  async function seedAudio(mem: ReturnType<typeof memoryStore>) {
    const id = randomUUID();
    const path = `${CREATOR}/${randomUUID()}/primary-x.wav`;
    await r2.put("project-audio", path, new Uint8Array(4096), "audio/wav");
    mem.audio.set(id, { previewMp3: null, previewOpus: null, storage: null, lufs: null, peaks: null });
    const subject: Subject = { type: "audio_media", id, creatorId: CREATOR, profile: "sfx", input: { storage: "r2", bucket: "project-audio", path } };
    mem.subjects.push(subject);
    return subject;
  }

  it("preview job: worker gets signed URLs, uploads MP3 + Opus, and the callback stores preview, loudness, peaks", async () => {
    const { mem, worker, deps, callbacks, nextCallback } = await setup();
    try {
      const subject = await seedAudio(mem);
      const done = nextCallback();
      const r = await enqueue(deps, subject);
      expect(r.queued).toBe(true);
      await done;
      const job = worker.received[0]!;
      expect(job).toMatchObject({ kind: "preview", profile: "sfx", target: { integratedLufs: -15, truePeakDb: -1 }, callbackUrl: deps.callbackUrl });
      expect(Object.keys(job.outputs)).toEqual(["mp3", "opus"]);
      expect(callbacks[0]!.status).toBe(200);
      const row = mem.audio.get(subject.id)!;
      expect(row).toMatchObject({ storage: "r2", lufs: -23.4 });
      expect(row.peaks).toHaveLength(800);
      expect(s3.objects.get(`project-audio/${row.previewMp3}`)?.body.toString()).toBe("mp3:4096");
      expect(s3.objects.get(`project-audio/${row.previewOpus}`)?.type).toBe("audio/ogg");
      expect(mem.jobs.get(r.queued ? r.jobId : "")!.status).toBe("done");

      // A replayed callback changes nothing.
      const again = await handleCallback(deps, JSON.parse(callbacks[0]!.body));
      expect(again).toEqual({ ok: true, applied: false });
    } finally {
      await worker.close();
    }
  });

  it("one active job per subject; reprocessing replaces and deletes the old preview", async () => {
    const { mem, worker, deps, nextCallback } = await setup();
    try {
      const subject = await seedAudio(mem);
      let done = nextCallback();
      const first = await enqueue(deps, subject);
      expect(await enqueue(deps, subject)).toEqual({ queued: false, reason: "active" });
      await done;
      const oldMp3 = mem.audio.get(subject.id)!.previewMp3!;
      done = nextCallback();
      const second = await enqueue(deps, subject);
      await done;
      expect(first.queued && second.queued).toBe(true);
      const row = mem.audio.get(subject.id)!;
      expect(row.previewMp3).not.toBe(oldMp3);
      expect(s3.objects.has(`project-audio/${oldMp3}`)).toBe(false);
      expect(s3.objects.has(`project-audio/${row.previewMp3}`)).toBe(true);
    } finally {
      await worker.close();
    }
  });

  it("a worker failure is recorded, its uploads are cleaned up, and backfill gives up after 3 tries", async () => {
    const { mem, worker, deps, nextCallback } = await setup({ fail: "ffprobe could not read the file" });
    try {
      const subject = await seedAudio(mem);
      for (let i = 0; i < MAX_ATTEMPTS; i++) {
        const done = nextCallback();
        const report = await backfill(deps, 10);
        expect(report.queued).toBe(1);
        await done;
      }
      const failed = [...mem.jobs.values()].filter((j) => j.subjectId === subject.id);
      expect(failed.map((j) => j.status)).toEqual(["failed", "failed", "failed"]);
      expect(failed[0]!.error).toMatch(/ffprobe/);
      expect(mem.audio.get(subject.id)!.previewMp3).toBeNull();
      expect(await backfill(deps, 10)).toMatchObject({ queued: 0 });
      expect(await enqueue(deps, subject)).toEqual({ queued: false, reason: "gave_up" });
    } finally {
      await worker.close();
    }
  });

  it("analyze job stores pack-file loudness only and uploads nothing", async () => {
    const { mem, worker, deps, nextCallback } = await setup();
    try {
      const id = randomUUID();
      const path = `${CREATOR}/${randomUUID()}/${id}.wav`;
      await r2.put("pack-files", path, new Uint8Array(2048), "audio/wav");
      mem.packs.set(id, { lufs: null, truePeak: null });
      const before = s3.objects.size;
      const done = nextCallback();
      await enqueue(deps, { type: "pack_file", id, creatorId: CREATOR, profile: "bed", input: { storage: "r2", bucket: "pack-files", path } });
      await done;
      expect(worker.received[0]!.outputs).toEqual({});
      expect(worker.received[0]!.target.integratedLufs).toBe(-20);
      expect(mem.packs.get(id)).toEqual({ lufs: -23.4, truePeak: -3.1 });
      expect(s3.objects.size).toBe(before);
    } finally {
      await worker.close();
    }
  });

  it("dispatch failure (worker down) fails the job without throwing; the site keeps working", async () => {
    const mem = memoryStore();
    const deps: ProcessingDeps = { store: mem.store, storage: access(), dispatcher: createHttpDispatcher({ workerUrl: "http://127.0.0.1:9", secret: SECRET }), callbackUrl: "https://app.test/cb" };
    const subject = await seedAudio(mem);
    const r = await enqueue(deps, subject);
    expect(r).toMatchObject({ queued: false, reason: "dispatch_failed" });
    expect([...mem.jobs.values()][0]!.status).toBe("failed");
  });

  it("callbacks: bad payloads 400, unknown jobs 404, removed subjects fail cleanly, invalid peaks are dropped", async () => {
    const mem = memoryStore();
    const deps = { store: mem.store, storage: access() };
    expect(await handleCallback(deps, { jobId: "nope" })).toMatchObject({ ok: false, status: 400 });
    expect(await handleCallback(deps, { jobId: randomUUID(), status: "done" })).toMatchObject({ ok: false, status: 404 });

    const id = randomUUID();
    const jobId = randomUUID();
    await mem.store.insertJob({ id: jobId, subjectType: "audio_media", subjectId: id, creatorId: CREATOR, kind: "preview", attempts: 1, outputs: { storage: "r2", bucket: "project-audio", mp3Path: `${CREATOR}/previews/${id}/${jobId}.mp3`, opusPath: `${CREATOR}/previews/${id}/${jobId}.opus` } });
    await r2.put("project-audio", `${CREATOR}/previews/${id}/${jobId}.mp3`, new Uint8Array([1]), "audio/mpeg");
    const cb = { jobId, status: "done", result: { loudness: { inputI: -20 }, outputs: { mp3: { bytes: 1 } }, peaks: [500, 2] } };
    expect(await handleCallback(deps, cb)).toEqual({ ok: true, applied: false }); // subject gone
    expect(mem.jobs.get(jobId)!.status).toBe("failed");
    expect(s3.objects.has(`project-audio/${CREATOR}/previews/${id}/${jobId}.mp3`)).toBe(false);

    mem.audio.set(id, { previewMp3: null, previewOpus: null, storage: null, lufs: null, peaks: null });
    const job2 = randomUUID();
    await mem.store.insertJob({ id: job2, subjectType: "audio_media", subjectId: id, creatorId: CREATOR, kind: "preview", attempts: 2, outputs: { storage: "r2", bucket: "project-audio", mp3Path: `${CREATOR}/previews/${id}/${job2}.mp3`, opusPath: `${CREATOR}/previews/${id}/${job2}.opus` } });
    expect(await handleCallback(deps, { ...cb, jobId: job2 })).toEqual({ ok: true, applied: true });
    expect(mem.audio.get(id)).toMatchObject({ peaks: null, previewOpus: null, lufs: -20 });
  });

  it("backfill times out stuck jobs so they can be retried", async () => {
    const mem = memoryStore();
    const deps: ProcessingDeps = { store: mem.store, storage: access(), dispatcher: { send: async () => ({ ok: true }) }, callbackUrl: "https://app.test/cb" };
    const subject = await seedAudio(mem);
    await enqueue(deps, subject);
    const r = await backfill(deps, 10, new Date(Date.now() + 31 * 60 * 1000));
    expect(r.timedOut).toBe(1);
    expect(r.queued).toBe(1);
  });

  it("unsigned callbacks are refused", async () => {
    const body = JSON.stringify({ jobId: randomUUID(), status: "done" });
    expect(verifyBody(body, signBody(body, "wrong"), SECRET)).toBe(false);
  });
});

describe("Supabase → R2 copy tool", () => {
  let s3: FakeS3;
  beforeAll(async () => {
    s3 = await startFakeS3();
  });
  afterAll(async () => s3?.close());

  /** Stand-in for Supabase Storage: a map with the ObjectStore read surface. */
  function memoryObjectStore(files: Map<string, Uint8Array>): ObjectStore {
    return {
      name: "supabase",
      uploadTarget: async () => ({ uploadUrl: "" }),
      stat: async (b, p) => (files.has(`${b}/${p}`) ? { size: files.get(`${b}/${p}`)!.length, contentType: null } : null),
      reader: () => async () => new Uint8Array(),
      read: async (b, p) => {
        const f = files.get(`${b}/${p}`);
        if (!f) throw new Error("not found");
        return f;
      },
      put: async (b, p, body) => void files.set(`${b}/${p}`, body),
      signedUrl: async () => null,
      publicUrl: () => null,
      remove: async () => {},
    };
  }

  it("copies, verifies, flips rows, keeps the originals, and skips bad files", async () => {
    const r2 = createR2Store(createS3Client({ ...s3.creds, endpoint: s3.endpoint, bucket: s3.bucket }), null);
    const files = new Map<string, Uint8Array>([
      ["pack-files/u/p/a.wav", new Uint8Array(100)],
      ["pack-files/u/p/b.wav", new Uint8Array(50)],
      ["project-audio/u/previews/x/j.mp3", new Uint8Array(10)],
      ["project-audio/u/previews/x/j.opus", new Uint8Array(8)],
    ]);
    const items: MigrationItem[] = [
      { table: "pack_files", id: "a", bucket: "pack-files", objects: [{ path: "u/p/a.wav", contentType: "audio/wav", expectedSize: 100 }] },
      { table: "pack_files", id: "b", bucket: "pack-files", objects: [{ path: "u/p/b.wav", contentType: "audio/wav", expectedSize: 999 }] }, // size mismatch
      { table: "pack_files", id: "c", bucket: "pack-files", objects: [{ path: "u/p/missing.wav", contentType: "audio/wav" }] },
      { table: "audio_media", id: "x", bucket: "project-audio", objects: [{ path: "u/previews/x/j.mp3", contentType: "audio/mpeg" }, { path: "u/previews/x/j.opus", contentType: "audio/ogg" }] },
    ];
    const flipped: string[] = [];
    const report = await migrateBatch(items, memoryObjectStore(files), r2, async (i) => (flipped.push(i.id), true));
    expect(report).toMatchObject({ moved: 2, failed: 2 });
    expect(report.errors.join(" ")).toMatch(/b: size 50 differs/);
    expect(flipped).toEqual(["a", "x"]);
    expect(s3.objects.get("pack-files/u/p/a.wav")?.body.length).toBe(100);
    expect(s3.objects.get("project-audio/u/previews/x/j.opus")?.type).toBe("audio/ogg");
    expect(s3.objects.has("pack-files/u/p/b.wav")).toBe(false);
    expect(files.size).toBe(4); // nothing deleted from the source
  });

  it("a row that changed meanwhile is not counted as moved", async () => {
    const r2 = createR2Store(createS3Client({ ...s3.creds, endpoint: s3.endpoint, bucket: s3.bucket }), null);
    const files = new Map([["pack-files/u/p/z.wav", new Uint8Array(5)]]);
    const report = await migrateBatch([{ table: "pack_files", id: "z", bucket: "pack-files", objects: [{ path: "u/p/z.wav", contentType: "audio/wav" }] }], memoryObjectStore(files), r2, async () => false);
    expect(report).toMatchObject({ moved: 0, failed: 1 });
  });
});
