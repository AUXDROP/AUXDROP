// One job: download → ffprobe → loudness → (preview: normalize, MP3 + Opus, peaks, upload).
import { createWriteStream } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { Readable, Transform } from "node:stream";
import { pipeline } from "node:stream/promises";
import { computePeaks, encodeMp3, encodeOpus, measureLoudness, normalizeToWav, probe, specWarnings } from "./ffmpeg.mjs";

export const MAX_DURATION_SECONDS = Number(process.env.MAX_DURATION_SECONDS || 900);

async function download(url, file, maxBytes, fetchImpl) {
  const res = await fetchImpl(url, { signal: AbortSignal.timeout(5 * 60_000) });
  if (!res.ok || !res.body) throw new Error(`Input download failed (${res.status})`);
  const declared = Number(res.headers.get("content-length") || 0);
  if (declared > maxBytes) throw new Error(`Input is larger than ${maxBytes} bytes`);
  let seen = 0;
  const limit = new Transform({
    transform(chunk, _enc, cb) {
      seen += chunk.length;
      cb(seen > maxBytes ? new Error(`Input is larger than ${maxBytes} bytes`) : null, chunk);
    },
  });
  await pipeline(Readable.fromWeb(res.body), limit, createWriteStream(file));
}

async function upload(target, file, fetchImpl) {
  const body = await readFile(file);
  const res = await fetchImpl(target.url, {
    method: "PUT",
    // x-upsert: Supabase signed upload URLs; ignored by R2 presigned URLs.
    headers: { "content-type": target.contentType, "x-upsert": "true" },
    body,
    signal: AbortSignal.timeout(5 * 60_000),
  });
  if (!res.ok) throw new Error(`Upload failed (${res.status})`);
  return body.length;
}

/**
 * Runs one job and returns the callback payload (never throws: failures are
 * reported as status "failed" with a readable error).
 */
export async function processJob(req, { fetchImpl = fetch, maxInputBytes = 120 * 1024 * 1024 } = {}) {
  const dir = await mkdtemp(join(tmpdir(), "auxdrop-job-"));
  const input = join(dir, "input");
  try {
    await download(req.input.url, input, maxInputBytes, fetchImpl);
    const facts = await probe(input);
    if (facts.durationSeconds > MAX_DURATION_SECONDS) throw new Error(`Longer than ${MAX_DURATION_SECONDS} s`);
    const warnings = req.kind === "analyze" ? specWarnings(facts) : [];

    let measured = await measureLoudness(input, req.target);
    let fixedGain = null;
    if (measured.inputI === null && facts.durationSeconds < 3) {
      // R128 gating needs 400 ms blocks: measure a short one-shot played back to back
      // for 3 s, then apply a plain gain, capped so the true peak stays under the ceiling.
      const looped = await measureLoudness(input, req.target, Math.ceil(3 / facts.durationSeconds));
      if (looped.inputI !== null) {
        measured = looped;
        fixedGain = Math.min(req.target.integratedLufs - looped.inputI, req.target.truePeakDb - (looped.inputTP ?? 0));
      }
    }
    if (measured.inputI === null) warnings.push("Too quiet to measure integrated loudness; preview left at its original level");
    const loudness = {
      inputI: measured.inputI ?? -70,
      inputTP: measured.inputTP,
      inputLRA: measured.inputLRA,
      outputI: null,
      outputTP: null,
    };
    if (req.kind === "analyze") {
      return { jobId: req.jobId, status: "done", result: { probe: facts, loudness, warnings } };
    }

    const wav = join(dir, "normalized.wav");
    const norm = await normalizeToWav(input, req.target, measured, wav, fixedGain);
    loudness.outputI = norm.outputI;
    loudness.outputTP = norm.outputTP;
    const outputs = {};
    if (req.outputs?.mp3) {
      const mp3 = join(dir, "preview.mp3");
      await encodeMp3(wav, mp3);
      outputs.mp3 = { bytes: await upload(req.outputs.mp3, mp3, fetchImpl) };
    }
    if (req.outputs?.opus) {
      const opus = join(dir, "preview.opus");
      try {
        await encodeOpus(wav, opus);
        outputs.opus = { bytes: await upload(req.outputs.opus, opus, fetchImpl) };
      } catch (e) {
        warnings.push(`Opus preview skipped: ${e.message}`); // MP3 alone is enough to play
      }
    }
    const peaks = await computePeaks(wav);
    return { jobId: req.jobId, status: "done", result: { probe: facts, loudness, peaks, outputs, warnings } };
  } catch (e) {
    return { jobId: req.jobId, status: "failed", error: String(e?.message || e).slice(0, 1000) };
  } finally {
    await rm(dir, { recursive: true, force: true }).catch(() => {});
  }
}

