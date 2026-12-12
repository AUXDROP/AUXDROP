import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { spawnSync } from "node:child_process";
import { mkdtempSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { randomUUID } from "node:crypto";
import { createWorker, deliverCallback } from "../lib/server.mjs";
import { signBody, verifyBody, SIGNATURE_HEADER } from "../lib/signature.mjs";
import { parseLoudnormJson, rmsPeaks, specWarnings, probe, measureLoudness } from "../lib/ffmpeg.mjs";
import { validateJob } from "../lib/validate.mjs";

const SECRET = "test-secret";
const hasFfmpeg = spawnSync("ffmpeg", ["-version"]).status === 0 && spawnSync("ffprobe", ["-version"]).status === 0;

const listen = (server) => new Promise((r) => server.listen(0, "127.0.0.1", () => r(`http://127.0.0.1:${server.address().port}`)));
const close = (server) => new Promise((r) => server.close(r));

test("signatures round-trip and reject tampering, stale times, and wrong secrets", () => {
  const sig = signBody('{"a":1}', SECRET, 1000);
  assert.equal(verifyBody('{"a":1}', sig, SECRET, 1000), true);
  assert.equal(verifyBody('{"a":2}', sig, SECRET, 1000), false);
  assert.equal(verifyBody('{"a":1}', sig, "other", 1000), false);
  assert.equal(verifyBody('{"a":1}', sig, SECRET, 1000 + 301), false);
  assert.equal(verifyBody('{"a":1}', null, SECRET, 1000), false);
});

test("rmsPeaks: 800 integers 0..100 with the loudest slice at 100", () => {
  const s = new Float32Array(16000);
  for (let i = 0; i < s.length; i++) s[i] = Math.sin(i / 5) * (i < 8000 ? 0.1 : 0.8);
  const p = rmsPeaks(s, 800);
  assert.equal(p.length, 800);
  assert.ok(p.every((v) => Number.isInteger(v) && v >= 0 && v <= 100));
  assert.equal(Math.max(...p), 100);
  assert.ok(p[10] < 20 && p[700] > 90);
  assert.deepEqual(rmsPeaks(new Float32Array(0)), []);
});

test("parseLoudnormJson reads the last JSON block and maps -inf to null", () => {
  const err = 'noise {"x":1}\n[Parsed_loudnorm_0 @ 0x1]\n{\n "input_i" : "-inf",\n "input_tp" : "-3.20",\n "input_lra" : "0.00",\n "input_thresh" : "-70.00",\n "target_offset" : "0.10"\n}\n';
  const m = parseLoudnormJson(err);
  assert.equal(m.inputI, null);
  assert.equal(m.inputTP, -3.2);
  assert.equal(m.targetOffset, 0.1);
});

test("specWarnings flags non-24-bit, non-48/96 kHz, non-PCM", () => {
  assert.deepEqual(specWarnings({ codec: "pcm_s24le", sampleRate: 48000, bitDepth: 24 }), []);
  assert.equal(specWarnings({ codec: "mp3", sampleRate: 44100, bitDepth: 16 }).length, 3);
});

test("validateJob", () => {
  const ok = {
    jobId: randomUUID(),
    kind: "preview",
    target: { integratedLufs: -15, truePeakDb: -1 },
    input: { url: "https://x.test/in" },
    outputs: { mp3: { url: "https://x.test/o.mp3", contentType: "audio/mpeg" } },
    callbackUrl: "https://app.test/cb",
  };
  assert.equal(validateJob(ok), null);
  assert.match(validateJob({ ...ok, outputs: {} }), /mp3/);
  assert.equal(validateJob({ ...ok, kind: "analyze", outputs: {} }), null);
  assert.match(validateJob({ ...ok, target: { integratedLufs: -50, truePeakDb: -1 } }), /range/);
  assert.match(validateJob({ ...ok, input: { url: "file:///etc/passwd" } }), /input/);
});

test("POST /jobs: rejects bad signatures, accepts signed jobs, refuses when the queue is full", async () => {
  const seen = [];
  const never = () => new Promise(() => {}); // jobs never finish, so the queue fills
  const { server } = createWorker({ secret: SECRET, concurrency: 1, maxQueue: 1, process: (j) => (seen.push(j.jobId), never()), log: {} });
  const base = await listen(server);
  const job = (id) => ({
    jobId: id,
    kind: "analyze",
    target: { integratedLufs: -15, truePeakDb: -1 },
    input: { url: "https://x.test/in" },
    outputs: {},
    callbackUrl: "https://app.test/cb",
  });
  const post = (body, sig = signBody(body, SECRET)) => fetch(`${base}/jobs`, { method: "POST", headers: { [SIGNATURE_HEADER]: sig }, body });
  try {
    assert.equal((await post(JSON.stringify(job(randomUUID())), "t=1,v1=00")).status, 401);
    assert.equal((await post("{}")).status, 400);
    assert.equal((await post(JSON.stringify(job(randomUUID())))).status, 202); // starts at once
    assert.equal((await post(JSON.stringify(job(randomUUID())))).status, 202); // waits in the queue
    assert.equal((await post(JSON.stringify(job(randomUUID())))).status, 429);
    assert.equal(seen.length, 1);
    assert.equal((await fetch(`${base}/health`)).status, 200);
  } finally {
    server.closeAllConnections?.();
    await close(server);
  }
});

test("deliverCallback retries 5xx, stops on 4xx", async () => {
  let calls = 0;
  const flaky = async () => (++calls < 3 ? new Response("", { status: 500 }) : new Response("{}", { status: 200 }));
  assert.equal(await deliverCallback("https://app.test/cb", { a: 1 }, SECRET, { fetchImpl: flaky, baseDelayMs: 1 }), true);
  assert.equal(calls, 3);
  calls = 0;
  const gone = async () => (calls++, new Response("", { status: 404 }));
  assert.equal(await deliverCallback("https://app.test/cb", { a: 1 }, SECRET, { fetchImpl: gone, baseDelayMs: 1 }), false);
  assert.equal(calls, 1);
});

/** A fake storage + app: serves the input WAV, accepts PUTs, receives the signed callback. */
async function fakeApp(inputBytes) {
  const puts = new Map();
  let resolveCb;
  const callback = new Promise((r) => (resolveCb = r));
  const server = createServer((req, res) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      const body = Buffer.concat(chunks);
      if (req.method === "GET" && req.url === "/input.wav") {
        res.writeHead(200, { "content-length": inputBytes.length });
        return res.end(inputBytes);
      }
      if (req.method === "PUT") {
        puts.set(req.url, { body, type: req.headers["content-type"] });
        res.writeHead(200);
        return res.end();
      }
      if (req.method === "POST" && req.url === "/cb") {
        const raw = body.toString();
        resolveCb({ valid: verifyBody(raw, req.headers[SIGNATURE_HEADER], SECRET), payload: JSON.parse(raw) });
        res.writeHead(200);
        return res.end("{}");
      }
      res.writeHead(404);
      res.end();
    });
  });
  const base = await listen(server);
  return { server, base, puts, callback };
}

function makeWav(seconds, volumeDb) {
  const dir = mkdtempSync(join(tmpdir(), "wk-"));
  const file = join(dir, "in.wav");
  const r = spawnSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", `sine=frequency=440:duration=${seconds}`, "-af", `volume=${volumeDb}dB`, "-ar", "48000", "-c:a", "pcm_s24le", file]);
  assert.equal(r.status, 0, r.stderr?.toString());
  return file;
}

test("preview job: normalizes to the SFX target, uploads MP3 + Opus, returns 800 peaks", { skip: !hasFfmpeg && "ffmpeg not installed", timeout: 120_000 }, async () => {
  const wav = makeWav(4, -30);
  const app = await fakeApp(readFileSync(wav));
  const { server } = createWorker({ secret: SECRET, log: {} });
  const workerBase = await listen(server);
  try {
    const job = {
      jobId: randomUUID(),
      kind: "preview",
      profile: "sfx",
      target: { integratedLufs: -15, truePeakDb: -1 },
      input: { url: `${app.base}/input.wav` },
      outputs: { mp3: { url: `${app.base}/out.mp3`, contentType: "audio/mpeg" }, opus: { url: `${app.base}/out.opus`, contentType: "audio/ogg" } },
      callbackUrl: `${app.base}/cb`,
    };
    const body = JSON.stringify(job);
    const res = await fetch(`${workerBase}/jobs`, { method: "POST", headers: { [SIGNATURE_HEADER]: signBody(body, SECRET) }, body });
    assert.equal(res.status, 202);
    const { valid, payload } = await app.callback;
    assert.equal(valid, true);
    assert.equal(payload.status, "done", payload.error);
    assert.equal(payload.jobId, job.jobId);
    const { loudness, peaks, outputs, probe: facts } = payload.result;
    assert.ok(loudness.inputI < -40 && loudness.inputI > -60, `input ${loudness.inputI}`);
    assert.ok(Math.abs(loudness.outputI - -15) <= 1, `output ${loudness.outputI}`);
    assert.equal(facts.sampleRate, 48000);
    assert.equal(facts.bitDepth, 24);
    assert.equal(peaks.length, 800);
    const mp3 = app.puts.get("/out.mp3");
    const opus = app.puts.get("/out.opus");
    assert.equal(mp3.type, "audio/mpeg");
    assert.ok(mp3.body.subarray(0, 3).toString() === "ID3" || (mp3.body[0] === 0xff && (mp3.body[1] & 0xe0) === 0xe0));
    assert.equal(opus.body.subarray(0, 4).toString(), "OggS");
    assert.equal(outputs.mp3.bytes, mp3.body.length);
    // The uploaded MP3 really is at the target.
    const dir = mkdtempSync(join(tmpdir(), "wk-"));
    const f = join(dir, "o.mp3");
    (await import("node:fs")).writeFileSync(f, mp3.body);
    const m = await measureLoudness(f, { integratedLufs: -15, truePeakDb: -1 });
    assert.ok(Math.abs(m.inputI - -15) <= 1, `mp3 at ${m.inputI}`);
    assert.ok((await probe(f)).codec === "mp3");
  } finally {
    await close(server);
    await close(app.server);
  }
});

test("analyze job on a 16-bit 44.1 kHz file: loudness + delivery warnings, nothing uploaded", { skip: !hasFfmpeg && "ffmpeg not installed", timeout: 60_000 }, async () => {
  const dir = mkdtempSync(join(tmpdir(), "wk-"));
  const file = join(dir, "in.wav");
  spawnSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "sine=frequency=220:duration=3", "-ar", "44100", "-c:a", "pcm_s16le", file]);
  const app = await fakeApp(readFileSync(file));
  const { server } = createWorker({ secret: SECRET, log: {} });
  const workerBase = await listen(server);
  try {
    const body = JSON.stringify({
      jobId: randomUUID(),
      kind: "analyze",
      target: { integratedLufs: -20, truePeakDb: -1 },
      input: { url: `${app.base}/input.wav` },
      outputs: {},
      callbackUrl: `${app.base}/cb`,
    });
    await fetch(`${workerBase}/jobs`, { method: "POST", headers: { [SIGNATURE_HEADER]: signBody(body, SECRET) }, body });
    const { payload } = await app.callback;
    assert.equal(payload.status, "done", payload.error);
    assert.ok(Number.isFinite(payload.result.loudness.inputI));
    assert.equal(payload.result.warnings.length, 2);
    assert.equal(app.puts.size, 0);
  } finally {
    await close(server);
    await close(app.server);
  }
});

test("a file that isn't audio fails with a readable error", { skip: !hasFfmpeg && "ffmpeg not installed", timeout: 60_000 }, async () => {
  const app = await fakeApp(Buffer.from("this is not audio at all".repeat(100)));
  const { server } = createWorker({ secret: SECRET, log: {} });
  const workerBase = await listen(server);
  try {
    const body = JSON.stringify({
      jobId: randomUUID(),
      kind: "preview",
      target: { integratedLufs: -15, truePeakDb: -1 },
      input: { url: `${app.base}/input.wav` },
      outputs: { mp3: { url: `${app.base}/o.mp3`, contentType: "audio/mpeg" } },
      callbackUrl: `${app.base}/cb`,
    });
    await fetch(`${workerBase}/jobs`, { method: "POST", headers: { [SIGNATURE_HEADER]: signBody(body, SECRET) }, body });
    const { payload } = await app.callback;
    assert.equal(payload.status, "failed");
    assert.match(payload.error, /ffprobe|audio/i);
    assert.equal(app.puts.size, 0);
  } finally {
    await close(server);
    await close(app.server);
  }
});

test("a 150 ms one-shot is measured looped and still reaches the target", { skip: !hasFfmpeg && "ffmpeg not installed", timeout: 60_000 }, async () => {
  const { processJob } = await import("../lib/process.mjs");
  const dir = mkdtempSync(join(tmpdir(), "wk-"));
  const file = join(dir, "click.wav");
  spawnSync("ffmpeg", ["-v", "error", "-f", "lavfi", "-i", "sine=frequency=1000:duration=0.15", "-c:a", "pcm_s16le", file]);
  const bytes = readFileSync(file);
  const fetchImpl = async (_url, opts) => (opts?.method === "PUT" ? new Response("", { status: 200 }) : new Response(bytes, { status: 200 }));
  const r = await processJob(
    { jobId: randomUUID(), kind: "preview", target: { integratedLufs: -15, truePeakDb: -1 }, input: { url: "http://x/in" }, outputs: { mp3: { url: "http://x/o", contentType: "audio/mpeg" } } },
    { fetchImpl },
  );
  assert.equal(r.status, "done", r.error);
  assert.ok(Math.abs(r.result.loudness.outputI - -15) < 0.5);
  assert.ok(r.result.loudness.outputTP <= -1);
});
