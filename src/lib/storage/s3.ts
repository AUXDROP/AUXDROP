/**
 * Minimal S3 client for Cloudflare R2 (path-style URLs, region "auto").
 * Only what AUXDROP needs: presigned PUT/GET, HEAD, ranged GET, PUT, DELETE,
 * and ListObjectsV2 by prefix.
 */
import { presignUrl, signRequest, uriEncode, type S3Credentials } from "./sigv4";

export interface S3Config extends S3Credentials {
  /** e.g. https://<account id>.r2.cloudflarestorage.com (no bucket). */
  endpoint: string;
  bucket: string;
}

export interface S3Client {
  objectUrl(key: string): string;
  presignPut(key: string, expiresIn: number): string;
  presignGet(key: string, expiresIn: number, downloadName?: string): string;
  head(key: string): Promise<{ size: number; contentType: string | null } | null>;
  getRange(key: string, start: number, endExclusive: number): Promise<Uint8Array>;
  get(key: string): Promise<Uint8Array>;
  put(key: string, body: Uint8Array, contentType: string): Promise<void>;
  delete(key: string): Promise<void>;
  list(prefix: string): Promise<string[]>;
}

export function createS3Client(cfg: S3Config, fetchImpl: typeof fetch = fetch): S3Client {
  const base = cfg.endpoint.replace(/\/+$/, "");
  const objectUrl = (key: string) => `${base}/${uriEncode(cfg.bucket)}/${uriEncode(key, true)}`;
  const send = async (method: string, url: string, headers: Record<string, string> = {}, body?: Uint8Array) => {
    const signed = signRequest(method, url, cfg, { headers, body: body ?? null });
    return fetchImpl(url, { method, headers: signed, body: body ? Buffer.from(body) : undefined, cache: "no-store" });
  };

  return {
    objectUrl,
    presignPut: (key, expiresIn) => presignUrl("PUT", objectUrl(key), cfg, expiresIn),
    presignGet(key, expiresIn, downloadName) {
      const url = new URL(objectUrl(key));
      if (downloadName) url.searchParams.set("response-content-disposition", `attachment; filename="${downloadName.replace(/["\\\r\n]/g, "_")}"`);
      return presignUrl("GET", url.toString(), cfg, expiresIn);
    },
    async head(key) {
      const res = await send("HEAD", objectUrl(key));
      if (res.status === 404) return null;
      if (!res.ok) throw new Error(`R2 HEAD failed: ${res.status}`);
      return { size: Number(res.headers.get("content-length") ?? 0), contentType: res.headers.get("content-type") };
    },
    async getRange(key, start, endExclusive) {
      if (endExclusive <= start) return new Uint8Array();
      const res = await send("GET", objectUrl(key), { range: `bytes=${start}-${endExclusive - 1}` });
      if (res.status === 416) return new Uint8Array();
      if (!res.ok) throw new Error(`R2 read failed: ${res.status}`);
      const buf = new Uint8Array(await res.arrayBuffer());
      return res.status === 206 ? buf : buf.subarray(start, endExclusive);
    },
    async get(key) {
      const res = await send("GET", objectUrl(key));
      if (!res.ok) throw new Error(`R2 read failed: ${res.status}`);
      return new Uint8Array(await res.arrayBuffer());
    },
    async put(key, body, contentType) {
      const res = await send("PUT", objectUrl(key), { "content-type": contentType }, body);
      if (!res.ok) throw new Error(`R2 write failed: ${res.status}`);
    },
    async delete(key) {
      const res = await send("DELETE", objectUrl(key));
      if (!res.ok && res.status !== 404) throw new Error(`R2 delete failed: ${res.status}`);
    },
    async list(prefix) {
      const keys: string[] = [];
      let token: string | null = null;
      for (let page = 0; page < 1000; page++) {
        const url = new URL(`${base}/${uriEncode(cfg.bucket)}`);
        url.searchParams.set("list-type", "2");
        url.searchParams.set("prefix", prefix);
        if (token) url.searchParams.set("continuation-token", token);
        const res = await send("GET", url.toString());
        if (!res.ok) throw new Error(`R2 list failed: ${res.status}`);
        const xml = await res.text();
        for (const m of xml.matchAll(/<Key>([^<]*)<\/Key>/g)) keys.push(decodeXml(m[1]!));
        const next = /<NextContinuationToken>([^<]*)<\/NextContinuationToken>/.exec(xml)?.[1];
        if (!/<IsTruncated>true<\/IsTruncated>/.test(xml) || !next) break;
        token = decodeXml(next);
      }
      return keys;
    },
  };
}

const decodeXml = (s: string) =>
  s.replace(/&lt;/g, "<").replace(/&gt;/g, ">").replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&amp;/g, "&");
