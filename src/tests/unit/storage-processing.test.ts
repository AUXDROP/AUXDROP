// @vitest-environment node
/**
 * R2 storage adapter (SigV4 against AWS's published examples, S3 client
 * against a fake S3), storage/processing env gating, preview URL selection,
 * and the app/worker signature contract.
 */
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { presignUrl, signRequest, verifyPresignedUrl, uriEncode } from "@/lib/storage/sigv4";
import { createS3Client } from "@/lib/storage/s3";
import { previewBackend, r2Key, storageEnv } from "@/lib/storage/config";
import { createR2Store } from "@/lib/storage/objects";
import { previewStreamUrls } from "@/lib/storage-url";
import { streamUrl } from "@/lib/audio/stream";
import { processingEnv } from "@/lib/processing/config";
import { signBody, verifyBody } from "@/lib/processing/signature";
import { LOUDNESS_TARGETS, profileForCategory, previewPaths } from "@/lib/processing/service";
import { startFakeS3, type FakeS3 } from "../helpers/fake-s3";
// The worker's own copy of the signature scheme (plain .mjs, shipped in its container).
// @ts-expect-error untyped worker module
import * as workerSig from "../../../worker/lib/signature.mjs";

const AWS = { accessKeyId: "AKIAIOSFODNN7EXAMPLE", secretAccessKey: "wJalrXUtnFEMI/K7MDENG/bPxRfiCYEXAMPLEKEY", region: "us-east-1" };
const AWS_DATE = new Date(Date.UTC(2013, 4, 24, 0, 0, 0));

describe("SigV4 (AWS S3 documentation examples)", () => {
  it("presigned GET matches the published signature", () => {
    const url = presignUrl("GET", "https://examplebucket.s3.amazonaws.com/test.txt", AWS, 86400, AWS_DATE);
    expect(new URL(url).searchParams.get("X-Amz-Signature")).toBe("aeeed9bbccd4d02ee5c0109b86d86835f995330da4c265957d157751f604d404");
    expect(verifyPresignedUrl("GET", url, AWS, new Date(AWS_DATE.getTime() + 3600_000))).toBe(true);
    expect(verifyPresignedUrl("GET", url, AWS, new Date(AWS_DATE.getTime() + 86401_000))).toBe(false); // expired
    expect(verifyPresignedUrl("PUT", url, AWS, AWS_DATE)).toBe(false); // other method
  });

  it("header-signed ranged GET matches the published signature", () => {
    const h = signRequest("GET", "https://examplebucket.s3.amazonaws.com/test.txt", AWS, {
      headers: { range: "bytes=0-9" },
      now: AWS_DATE,
    });
    expect(h.authorization).toBe(
      "AWS4-HMAC-SHA256 Credential=AKIAIOSFODNN7EXAMPLE/20130524/us-east-1/s3/aws4_request,SignedHeaders=host;range;x-amz-content-sha256;x-amz-date,Signature=f0e8bdb87c964420e857bd35b5d6ed310bd44f0170aba48dd91039c6036bdb41",
    );
  });

  it("encodes keys per RFC 3986", () => {
    expect(uriEncode("a b/c(1)!*'.wav", true)).toBe("a%20b/c%281%29%21%2A%27.wav");
  });
});

describe("S3 client + R2 store against a fake S3", () => {
  let s3: FakeS3;
  beforeAll(async () => {
    s3 = await startFakeS3();
  });
  afterAll(async () => s3?.close());
  const client = () => createS3Client({ ...s3.creds, endpoint: s3.endpoint, bucket: s3.bucket });

  it("put, head, ranged get, get, list, delete", async () => {
    const c = client();
    const body = new Uint8Array(Array.from({ length: 1000 }, (_, i) => i % 256));
    await c.put("pack-files/u1/p1/f1.wav", body, "audio/wav");
    expect(await c.head("pack-files/u1/p1/f1.wav")).toEqual({ size: 1000, contentType: "audio/wav" });
    expect(await c.head("pack-files/missing.wav")).toBeNull();
    expect([...(await c.getRange("pack-files/u1/p1/f1.wav", 10, 14))]).toEqual([10, 11, 12, 13]);
    expect((await c.get("pack-files/u1/p1/f1.wav")).length).toBe(1000);
    await c.put("project-audio/u1/previews/a/b.mp3", new Uint8Array([1]), "audio/mpeg");
    expect(await c.list("pack-files/u1/")).toEqual(["pack-files/u1/p1/f1.wav"]);
    await c.delete("pack-files/u1/p1/f1.wav");
    await c.delete("pack-files/u1/p1/f1.wav"); // deleting twice is fine
    expect(await c.list("pack-files/")).toEqual([]);
    expect(s3.requests.every((r) => r.auth === "header")).toBe(true);
  });

  it("presigned PUT (browser/worker upload) and presigned GET with a download name", async () => {
    const c = client();
    const put = c.presignPut("pack-files/u1/p1/f2.wav", 600);
    const res = await fetch(put, { method: "PUT", body: new Uint8Array([82, 73, 70, 70]), headers: { "Content-Type": "audio/wav", "x-upsert": "true" } });
    expect(res.status).toBe(200);
    expect(s3.objects.get("pack-files/u1/p1/f2.wav")?.body.toString()).toBe("RIFF");
    const get = c.presignGet("pack-files/u1/p1/f2.wav", 300, 'Laser "02".wav');
    expect(new URL(get).searchParams.get("response-content-disposition")).toBe('attachment; filename="Laser _02_.wav"');
    expect(await (await fetch(get)).text()).toBe("RIFF");
    // Tampering with the key breaks the signature.
    expect((await fetch(get.replace("f2.wav", "f3.wav"))).status).toBe(403);
  });

  it("R2 store maps bucket + path to one R2 bucket and builds public preview URLs", async () => {
    const store = createR2Store(client(), "https://cdn.auxdrop.test");
    const t = await store.uploadTarget("pack-files", "u1/p1/f4.wav");
    expect(t.token).toBeUndefined();
    await fetch(t.uploadUrl, { method: "PUT", body: new Uint8Array([1, 2, 3]) });
    expect(await store.stat("pack-files", "u1/p1/f4.wav")).toMatchObject({ size: 3 });
    expect([...(await store.reader("pack-files", "u1/p1/f4.wav")(1, 3))]).toEqual([2, 3]);
    expect(store.publicUrl("project-audio", "u1/previews/a/b.mp3")).toBe("https://cdn.auxdrop.test/project-audio/u1/previews/a/b.mp3");
    await store.remove("pack-files", ["u1/p1/f4.wav"]);
    expect(await store.stat("pack-files", "u1/p1/f4.wav")).toBeNull();
    expect(createR2Store(client(), null).publicUrl("project-audio", "x")).toBeNull();
  });
});

describe("storage env (off by default)", () => {
  const full = { R2_ACCOUNT_ID: "acc123", R2_ACCESS_KEY_ID: "k", R2_SECRET_ACCESS_KEY: "s", R2_BUCKET: "auxdrop" } as unknown as NodeJS.ProcessEnv;

  it("defaults to Supabase with nothing set", () => {
    expect(storageEnv({} as unknown as NodeJS.ProcessEnv)).toEqual({ active: "supabase", r2: null, r2PublicUrl: null });
  });

  it("R2 credentials alone keep new files on Supabase (readable + migratable)", () => {
    const e = storageEnv(full);
    expect(e.active).toBe("supabase");
    expect(e.r2).toMatchObject({ endpoint: "https://acc123.r2.cloudflarestorage.com", bucket: "auxdrop", region: "auto" });
  });

  it("STORAGE_BACKEND=r2 needs complete credentials", () => {
    expect(storageEnv({ STORAGE_BACKEND: "r2" } as unknown as NodeJS.ProcessEnv).active).toBe("supabase");
    expect(storageEnv({ ...full, STORAGE_BACKEND: "R2" }).active).toBe("r2");
  });

  it("previews go to R2 only when it is active and publicly served", () => {
    expect(previewBackend(storageEnv({ ...full, STORAGE_BACKEND: "r2" }))).toBe("supabase");
    const e = storageEnv({ ...full, STORAGE_BACKEND: "r2", R2_PUBLIC_URL: "media.auxdrop.com/" });
    expect(e.r2PublicUrl).toBe("https://media.auxdrop.com");
    expect(previewBackend(e)).toBe("r2");
    expect(r2Key("pack-files", "a/b.wav")).toBe("pack-files/a/b.wav");
  });

  it("processing needs both the worker URL and the secret", () => {
    expect(processingEnv({} as unknown as NodeJS.ProcessEnv)).toBeNull();
    expect(processingEnv({ PROCESSING_WORKER_URL: "https://w.test/" } as unknown as NodeJS.ProcessEnv)).toBeNull();
    expect(processingEnv({ PROCESSING_WORKER_URL: "ftp://w.test", PROCESSING_SECRET: "x" } as unknown as NodeJS.ProcessEnv)).toBeNull();
    expect(processingEnv({ PROCESSING_WORKER_URL: "https://w.test/", PROCESSING_SECRET: "x" } as unknown as NodeJS.ProcessEnv)).toEqual({ workerUrl: "https://w.test", secret: "x" });
  });
});

describe("preview playback", () => {
  it("Supabase previews use the public bucket URL; R2 previews need R2_PUBLIC_URL", () => {
    const prev = { ...process.env };
    try {
      process.env.NEXT_PUBLIC_SUPABASE_URL = "https://ref.supabase.co";
      delete process.env.R2_PUBLIC_URL;
      expect(previewStreamUrls("supabase", "u/previews/a/j.mp3", null)).toEqual({
        mp3: "https://ref.supabase.co/storage/v1/object/public/project-audio/u/previews/a/j.mp3",
        opus: null,
      });
      expect(previewStreamUrls("r2", "u/previews/a/j.mp3", "u/previews/a/j.opus")).toBeNull();
      process.env.R2_PUBLIC_URL = "https://media.auxdrop.test";
      expect(previewStreamUrls("r2", "u/previews/a/j.mp3", "u/previews/a/j.opus")).toEqual({
        mp3: "https://media.auxdrop.test/project-audio/u/previews/a/j.mp3",
        opus: "https://media.auxdrop.test/project-audio/u/previews/a/j.opus",
      });
      expect(previewStreamUrls(null, null, null)).toBeNull();
    } finally {
      process.env = prev;
    }
  });

  it("the player streams the preview (Opus where supported), else the original", () => {
    const src = { url: "orig.wav", stream: { mp3: "p.mp3", opus: "p.opus" } };
    expect(streamUrl(src, false)).toBe("p.mp3");
    expect(streamUrl(src, true)).toBe("p.opus");
    expect(streamUrl({ url: "orig.wav", stream: { mp3: "p.mp3", opus: null } }, true)).toBe("p.mp3");
    expect(streamUrl({ url: "orig.wav" }, true)).toBe("orig.wav");
    expect(streamUrl(null)).toBeNull();
  });
});

describe("processing rules", () => {
  it("loudness targets sit inside the Technical Architecture ranges", () => {
    for (const t of Object.values(LOUDNESS_TARGETS)) {
      expect(t.integratedLufs).toBeGreaterThanOrEqual(t.minLufs);
      expect(t.integratedLufs).toBeLessThanOrEqual(t.maxLufs);
    }
    expect(LOUDNESS_TARGETS.sfx).toMatchObject({ minLufs: -16, maxLufs: -14 });
    expect(LOUDNESS_TARGETS.bed).toMatchObject({ minLufs: -23, maxLufs: -18 });
    expect(profileForCategory("ambience")).toBe("bed");
    expect(profileForCategory("adaptive_music")).toBe("bed");
    expect(profileForCategory("ui_audio")).toBe("sfx");
    expect(profileForCategory(null)).toBe("sfx");
  });

  it("preview paths match the audio_media_preview CHECK", () => {
    const u = "00000000-0000-4000-a000-000000000001";
    const p = previewPaths(u, "00000000-0000-4000-b000-000000000002", "11111111-2222-4333-8444-555555555555");
    const re = /^[0-9a-f-]{36}\/previews\/[0-9a-f-]{36}\/[0-9a-f-]{36}\.(mp3|opus)$/;
    expect(p.mp3Path).toMatch(re);
    expect(p.opusPath).toMatch(re);
  });

  it("app and worker signatures agree both ways", () => {
    const body = JSON.stringify({ jobId: "x", status: "done" });
    expect(workerSig.verifyBody(body, signBody(body, "s3cret"), "s3cret")).toBe(true);
    expect(verifyBody(body, workerSig.signBody(body, "s3cret"), "s3cret")).toBe(true);
    expect(verifyBody(body, workerSig.signBody(body, "other"), "s3cret")).toBe(false);
    expect(verifyBody(body, signBody(body, "s3cret", 1000), "s3cret", 1400)).toBe(false);
  });
});
