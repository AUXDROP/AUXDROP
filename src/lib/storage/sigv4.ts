/**
 * AWS Signature Version 4 for S3-compatible storage (Cloudflare R2), with
 * plain node:crypto + fetch, like the Stripe client: no SDK. Two forms:
 *  - presignUrl(): query-string signature for browser/worker PUT and GET
 *    (only `host` is signed, so any Content-Type header is accepted).
 *  - signRequest(): Authorization header for server-side HEAD/GET/PUT/DELETE/list.
 * Checked against the published AWS S3 SigV4 examples in the unit tests.
 */
import { createHash, createHmac } from "node:crypto";

export interface S3Credentials {
  accessKeyId: string;
  secretAccessKey: string;
  region: string;
}

export const UNSIGNED_PAYLOAD = "UNSIGNED-PAYLOAD";
const EMPTY_SHA256 = "e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855";

const hmac = (key: Buffer | string, data: string) => createHmac("sha256", key).update(data, "utf8").digest();
export const sha256Hex = (data: string | Uint8Array) => createHash("sha256").update(data).digest("hex");

/** RFC 3986 encoding, as SigV4 requires (encodeURIComponent leaves !'()* alone). */
export function uriEncode(s: string, keepSlash = false): string {
  const out = encodeURIComponent(s).replace(/[!'()*]/g, (c) => `%${c.charCodeAt(0).toString(16).toUpperCase()}`);
  return keepSlash ? out.replace(/%2F/g, "/") : out;
}

export function amzDate(d: Date): { amz: string; day: string } {
  const amz = d.toISOString().replace(/[:-]|\.\d{3}/g, "");
  return { amz, day: amz.slice(0, 8) };
}

function signingKey(secret: string, day: string, region: string, service = "s3"): Buffer {
  return hmac(hmac(hmac(hmac(`AWS4${secret}`, day), region), service), "aws4_request");
}

function canonicalQuery(params: [string, string][]): string {
  return params
    .map(([k, v]) => [uriEncode(k), uriEncode(v)] as const)
    .sort(([a, av], [b, bv]) => (a < b ? -1 : a > b ? 1 : av < bv ? -1 : av > bv ? 1 : 0))
    .map(([k, v]) => `${k}=${v}`)
    .join("&");
}

/** The URL's path, already percent-encoded per segment by the caller (see objectUrl). */
const canonicalPath = (url: URL) => url.pathname || "/";

/** Query-string signed URL (X-Amz-*). `expiresIn` in seconds, 1 to 604800. */
export function presignUrl(
  method: "GET" | "PUT" | "HEAD",
  rawUrl: string,
  creds: S3Credentials,
  expiresIn: number,
  now: Date = new Date(),
): string {
  const url = new URL(rawUrl);
  const { amz, day } = amzDate(now);
  const scope = `${day}/${creds.region}/s3/aws4_request`;
  const params: [string, string][] = [...url.searchParams.entries()];
  params.push(
    ["X-Amz-Algorithm", "AWS4-HMAC-SHA256"],
    ["X-Amz-Credential", `${creds.accessKeyId}/${scope}`],
    ["X-Amz-Date", amz],
    ["X-Amz-Expires", String(Math.max(1, Math.min(604800, Math.floor(expiresIn))))],
    ["X-Amz-SignedHeaders", "host"],
  );
  const query = canonicalQuery(params);
  const canonical = [method, canonicalPath(url), query, `host:${url.host}\n`, "host", UNSIGNED_PAYLOAD].join("\n");
  const toSign = ["AWS4-HMAC-SHA256", amz, scope, sha256Hex(canonical)].join("\n");
  const signature = createHmac("sha256", signingKey(creds.secretAccessKey, day, creds.region)).update(toSign).digest("hex");
  return `${url.origin}${canonicalPath(url)}?${query}&X-Amz-Signature=${signature}`;
}

/**
 * Headers (Authorization, x-amz-date, x-amz-content-sha256) for a request.
 * Every header passed in is signed. `payloadHash` defaults to the body's SHA-256.
 */
export function signRequest(
  method: string,
  rawUrl: string,
  creds: S3Credentials,
  opts: { headers?: Record<string, string>; body?: Uint8Array | null; payloadHash?: string; now?: Date } = {},
): Record<string, string> {
  const url = new URL(rawUrl);
  const { amz, day } = amzDate(opts.now ?? new Date());
  const payloadHash = opts.payloadHash ?? (opts.body?.length ? sha256Hex(opts.body) : EMPTY_SHA256);
  const headers: Record<string, string> = {};
  for (const [k, v] of Object.entries(opts.headers ?? {})) headers[k.toLowerCase()] = String(v).trim().replace(/\s+/g, " ");
  headers.host = url.host;
  headers["x-amz-date"] = amz;
  headers["x-amz-content-sha256"] = payloadHash;
  const names = Object.keys(headers).sort();
  const scope = `${day}/${creds.region}/s3/aws4_request`;
  const canonical = [
    method.toUpperCase(),
    canonicalPath(url),
    canonicalQuery([...url.searchParams.entries()]),
    names.map((n) => `${n}:${headers[n]}\n`).join(""),
    names.join(";"),
    payloadHash,
  ].join("\n");
  const toSign = ["AWS4-HMAC-SHA256", amz, scope, sha256Hex(canonical)].join("\n");
  const signature = createHmac("sha256", signingKey(creds.secretAccessKey, day, creds.region)).update(toSign).digest("hex");
  const out: Record<string, string> = { ...headers };
  delete out.host; // fetch sets it
  out.authorization = `AWS4-HMAC-SHA256 Credential=${creds.accessKeyId}/${scope},SignedHeaders=${names.join(";")},Signature=${signature}`;
  return out;
}

/** Verifies a presigned URL (used by the fake S3 server in tests). */
export function verifyPresignedUrl(method: string, rawUrl: string, creds: S3Credentials, now: Date = new Date()): boolean {
  const url = new URL(rawUrl);
  const sig = url.searchParams.get("X-Amz-Signature");
  const date = url.searchParams.get("X-Amz-Date");
  const expires = Number(url.searchParams.get("X-Amz-Expires"));
  if (!sig || !date || !expires) return false;
  const signedAt = Date.UTC(+date.slice(0, 4), +date.slice(4, 6) - 1, +date.slice(6, 8), +date.slice(9, 11), +date.slice(11, 13), +date.slice(13, 15));
  if (now.getTime() > signedAt + expires * 1000) return false;
  const base = new URL(rawUrl);
  for (const k of ["X-Amz-Algorithm", "X-Amz-Credential", "X-Amz-Date", "X-Amz-Expires", "X-Amz-SignedHeaders", "X-Amz-Signature"]) base.searchParams.delete(k);
  const again = presignUrl(method as "GET", base.toString(), creds, expires, new Date(signedAt));
  return new URL(again).searchParams.get("X-Amz-Signature") === sig;
}
