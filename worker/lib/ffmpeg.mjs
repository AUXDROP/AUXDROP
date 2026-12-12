// Thin wrappers around the ffmpeg / ffprobe binaries (no shell, argument arrays only).
import { spawn } from "node:child_process";

export const FFMPEG = process.env.FFMPEG_PATH || "ffmpeg";
export const FFPROBE = process.env.FFPROBE_PATH || "ffprobe";

/** Runs a binary; resolves { code, stdout (Buffer), stderr (string) }. Kills it after `timeoutMs`. */
export function run(bin, args, { timeoutMs = 5 * 60_000, maxStdout = 64 * 1024 * 1024 } = {}) {
  return new Promise((resolve, reject) => {
    const child = spawn(bin, args, { stdio: ["ignore", "pipe", "pipe"] });
    const out = [];
    let outBytes = 0;
    let err = "";
    const timer = setTimeout(() => child.kill("SIGKILL"), timeoutMs);
    child.stdout.on("data", (d) => {
      outBytes += d.length;
      if (outBytes > maxStdout) child.kill("SIGKILL");
      else out.push(d);
    });
    child.stderr.on("data", (d) => {
      err += d.toString();
      if (err.length > 200_000) err = err.slice(-100_000);
    });
    child.on("error", (e) => {
      clearTimeout(timer);
      reject(e);
    });
    child.on("close", (code) => {
      clearTimeout(timer);
      resolve({ code, stdout: Buffer.concat(out), stderr: err });
    });
  });
}

/** ffprobe facts about the first audio stream. Throws a readable error when the file isn't usable audio. */
export async function probe(file) {
  const r = await run(FFPROBE, ["-v", "error", "-print_format", "json", "-show_format", "-show_streams", file], { timeoutMs: 60_000 });
  if (r.code !== 0) throw new Error(`ffprobe could not read the file: ${r.stderr.trim().split("\n").pop() || "unknown error"}`);
  let info;
  try {
    info = JSON.parse(r.stdout.toString());
  } catch {
    throw new Error("ffprobe returned unreadable output");
  }
  const stream = (info.streams || []).find((s) => s.codec_type === "audio");
  if (!stream) throw new Error("The file has no audio stream");
  const durationSeconds = Number(stream.duration ?? info.format?.duration);
  if (!Number.isFinite(durationSeconds) || durationSeconds <= 0) throw new Error("The file has no readable duration");
  const bits = Number(stream.bits_per_raw_sample || stream.bits_per_sample) || null;
  return {
    formatName: String(info.format?.format_name ?? ""),
    codec: String(stream.codec_name ?? ""),
    sampleRate: Number(stream.sample_rate) || 0,
    channels: Number(stream.channels) || 0,
    bitDepth: bits,
    durationSeconds,
  };
}

/** Delivery-spec warnings for pack WAVs (Technical Architecture §3.1: linear PCM, 24-bit, 48 or 96 kHz). Advisory only. */
export function specWarnings(p) {
  const w = [];
  if (!/^pcm_/.test(p.codec)) w.push(`Not linear PCM (${p.codec})`);
  if (p.sampleRate && p.sampleRate !== 48000 && p.sampleRate !== 96000) w.push(`Sample rate ${p.sampleRate} Hz (48 or 96 kHz is the delivery standard)`);
  if (p.bitDepth && p.bitDepth !== 24) w.push(`${p.bitDepth}-bit (24-bit is the delivery standard)`);
  return w;
}

/** The last {...} JSON block loudnorm prints to stderr. */
export function parseLoudnormJson(stderr) {
  const start = stderr.lastIndexOf("{");
  const end = stderr.lastIndexOf("}");
  if (start < 0 || end < start) throw new Error("loudnorm printed no measurement");
  const j = JSON.parse(stderr.slice(start, end + 1));
  const num = (v) => {
    const n = Number(v);
    return Number.isFinite(n) ? n : null;
  };
  return {
    inputI: num(j.input_i),
    inputTP: num(j.input_tp),
    inputLRA: num(j.input_lra),
    inputThresh: num(j.input_thresh),
    targetOffset: num(j.target_offset),
    outputI: num(j.output_i),
    outputTP: num(j.output_tp),
  };
}

const loudnormFilter = (target, measured) => {
  const base = `loudnorm=I=${target.integratedLufs}:TP=${target.truePeakDb}:LRA=11`;
  if (!measured) return `${base}:print_format=json`;
  return `${base}:measured_I=${measured.inputI}:measured_TP=${measured.inputTP}:measured_LRA=${measured.inputLRA}:measured_thresh=${measured.inputThresh}:offset=${measured.targetOffset}:linear=true:print_format=json`;
};

/** Pass 1: EBU R128 integrated loudness, true peak, and loudness range. */
export async function measureLoudness(file, target, repeats = 1) {
  const loop = repeats > 1 ? ["-stream_loop", String(repeats - 1)] : [];
  const r = await run(FFMPEG, ["-hide_banner", "-nostats", ...loop, "-i", file, "-af", loudnormFilter(target, null), "-f", "null", "-"]);
  if (r.code !== 0) throw new Error("Loudness measurement failed");
  return parseLoudnormJson(r.stderr);
}

/**
 * Pass 2: linear normalization to the target (falls back to ffmpeg's dynamic
 * mode only where a linear gain would break the true-peak ceiling), written as
 * 48 kHz 24-bit WAV for the encoders. `fixedGainDb` applies a plain gain
 * instead (short one-shots, measured looped; see process.mjs). Without a usable measurement (silence,
 * or too short for R128 gating) the audio is passed through unchanged.
 */
export async function normalizeToWav(file, target, measured, outFile, fixedGainDb = null) {
  if (fixedGainDb !== null) {
    const r = await run(FFMPEG, ["-hide_banner", "-nostats", "-y", "-i", file, "-af", `volume=${fixedGainDb.toFixed(2)}dB`, "-ar", "48000", "-c:a", "pcm_s24le", outFile]);
    if (r.code !== 0) throw new Error("Normalization failed");
    return { outputI: measured.inputI + fixedGainDb, outputTP: measured.inputTP === null ? null : measured.inputTP + fixedGainDb, normalized: true };
  }
  const usable = measured && [measured.inputI, measured.inputTP, measured.inputLRA, measured.inputThresh, measured.targetOffset].every((v) => v !== null);
  const args = ["-hide_banner", "-nostats", "-y", "-i", file];
  if (usable) args.push("-af", loudnormFilter(target, measured));
  args.push("-ar", "48000", "-c:a", "pcm_s24le", outFile);
  const r = await run(FFMPEG, args);
  if (r.code !== 0) throw new Error("Normalization failed");
  if (!usable) return { outputI: null, outputTP: null, normalized: false };
  const out = parseLoudnormJson(r.stderr);
  return { outputI: out.outputI, outputTP: out.outputTP, normalized: true };
}

/** 192 kbps CBR MP3 (Technical Architecture §3.2). */
export async function encodeMp3(wav, out) {
  const r = await run(FFMPEG, ["-hide_banner", "-nostats", "-y", "-i", wav, "-c:a", "libmp3lame", "-b:a", "192k", "-ar", "48000", out]);
  if (r.code !== 0) throw new Error("MP3 encoding failed");
}

/** VBR Opus in Ogg, 96 kbps nominal. */
export async function encodeOpus(wav, out) {
  const r = await run(FFMPEG, ["-hide_banner", "-nostats", "-y", "-i", wav, "-c:a", "libopus", "-b:a", "96k", "-vbr", "on", out]);
  if (r.code !== 0) throw new Error("Opus encoding failed");
}

/**
 * 800 integers 0..100: RMS of each slice of the (normalized) audio, mono at
 * 8 kHz, scaled so the loudest slice is 100. Matches the app's DB CHECK
 * valid_waveform_peaks (16 to 800 values).
 */
export async function computePeaks(wav, points = 800) {
  const r = await run(FFMPEG, ["-hide_banner", "-nostats", "-i", wav, "-ac", "1", "-ar", "8000", "-f", "f32le", "-"], { maxStdout: 8000 * 4 * 1200 });
  if (r.code !== 0) throw new Error("Peak generation failed");
  const buf = r.stdout;
  const samples = new Float32Array(buf.buffer, buf.byteOffset, Math.floor(buf.length / 4));
  return rmsPeaks(samples, points);
}

export function rmsPeaks(samples, points = 800) {
  const length = samples.length;
  if (length === 0) return [];
  const n = Math.max(1, Math.min(points, length));
  const raw = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const from = Math.floor((i * length) / n);
    const to = Math.max(from + 1, Math.floor(((i + 1) * length) / n));
    let sum = 0;
    for (let j = from; j < to; j++) sum += samples[j] * samples[j];
    raw[i] = Math.sqrt(sum / (to - from));
  }
  let top = 0;
  for (const v of raw) if (v > top) top = v;
  return Array.from(raw, (v) => (top === 0 ? 0 : Math.min(100, Math.round((v / top) * 100))));
}
