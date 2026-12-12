/**
 * Reads a .zip the visitor dropped into the free Engine Packager, in the
 * browser. Only the central directory is parsed up front; each entry is
 * sliced (stored) or inflated (deflate, via the built-in DecompressionStream)
 * when it is needed, so nothing is uploaded and no library is loaded.
 */

export interface ZipListing {
  path: string;
  /** 0 = stored, 8 = deflate. */
  method: number;
  compressedSize: number;
  size: number;
  /** Offset of the local file header. */
  offset: number;
  encrypted: boolean;
}

const u16 = (v: DataView, at: number) => v.getUint16(at, true);
const u32 = (v: DataView, at: number) => v.getUint32(at, true);

async function bytes(blob: Blob, start: number, end: number): Promise<DataView> {
  const buf = await blob.slice(start, end).arrayBuffer();
  return new DataView(buf);
}

function decodeName(raw: Uint8Array): string {
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(raw);
  } catch {
    return String.fromCharCode(...raw);
  }
}

/** Lists the entries of a zip (files only). Throws a readable message on anything it can't read. */
export async function listZip(blob: Blob): Promise<ZipListing[]> {
  if (blob.size < 22) throw new Error("This zip is empty or damaged.");
  const tailStart = Math.max(0, blob.size - (0xffff + 22));
  const tail = await bytes(blob, tailStart, blob.size);
  let eocd = -1;
  for (let i = tail.byteLength - 22; i >= 0; i--) {
    if (u32(tail, i) === 0x06054b50) {
      eocd = i;
      break;
    }
  }
  if (eocd < 0) throw new Error("This doesn't look like a zip file.");
  const count = u16(tail, eocd + 10);
  const cdSize = u32(tail, eocd + 12);
  const cdOffset = u32(tail, eocd + 16);
  if (count === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) throw new Error("Zip64 archives aren't supported. Zip the WAVs again (under 4 GB) or drop them directly.");
  if (cdOffset + cdSize > blob.size) throw new Error("This zip is damaged (the file list is cut off).");

  const cd = await bytes(blob, cdOffset, cdOffset + cdSize);
  const out: ZipListing[] = [];
  let at = 0;
  for (let n = 0; n < count; n++) {
    if (at + 46 > cd.byteLength || u32(cd, at) !== 0x02014b50) throw new Error("This zip is damaged (bad file list).");
    const flags = u16(cd, at + 8);
    const method = u16(cd, at + 10);
    const compressedSize = u32(cd, at + 20);
    const size = u32(cd, at + 24);
    const nameLen = u16(cd, at + 28);
    const extraLen = u16(cd, at + 30);
    const commentLen = u16(cd, at + 32);
    const offset = u32(cd, at + 42);
    const path = decodeName(new Uint8Array(cd.buffer, cd.byteOffset + at + 46, nameLen)).replace(/\\/g, "/");
    at += 46 + nameLen + extraLen + commentLen;
    if (path.endsWith("/")) continue;
    out.push({ path, method, compressedSize, size, offset, encrypted: (flags & 1) === 1 });
  }
  return out;
}

/** The entry's uncompressed bytes as a Blob. */
export async function extractZipEntry(blob: Blob, e: ZipListing): Promise<Blob> {
  if (e.encrypted) throw new Error(`${e.path} is password-protected.`);
  const head = await bytes(blob, e.offset, e.offset + 30);
  if (head.byteLength < 30 || u32(head, 0) !== 0x04034b50) throw new Error(`${e.path}: damaged zip entry.`);
  const start = e.offset + 30 + u16(head, 26) + u16(head, 28);
  const raw = blob.slice(start, start + e.compressedSize);
  if (e.method === 0) return raw;
  if (e.method !== 8) throw new Error(`${e.path} uses a zip compression method this tool can't read. Re-zip it with standard (deflate) compression.`);
  const inflated = raw.stream().pipeThrough(new DecompressionStream("deflate-raw"));
  const out = await new Response(inflated).blob();
  if (out.size !== e.size) throw new Error(`${e.path}: damaged zip entry.`);
  return out;
}
