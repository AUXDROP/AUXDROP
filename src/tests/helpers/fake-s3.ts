/**
 * In-process S3 (R2) stand-in for tests: path-style PUT / GET (with Range) /
 * HEAD / DELETE / ListObjectsV2. Every request must carry a valid SigV4
 * Authorization header or presigned query, checked with the app's signer.
 */
import { createServer, type Server } from "node:http";
import { signRequest, verifyPresignedUrl, type S3Credentials } from "@/lib/storage/sigv4";

export interface FakeS3 {
  endpoint: string;
  bucket: string;
  creds: S3Credentials;
  objects: Map<string, { body: Buffer; type: string }>;
  requests: { method: string; key: string; auth: "header" | "presigned" }[];
  close(): Promise<void>;
}

export async function startFakeS3(bucket = "auxdrop-test"): Promise<FakeS3> {
  const creds: S3Credentials = { accessKeyId: "AKIDTEST", secretAccessKey: "secret/test+key", region: "auto" };
  const objects = new Map<string, { body: Buffer; type: string }>();
  const requests: FakeS3["requests"] = [];
  let origin = "";

  const server: Server = createServer((req, res) => {
    const chunks: Buffer[] = [];
    req.on("data", (c: Buffer) => chunks.push(c));
    req.on("end", () => {
      const body = Buffer.concat(chunks);
      const url = new URL(req.url ?? "/", origin);
      const fail = (status: number, code: string) => {
        res.writeHead(status, { "content-type": "application/xml" });
        res.end(`<Error><Code>${code}</Code></Error>`);
      };
      const [, b, ...rest] = url.pathname.split("/");
      if (b !== bucket) return fail(404, "NoSuchBucket");
      const key = rest.map(decodeURIComponent).join("/");

      // Auth: presigned query or Authorization header, re-signed with the same inputs.
      let auth: "header" | "presigned";
      if (url.searchParams.has("X-Amz-Signature")) {
        if (!verifyPresignedUrl(req.method ?? "GET", url.toString(), creds)) return fail(403, "SignatureDoesNotMatch");
        auth = "presigned";
      } else {
        const header = String(req.headers.authorization ?? "");
        const signedNames = /SignedHeaders=([^,]+)/.exec(header)?.[1]?.split(";") ?? [];
        const amz = String(req.headers["x-amz-date"] ?? "");
        const when = new Date(Date.UTC(+amz.slice(0, 4), +amz.slice(4, 6) - 1, +amz.slice(6, 8), +amz.slice(9, 11), +amz.slice(11, 13), +amz.slice(13, 15)));
        const headers: Record<string, string> = {};
        for (const n of signedNames) if (!["host", "x-amz-date", "x-amz-content-sha256"].includes(n)) headers[n] = String(req.headers[n] ?? "");
        const expected = signRequest(req.method ?? "GET", url.toString(), creds, { headers, payloadHash: String(req.headers["x-amz-content-sha256"] ?? ""), now: when });
        if (expected.authorization !== header) return fail(403, "SignatureDoesNotMatch");
        auth = "header";
      }
      requests.push({ method: req.method ?? "GET", key, auth });

      if (req.method === "GET" && url.searchParams.get("list-type") === "2") {
        const prefix = url.searchParams.get("prefix") ?? "";
        const keys = [...objects.keys()].filter((k) => k.startsWith(prefix)).sort();
        res.writeHead(200, { "content-type": "application/xml" });
        return res.end(`<ListBucketResult><IsTruncated>false</IsTruncated>${keys.map((k) => `<Contents><Key>${k.replace(/&/g, "&amp;")}</Key></Contents>`).join("")}</ListBucketResult>`);
      }
      if (req.method === "PUT") {
        objects.set(key, { body, type: String(req.headers["content-type"] ?? "application/octet-stream") });
        res.writeHead(200);
        return res.end();
      }
      const obj = objects.get(key);
      if (req.method === "DELETE") {
        objects.delete(key);
        res.writeHead(204);
        return res.end();
      }
      if (!obj) return fail(404, "NoSuchKey");
      if (req.method === "HEAD") {
        res.writeHead(200, { "content-length": obj.body.length, "content-type": obj.type });
        return res.end();
      }
      if (req.method === "GET") {
        const range = /^bytes=(\d+)-(\d+)$/.exec(String(req.headers.range ?? ""));
        if (range) {
          const start = +range[1]!;
          const end = Math.min(+range[2]!, obj.body.length - 1);
          if (start >= obj.body.length) return fail(416, "InvalidRange");
          res.writeHead(206, { "content-length": end - start + 1, "content-type": obj.type });
          return res.end(obj.body.subarray(start, end + 1));
        }
        res.writeHead(200, { "content-length": obj.body.length, "content-type": obj.type });
        return res.end(obj.body);
      }
      fail(405, "MethodNotAllowed");
    });
  });
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", () => r()));
  const addr = server.address();
  origin = `http://127.0.0.1:${typeof addr === "object" && addr ? addr.port : 0}`;
  return {
    endpoint: origin,
    bucket,
    creds,
    objects,
    requests,
    close: () => new Promise((r) => server.close(() => r())),
  };
}
