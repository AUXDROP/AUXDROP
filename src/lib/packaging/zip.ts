/**
 * Streaming ZIP writer (stored entries, no compression: WAV barely
 * compresses, and storing keeps CPU and memory flat on a serverless
 * function). Each entry is fetched only when the stream reaches it, so at
 * most one file is in memory at a time. Supports archives under 4 GB
 * (AUXDROP caps a pack at 2 GB).
 *
 * No Node-only imports: the free Engine Packager runs this same writer in the
 * browser. Hashes use Web Crypto (global in browsers and Node 22). The
 * whole-archive hash for ?checksum=1 lives in stream-hash.ts (server).
 * Streamed entries (the .unitypackage) are hashed with the incremental
 * pure-TypeScript SHA-256 in sha256.ts.
 */
import { Sha256 } from "./sha256";

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n++) {
    let c = n;
    for (let k = 0; k < 8; k++) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();

export function crc32(data: Uint8Array, seed = 0): number {
  let c = (seed ^ 0xffffffff) >>> 0;
  for (let i = 0; i < data.length; i++) c = CRC_TABLE[(c ^ data[i]!) & 0xff]! ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

export type ZipEntry =
  | {
      path: string;
      /** Called when the writer reaches this entry. */
      data: () => Promise<Uint8Array>;
    }
  | {
      path: string;
      /**
       * Called when the writer reaches this entry; chunks are written as they
       * arrive (sizes and CRC go in a data descriptor), so a large generated
       * entry such as a .unitypackage never sits in memory whole.
       */
      stream: () => AsyncIterable<Uint8Array>;
    };

function dosDateTime(d: Date): { time: number; date: number } {
  return {
    time: (d.getUTCHours() << 11) | (d.getUTCMinutes() << 5) | Math.floor(d.getUTCSeconds() / 2),
    date: ((Math.max(1980, d.getUTCFullYear()) - 1980) << 9) | ((d.getUTCMonth() + 1) << 5) | d.getUTCDate(),
  };
}

/** Rejects absolute paths, "..", backslashes, and control characters. */
export function safeZipPath(p: string): boolean {
  return p.length > 0 && p.length < 400 && !p.startsWith("/") && !p.includes("\\") && !p.split("/").some((s) => s === ".." || s === ".") && !/[\x00-\x1f]/.test(p);
}

/** Fixed entry timestamp so the same pack, layout, and buyer always produce byte-identical zips. */
export const ZIP_EPOCH = new Date(Date.UTC(2026, 0, 1));

export interface ZipOptions {
  /** Entry timestamp (default ZIP_EPOCH, which keeps archives deterministic). */
  now?: Date;
  /**
   * Appends a SHA256SUMS.txt at this path listing the SHA-256 of every entry,
   * relative to the folder that holds it (`sha256sum -c SHA256SUMS.txt` from there).
   * Hashes are computed as each entry streams, so files are read once.
   * A list writes one file per folder (several layouts in one archive), each
   * covering only the entries under its own folder.
   */
  checksumsPath?: string | string[];
}

export async function sha256Hex(data: Uint8Array): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest("SHA-256", data as Uint8Array<ArrayBuffer>);
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, "0")).join("");
}

/** One line per entry in `sha256sum` format, paths relative to `dir`. */
export function checksumLines(sums: { path: string; hash: string }[], dir: string): string {
  const prefix = dir ? `${dir}/` : "";
  return sums.map((x) => `${x.hash}  ${x.path.startsWith(prefix) ? x.path.slice(prefix.length) : x.path}`).join("\n") + "\n";
}

function localHeader(name: Uint8Array, time: number, date: number, crc: number, size: number, descriptor: boolean): Uint8Array {
  const local = new Uint8Array(30 + name.length);
  const lv = new DataView(local.buffer);
  lv.setUint32(0, 0x04034b50, true);
  lv.setUint16(4, 20, true);
  lv.setUint16(6, descriptor ? 0x0808 : 0x0800, true); // UTF-8 names (+ data descriptor)
  lv.setUint16(8, 0, true); // stored
  lv.setUint16(10, time, true);
  lv.setUint16(12, date, true);
  lv.setUint32(14, descriptor ? 0 : crc, true);
  lv.setUint32(18, descriptor ? 0 : size, true);
  lv.setUint32(22, descriptor ? 0 : size, true);
  lv.setUint16(26, name.length, true);
  local.set(name, 30);
  return local;
}

function centralRecord(name: Uint8Array, time: number, date: number, crc: number, size: number, offset: number, descriptor: boolean): Uint8Array {
  const cd = new Uint8Array(46 + name.length);
  const cv = new DataView(cd.buffer);
  cv.setUint32(0, 0x02014b50, true);
  cv.setUint16(4, 20, true);
  cv.setUint16(6, 20, true);
  cv.setUint16(8, descriptor ? 0x0808 : 0x0800, true);
  cv.setUint16(10, 0, true);
  cv.setUint16(12, time, true);
  cv.setUint16(14, date, true);
  cv.setUint32(16, crc, true);
  cv.setUint32(20, size, true);
  cv.setUint32(24, size, true);
  cv.setUint16(28, name.length, true);
  cv.setUint32(42, offset, true);
  cd.set(name, 46);
  return cd;
}

export function zipStream(entries: ZipEntry[], opts: Date | ZipOptions = {}): ReadableStream<Uint8Array> {
  const o: ZipOptions = opts instanceof Date ? { now: opts } : opts;
  const enc = new TextEncoder();
  const { time, date } = dosDateTime(o.now ?? ZIP_EPOCH);
  const sums: { path: string; hash: string }[] = [];
  const queue: ZipEntry[] = [...entries];
  const sumPaths = o.checksumsPath === undefined ? [] : Array.isArray(o.checksumsPath) ? o.checksumsPath : [o.checksumsPath];
  for (const at of sumPaths) {
    const dir = at.includes("/") ? at.slice(0, at.lastIndexOf("/")) : "";
    const under = (path: string) => !dir || path.startsWith(`${dir}/`);
    queue.push({ path: at, data: async () => enc.encode(checksumLines(sums.filter((x) => under(x.path)), dir)) });
  }
  const central: Uint8Array[] = [];
  let offset = 0;
  let i = 0;
  // The streamed entry being written, if any.
  let open: { path: string; name: Uint8Array; it: AsyncIterator<Uint8Array>; crc: number; size: number; start: number; hash: Sha256 | null } | null = null;
  const tooBig = (n: number) => {
    if (n > 0xfffffff0) throw new Error("Archive too large");
  };

  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      if (open) {
        const r = await open.it.next();
        if (!r.done) {
          const chunk = r.value;
          if (chunk.length) {
            open.crc = crc32(chunk, open.crc);
            open.size += chunk.length;
            open.hash?.update(chunk);
            tooBig(offset + open.size);
            controller.enqueue(chunk);
          }
          return;
        }
        const desc = new Uint8Array(16);
        const dv = new DataView(desc.buffer);
        dv.setUint32(0, 0x08074b50, true);
        dv.setUint32(4, open.crc, true);
        dv.setUint32(8, open.size, true);
        dv.setUint32(12, open.size, true);
        controller.enqueue(desc);
        central.push(centralRecord(open.name, time, date, open.crc, open.size, open.start, true));
        if (open.hash) sums.push({ path: open.path, hash: open.hash.digestHex() });
        offset += open.size + desc.length;
        open = null;
        return;
      }
      if (i < queue.length) {
        const e = queue[i++]!;
        if (!safeZipPath(e.path)) throw new Error(`Unsafe zip path: ${e.path}`);
        const name = enc.encode(e.path);
        if ("stream" in e) {
          const local = localHeader(name, time, date, 0, 0, true);
          open = { path: e.path, name, it: e.stream()[Symbol.asyncIterator](), crc: 0, size: 0, start: offset, hash: sumPaths.length ? new Sha256() : null };
          controller.enqueue(local);
          offset += local.length;
          return;
        }
        const data = await e.data();
        const crc = crc32(data);
        if (sumPaths.length && !sumPaths.includes(e.path)) sums.push({ path: e.path, hash: await sha256Hex(data) });
        tooBig(offset + data.length);
        const local = localHeader(name, time, date, crc, data.length, false);
        central.push(centralRecord(name, time, date, crc, data.length, offset, false));
        controller.enqueue(local);
        if (data.length) controller.enqueue(data);
        offset += local.length + data.length;
        return;
      }
      const cdSize = central.reduce((n, c) => n + c.length, 0);
      for (const c of central) controller.enqueue(c);
      const end = new Uint8Array(22);
      const ev = new DataView(end.buffer);
      ev.setUint32(0, 0x06054b50, true);
      ev.setUint16(8, central.length, true);
      ev.setUint16(10, central.length, true);
      ev.setUint32(12, cdSize, true);
      ev.setUint32(16, offset, true);
      controller.enqueue(end);
      controller.close();
    },
    async cancel() {
      await open?.it.return?.();
    },
  });
}

/** Reads a stored-only zip back into { path: bytes } via its central directory (tests). */
export function readStoredZip(buf: Uint8Array): Map<string, Uint8Array> {
  const out = new Map<string, Uint8Array>();
  const v = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  const dec = new TextDecoder();
  let eocd = buf.length - 22;
  while (eocd >= 0 && v.getUint32(eocd, true) !== 0x06054b50) eocd--;
  if (eocd < 0) throw new Error("Not a zip");
  const count = v.getUint16(eocd + 10, true);
  let at = v.getUint32(eocd + 16, true);
  for (let n = 0; n < count; n++) {
    if (v.getUint32(at, true) !== 0x02014b50) throw new Error("Bad central directory");
    const crc = v.getUint32(at + 16, true);
    const size = v.getUint32(at + 20, true);
    const nameLen = v.getUint16(at + 28, true);
    const cdExtra = v.getUint16(at + 30, true) + v.getUint16(at + 32, true);
    const local = v.getUint32(at + 42, true);
    const name = dec.decode(buf.subarray(at + 46, at + 46 + nameLen));
    if (v.getUint32(local, true) !== 0x04034b50) throw new Error(`Bad local header: ${name}`);
    const start = local + 30 + v.getUint16(local + 26, true) + v.getUint16(local + 28, true);
    const data = buf.subarray(start, start + size);
    if (crc32(data) !== crc) throw new Error(`CRC mismatch: ${name}`);
    out.set(name, data);
    at += 46 + nameLen + cdExtra;
  }
  return out;
}
