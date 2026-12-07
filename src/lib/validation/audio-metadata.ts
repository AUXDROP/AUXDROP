/**
 * Server-side file inspection: identifies the real format from magic bytes
 * (never trusting the browser-supplied MIME type) and reads audio duration
 * from container headers, so the 600 s limit is enforced on the server too.
 *
 * Works on a byte-range reader, so only the first few KB of a 25 MB upload
 * ever need to be fetched from Storage.
 */

export type SniffedType = "audio/mpeg" | "audio/wav" | "audio/flac" | "image/png" | "image/jpeg" | "image/webp";

/** Reads bytes [start, end) of the file. May return fewer bytes at EOF. */
export type RangeReader = (start: number, end: number) => Promise<Uint8Array>;

export const HEAD_BYTES = 64 * 1024;

const ascii = (b: Uint8Array, at: number, len: number) =>
  String.fromCharCode(...b.subarray(at, at + len));

const u32le = (b: Uint8Array, at: number) =>
  (b[at]! | (b[at + 1]! << 8) | (b[at + 2]! << 16) | (b[at + 3]! << 24)) >>> 0;
const u32be = (b: Uint8Array, at: number) =>
  ((b[at]! << 24) | (b[at + 1]! << 16) | (b[at + 2]! << 8) | b[at + 3]!) >>> 0;

function id3Size(b: Uint8Array): number {
  if (b.length < 10 || ascii(b, 0, 3) !== "ID3") return 0;
  const size = ((b[6]! & 0x7f) << 21) | ((b[7]! & 0x7f) << 14) | ((b[8]! & 0x7f) << 7) | (b[9]! & 0x7f);
  const footer = b[5]! & 0x10 ? 10 : 0;
  return 10 + size + footer;
}

export function sniffType(head: Uint8Array): SniffedType | null {
  if (head.length >= 12 && ascii(head, 0, 4) === "RIFF") {
    const form = ascii(head, 8, 4);
    if (form === "WAVE") return "audio/wav";
    if (form === "WEBP") return "image/webp";
  }
  if (head.length >= 4 && ascii(head, 0, 4) === "fLaC") return "audio/flac";
  if (head.length >= 8 && head[0] === 0x89 && ascii(head, 1, 3) === "PNG") return "image/png";
  if (head.length >= 3 && head[0] === 0xff && head[1] === 0xd8 && head[2] === 0xff) return "image/jpeg";
  if (head.length >= 3 && ascii(head, 0, 3) === "ID3") return "audio/mpeg";
  if (head.length >= 4 && parseMpegFrameHeader(head, 0)) return "audio/mpeg";
  return null;
}

/** Whether a sniffed type satisfies the MIME type the client declared. */
export function mimeMatches(sniffed: SniffedType | null, declared: string): boolean {
  if (!sniffed) return false;
  if (sniffed === "audio/wav") return declared === "audio/wav" || declared === "audio/x-wav";
  return sniffed === declared;
}

// ---------------------------------------------------------------------------
// WAV
// ---------------------------------------------------------------------------

function wavDuration(b: Uint8Array, totalSize: number): number | null {
  let off = 12;
  let byteRate = 0;
  while (off + 8 <= b.length) {
    const id = ascii(b, off, 4);
    const size = u32le(b, off + 4);
    const body = off + 8;
    if (id === "fmt " && body + 12 <= b.length) {
      byteRate = u32le(b, body + 8);
    } else if (id === "data") {
      if (!byteRate) return null;
      const remaining = totalSize - body;
      const dataSize = size === 0 || size === 0xffffffff || size > remaining ? remaining : size;
      return dataSize / byteRate;
    }
    off = body + size + (size % 2);
  }
  return null;
}

// ---------------------------------------------------------------------------
// FLAC (STREAMINFO is always the first metadata block)
// ---------------------------------------------------------------------------

function flacDuration(b: Uint8Array): number | null {
  if (b.length < 4 + 4 + 18) return null;
  const blockType = b[4]! & 0x7f;
  if (blockType !== 0) return null;
  const si = 8;
  const sampleRate = (b[si + 10]! << 12) | (b[si + 11]! << 4) | (b[si + 12]! >> 4);
  const totalSamples = (b[si + 13]! & 0x0f) * 2 ** 32 + u32be(b, si + 14);
  if (!sampleRate || !totalSamples) return null;
  return totalSamples / sampleRate;
}

// ---------------------------------------------------------------------------
// MP3 (Xing/Info or VBRI frame count, else constant-bitrate estimate)
// ---------------------------------------------------------------------------

const BITRATES: Record<string, number[]> = {
  "1-1": [0, 32, 64, 96, 128, 160, 192, 224, 256, 288, 320, 352, 384, 416, 448],
  "1-2": [0, 32, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320, 384],
  "1-3": [0, 32, 40, 48, 56, 64, 80, 96, 112, 128, 160, 192, 224, 256, 320],
  "2-1": [0, 32, 48, 56, 64, 80, 96, 112, 128, 144, 160, 176, 192, 224, 256],
  "2-2": [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160],
  "2-3": [0, 8, 16, 24, 32, 40, 48, 56, 64, 80, 96, 112, 128, 144, 160],
};
const SAMPLE_RATES: Record<number, number[]> = {
  1: [44100, 48000, 32000],
  2: [22050, 24000, 16000],
  25: [11025, 12000, 8000],
};

interface MpegFrame {
  version: 1 | 2 | 25;
  layer: 1 | 2 | 3;
  bitrateKbps: number;
  sampleRate: number;
  mono: boolean;
  samplesPerFrame: number;
  frameLength: number;
}

function parseMpegFrameHeader(b: Uint8Array, at: number): MpegFrame | null {
  if (at + 4 > b.length) return null;
  if (b[at] !== 0xff || (b[at + 1]! & 0xe0) !== 0xe0) return null;
  const vBits = (b[at + 1]! >> 3) & 3;
  const lBits = (b[at + 1]! >> 1) & 3;
  if (vBits === 1 || lBits === 0) return null;
  const version = vBits === 3 ? 1 : vBits === 2 ? 2 : 25;
  const layer = (4 - lBits) as 1 | 2 | 3;
  const brIdx = b[at + 2]! >> 4;
  const srIdx = (b[at + 2]! >> 2) & 3;
  if (brIdx === 0 || brIdx === 15 || srIdx === 3) return null;
  const bitrateKbps = BITRATES[`${version === 1 ? 1 : 2}-${layer}`]![brIdx]!;
  const sampleRate = SAMPLE_RATES[version]![srIdx]!;
  const padding = (b[at + 2]! >> 1) & 1;
  const mono = b[at + 3]! >> 6 === 3;
  const samplesPerFrame = layer === 1 ? 384 : layer === 2 ? 1152 : version === 1 ? 1152 : 576;
  const frameLength =
    layer === 1
      ? Math.floor((12 * bitrateKbps * 1000) / sampleRate + padding) * 4
      : Math.floor(((samplesPerFrame / 8) * bitrateKbps * 1000) / sampleRate) + padding;
  return { version, layer, bitrateKbps, sampleRate, mono, samplesPerFrame, frameLength };
}

function mp3Duration(b: Uint8Array, start: number, totalSize: number): number | null {
  // Find the first plausible frame whose successor also syncs.
  let at = start;
  let frame: MpegFrame | null = null;
  const limit = Math.min(b.length - 4, start + 16 * 1024);
  for (; at <= limit; at++) {
    const f = parseMpegFrameHeader(b, at);
    if (!f || f.frameLength < 24) continue;
    const next = at + f.frameLength;
    if (next + 4 <= b.length && !parseMpegFrameHeader(b, next)) continue;
    frame = f;
    break;
  }
  if (!frame) return null;

  const sideInfo = frame.version === 1 ? (frame.mono ? 17 : 32) : frame.mono ? 9 : 17;
  const xingAt = at + 4 + sideInfo;
  const tag = xingAt + 8 <= b.length ? ascii(b, xingAt, 4) : "";
  if (tag === "Xing" || tag === "Info") {
    const flags = u32be(b, xingAt + 4);
    if (flags & 1 && xingAt + 12 <= b.length) {
      const frames = u32be(b, xingAt + 8);
      if (frames > 0) return (frames * frame.samplesPerFrame) / frame.sampleRate;
    }
  }
  const vbriAt = at + 4 + 32;
  if (vbriAt + 18 <= b.length && ascii(b, vbriAt, 4) === "VBRI") {
    const frames = u32be(b, vbriAt + 14);
    if (frames > 0) return (frames * frame.samplesPerFrame) / frame.sampleRate;
  }
  // Constant bitrate: audio bytes / byte rate.
  return ((totalSize - at) * 8) / (frame.bitrateKbps * 1000);
}

// ---------------------------------------------------------------------------
// Public API
// ---------------------------------------------------------------------------

export interface AudioProbe {
  type: SniffedType | null;
  durationSeconds: number | null;
}

/** Identifies an audio file and reads its duration from headers. */
export async function probeAudio(read: RangeReader, totalSize: number): Promise<AudioProbe> {
  let head = await read(0, Math.min(HEAD_BYTES, totalSize));
  const type = sniffType(head);
  try {
    if (type === "audio/wav") return { type, durationSeconds: wavDuration(head, totalSize) };
    if (type === "audio/flac") return { type, durationSeconds: flacDuration(head) };
    if (type === "audio/mpeg") {
      // Skip an ID3v2 tag (it can hold large embedded artwork).
      const skip = id3Size(head);
      let base = 0;
      if (skip > 0) {
        if (skip + 4 * 1024 > head.length) {
          head = await read(skip, Math.min(skip + HEAD_BYTES, totalSize));
          base = 0;
          const d = mp3Duration(head, base, totalSize - skip);
          return { type, durationSeconds: d };
        }
        base = skip;
      }
      return { type, durationSeconds: mp3Duration(head, base, totalSize) };
    }
  } catch {
    return { type, durationSeconds: null };
  }
  return { type, durationSeconds: null };
}

/** Convenience reader over an in-memory buffer (tests, local backend). */
export const bufferReader =
  (bytes: Uint8Array): RangeReader =>
  async (start, end) =>
    bytes.subarray(start, Math.min(end, bytes.length));
