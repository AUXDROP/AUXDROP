/**
 * Reads a WAV file's format and loop points by walking its RIFF chunks with
 * small range reads (the audio data itself is skipped), so a 50 MB file costs
 * a few kilobytes of reads. Loop points come from the `smpl` chunk that
 * editors such as Reaper, Wavelab, and RX write; it often sits after `data`.
 */
import type { RangeReader } from "./audio-metadata";

export interface WavInfo {
  format: number;
  channels: number;
  sampleRateHz: number;
  bitDepth: number;
  frames: number;
  durationSeconds: number;
  /** First forward loop in the smpl chunk, in sample frames (end exclusive). */
  loop: { start: number; end: number } | null;
}

const ascii = (b: Uint8Array, at: number, n: number) => String.fromCharCode(...b.subarray(at, at + n));
const u16 = (b: Uint8Array, at: number) => b[at]! | (b[at + 1]! << 8);
const u32 = (b: Uint8Array, at: number) => (b[at]! | (b[at + 1]! << 8) | (b[at + 2]! << 16) | (b[at + 3]! << 24)) >>> 0;

/** PCM, IEEE float, or WAVE_FORMAT_EXTENSIBLE. */
const SUPPORTED_FORMATS = new Set([1, 3, 0xfffe]);

export async function probeWav(read: RangeReader, totalSize: number): Promise<WavInfo | null> {
  if (totalSize < 44) return null;
  const head = await read(0, 12);
  if (head.length < 12 || ascii(head, 0, 4) !== "RIFF" || ascii(head, 8, 4) !== "WAVE") return null;

  let fmt: { format: number; channels: number; sampleRateHz: number; bitDepth: number; blockAlign: number } | null = null;
  let dataSize: number | null = null;
  let loop: WavInfo["loop"] = null;
  let off = 12;
  for (let i = 0; i < 64 && off + 8 <= totalSize; i++) {
    const h = await read(off, off + 8);
    if (h.length < 8) break;
    const id = ascii(h, 0, 4);
    let size = u32(h, 4);
    const body = off + 8;
    if (id === "fmt ") {
      const f = await read(body, body + Math.min(size, 40));
      if (f.length < 16) return null;
      fmt = { format: u16(f, 0), channels: u16(f, 2), sampleRateHz: u32(f, 4), blockAlign: u16(f, 12), bitDepth: u16(f, 14) };
    } else if (id === "data") {
      const remaining = totalSize - body;
      if (size === 0 || size === 0xffffffff || size > remaining) size = remaining;
      dataSize = size;
    } else if (id === "smpl" && size >= 36) {
      const s = await read(body, body + Math.min(size, 36 + 24));
      const loops = s.length >= 36 ? u32(s, 28) : 0;
      if (loops > 0 && s.length >= 60) {
        const type = u32(s, 36 + 4);
        const start = u32(s, 36 + 8);
        const endInclusive = u32(s, 36 + 12);
        if (type === 0 && endInclusive >= start) loop = { start, end: endInclusive + 1 };
      }
    }
    off = body + size + (size % 2);
  }

  if (!fmt || dataSize === null) return null;
  if (!SUPPORTED_FORMATS.has(fmt.format) || !fmt.channels || !fmt.sampleRateHz || !fmt.blockAlign) return null;
  const frames = Math.floor(dataSize / fmt.blockAlign);
  if (loop && loop.end > frames) loop = loop.start < frames ? { start: loop.start, end: frames } : null;
  return {
    format: fmt.format,
    channels: fmt.channels,
    sampleRateHz: fmt.sampleRateHz,
    bitDepth: fmt.bitDepth,
    frames,
    durationSeconds: frames / fmt.sampleRateHz,
    loop,
  };
}

/** Builds a WAV file (tests and fixtures): silence, optional smpl loop, optional chunk after data. */
export function makeWav(opts: {
  sampleRateHz?: number;
  bitDepth?: 16 | 24;
  channels?: number;
  frames: number;
  loop?: { start: number; endInclusive: number };
}): Uint8Array {
  const sr = opts.sampleRateHz ?? 48000;
  const bd = opts.bitDepth ?? 24;
  const ch = opts.channels ?? 2;
  const blockAlign = (bd / 8) * ch;
  const dataSize = opts.frames * blockAlign;
  const smplSize = opts.loop ? 36 + 24 : 0;
  const total = 12 + 8 + 16 + 8 + dataSize + (dataSize % 2) + (opts.loop ? 8 + smplSize : 0);
  const b = new Uint8Array(total);
  const v = new DataView(b.buffer);
  const w = (at: number, s: string) => [...s].forEach((c, i) => (b[at + i] = c.charCodeAt(0)));
  w(0, "RIFF");
  v.setUint32(4, total - 8, true);
  w(8, "WAVE");
  w(12, "fmt ");
  v.setUint32(16, 16, true);
  v.setUint16(20, 1, true);
  v.setUint16(22, ch, true);
  v.setUint32(24, sr, true);
  v.setUint32(28, sr * blockAlign, true);
  v.setUint16(32, blockAlign, true);
  v.setUint16(34, bd, true);
  w(36, "data");
  v.setUint32(40, dataSize, true);
  if (opts.loop) {
    const at = 44 + dataSize + (dataSize % 2);
    w(at, "smpl");
    v.setUint32(at + 4, smplSize, true);
    v.setUint32(at + 8 + 28, 1, true);
    v.setUint32(at + 8 + 36 + 4, 0, true);
    v.setUint32(at + 8 + 36 + 8, opts.loop.start, true);
    v.setUint32(at + 8 + 36 + 12, opts.loop.endInclusive, true);
  }
  return b;
}
