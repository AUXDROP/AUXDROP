/**
 * Minimal ustar writer + gzip, for .unitypackage files (a gzipped tar of
 * GUID folders). Entries are pulled one at a time so a pack's WAVs stream
 * through without the whole package sitting in memory. Output is
 * deterministic: fixed mtime, uid/gid 0, sorted input, and a hand-written
 * gzip of stored deflate blocks (no zlib, so the bytes are the same on every
 * platform and the writer has no Node-only imports).
 */
import { crc32 } from "./zip";

export interface TarFile {
  name: string;
  data: () => Promise<Uint8Array>;
}

const BLOCK = 512;

function writeString(buf: Uint8Array, at: number, len: number, s: string) {
  const b = new TextEncoder().encode(s);
  if (b.length > len) throw new Error(`Tar field too long: ${s}`);
  buf.set(b, at);
}

function writeOctal(buf: Uint8Array, at: number, len: number, n: number) {
  writeString(buf, at, len, n.toString(8).padStart(len - 1, "0") + "\0");
}

/** One 512-byte ustar header for a regular file. */
export function tarHeader(name: string, size: number, mtimeSeconds: number): Uint8Array {
  if (!name || name.length > 100 || name.startsWith("/") || name.split("/").includes("..")) throw new Error(`Unsafe tar name: ${name}`);
  const h = new Uint8Array(BLOCK);
  writeString(h, 0, 100, name);
  writeOctal(h, 100, 8, 0o644);
  writeOctal(h, 108, 8, 0);
  writeOctal(h, 116, 8, 0);
  writeOctal(h, 124, 12, size);
  writeOctal(h, 136, 12, mtimeSeconds);
  h.fill(0x20, 148, 156); // checksum counts as spaces
  h[156] = 0x30; // '0' regular file
  writeString(h, 257, 6, "ustar\0");
  writeString(h, 263, 2, "00");
  writeString(h, 265, 32, "root");
  writeString(h, 297, 32, "root");
  let sum = 0;
  for (let i = 0; i < BLOCK; i++) sum += h[i]!;
  writeString(h, 148, 8, sum.toString(8).padStart(6, "0") + "\0 ");
  return h;
}

/** The tar stream: header, data, padding per file, then two zero blocks. */
export async function* tarChunks(files: TarFile[], mtimeSeconds: number): AsyncGenerator<Uint8Array> {
  for (const f of files) {
    const data = await f.data();
    yield tarHeader(f.name, data.length, mtimeSeconds);
    if (data.length) yield data;
    const pad = (BLOCK - (data.length % BLOCK)) % BLOCK;
    if (pad) yield new Uint8Array(pad);
  }
  yield new Uint8Array(BLOCK * 2);
}

const STORED_MAX = 0xffff;

/**
 * gzip (RFC 1952) whose deflate stream is only stored blocks (RFC 1951
 * BTYPE 00): WAV barely compresses, and this keeps CPU flat on a serverless
 * function, like the outer zip. Header: no name, mtime 0, OS 3 (Unix).
 */
export async function* gzipChunks(source: AsyncIterable<Uint8Array>): AsyncGenerator<Uint8Array> {
  yield new Uint8Array([0x1f, 0x8b, 8, 0, 0, 0, 0, 0, 0, 3]);
  let crc = 0;
  let size = 0;
  let pending: Uint8Array | null = null; // held back so the last block can carry BFINAL
  const block = (data: Uint8Array, final: boolean) => {
    const out = new Uint8Array(5 + data.length);
    out[0] = final ? 1 : 0;
    out[1] = data.length & 0xff;
    out[2] = data.length >>> 8;
    out[3] = ~data.length & 0xff;
    out[4] = (~data.length >>> 8) & 0xff;
    out.set(data, 5);
    return out;
  };
  for await (const chunk of source) {
    crc = crc32(chunk, crc);
    size = (size + chunk.length) >>> 0;
    for (let at = 0; at < chunk.length; at += STORED_MAX) {
      if (pending) yield block(pending, false);
      pending = chunk.subarray(at, Math.min(chunk.length, at + STORED_MAX));
    }
  }
  yield block(pending ?? new Uint8Array(), true);
  const trailer = new Uint8Array(8);
  const v = new DataView(trailer.buffer);
  v.setUint32(0, crc, true);
  v.setUint32(4, size, true);
  yield trailer;
}

export const tarGzChunks = (files: TarFile[], mtimeSeconds: number) => gzipChunks(tarChunks(files, mtimeSeconds));

/** Reads a (gunzipped) tar back into { name: bytes } and checks header checksums (tests). */
export function readTar(buf: Uint8Array): Map<string, Uint8Array> {
  const out = new Map<string, Uint8Array>();
  const dec = new TextDecoder();
  let at = 0;
  while (at + BLOCK <= buf.length) {
    const h = buf.subarray(at, at + BLOCK);
    if (h.every((b) => b === 0)) break;
    const field = (s: number, l: number) => dec.decode(h.subarray(s, s + l)).replace(/\0.*$/s, "");
    let sum = 0;
    for (let i = 0; i < BLOCK; i++) sum += i >= 148 && i < 156 ? 0x20 : h[i]!;
    if (parseInt(field(148, 8).trim(), 8) !== sum) throw new Error(`Bad tar checksum at ${at}`);
    if (field(257, 6) !== "ustar") throw new Error("Not ustar");
    const name = field(0, 100);
    const size = parseInt(field(124, 12), 8);
    out.set(name, buf.subarray(at + BLOCK, at + BLOCK + size));
    at += BLOCK + Math.ceil(size / BLOCK) * BLOCK;
  }
  return out;
}
