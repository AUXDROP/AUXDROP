/**
 * Streaming ZIP writer (stored entries, no compression: WAV barely
 * compresses, and storing keeps CPU and memory flat on a serverless
 * function). Each entry is fetched only when the stream reaches it, so at
 * most one file is in memory at a time. Supports archives under 4 GB
 * (AUXDROP caps a pack at 2 GB).
 */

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

export interface ZipEntry {
  path: string;
  /** Called when the writer reaches this entry. */
  data: () => Promise<Uint8Array>;
}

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

export function zipStream(entries: ZipEntry[], now = new Date()): ReadableStream<Uint8Array> {
  const enc = new TextEncoder();
  const { time, date } = dosDateTime(now);
  const central: Uint8Array[] = [];
  let offset = 0;
  let i = 0;

  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      if (i < entries.length) {
        const e = entries[i++]!;
        if (!safeZipPath(e.path)) throw new Error(`Unsafe zip path: ${e.path}`);
        const name = enc.encode(e.path);
        const data = await e.data();
        const crc = crc32(data);
        if (offset + data.length > 0xfffffff0) throw new Error("Archive too large");

        const local = new Uint8Array(30 + name.length);
        const lv = new DataView(local.buffer);
        lv.setUint32(0, 0x04034b50, true);
        lv.setUint16(4, 20, true);
        lv.setUint16(6, 0x0800, true); // UTF-8 names
        lv.setUint16(8, 0, true); // stored
        lv.setUint16(10, time, true);
        lv.setUint16(12, date, true);
        lv.setUint32(14, crc, true);
        lv.setUint32(18, data.length, true);
        lv.setUint32(22, data.length, true);
        lv.setUint16(26, name.length, true);
        local.set(name, 30);

        const cd = new Uint8Array(46 + name.length);
        const cv = new DataView(cd.buffer);
        cv.setUint32(0, 0x02014b50, true);
        cv.setUint16(4, 20, true);
        cv.setUint16(6, 20, true);
        cv.setUint16(8, 0x0800, true);
        cv.setUint16(10, 0, true);
        cv.setUint16(12, time, true);
        cv.setUint16(14, date, true);
        cv.setUint32(16, crc, true);
        cv.setUint32(20, data.length, true);
        cv.setUint32(24, data.length, true);
        cv.setUint16(28, name.length, true);
        cv.setUint32(42, offset, true);
        cd.set(name, 46);
        central.push(cd);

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
  });
}

/** Reads a stored-only zip back into { path: bytes } (tests). */
export function readStoredZip(buf: Uint8Array): Map<string, Uint8Array> {
  const out = new Map<string, Uint8Array>();
  const v = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let at = 0;
  const dec = new TextDecoder();
  while (at + 30 <= buf.length && v.getUint32(at, true) === 0x04034b50) {
    const size = v.getUint32(at + 18, true);
    const nameLen = v.getUint16(at + 26, true);
    const extra = v.getUint16(at + 28, true);
    const name = dec.decode(buf.subarray(at + 30, at + 30 + nameLen));
    const start = at + 30 + nameLen + extra;
    const data = buf.subarray(start, start + size);
    if (crc32(data) !== v.getUint32(at + 14, true)) throw new Error(`CRC mismatch: ${name}`);
    out.set(name, data);
    at = start + size;
  }
  return out;
}
