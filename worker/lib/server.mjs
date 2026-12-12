// HTTP front: POST /jobs (signed) → in-memory queue → processJob → signed callback.
import { createServer } from "node:http";
import { processJob } from "./process.mjs";
import { SIGNATURE_HEADER, signBody, verifyBody } from "./signature.mjs";
import { validateJob } from "./validate.mjs";

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

/** POSTs the result back to the app; retries 5xx/network errors with backoff, gives up on 4xx. */
export async function deliverCallback(url, payload, secret, { fetchImpl = fetch, retries = 5, baseDelayMs = 1000 } = {}) {
  const body = JSON.stringify(payload);
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetchImpl(url, {
        method: "POST",
        headers: { "content-type": "application/json", [SIGNATURE_HEADER]: signBody(body, secret) },
        body,
        signal: AbortSignal.timeout(30_000),
      });
      if (res.ok) return true;
      if (res.status >= 400 && res.status < 500) return false;
    } catch {
      // network error: retry
    }
    if (attempt < retries) await sleep(baseDelayMs * 4 ** attempt);
  }
  return false;
}

export function createWorker({
  secret,
  concurrency = 1,
  maxQueue = 50,
  fetchImpl = fetch,
  process: run = processJob,
  callbackOptions = {},
  log = console,
} = {}) {
  if (!secret) throw new Error("WORKER_SECRET is required");
  const queue = [];
  let active = 0;
  let processed = 0;

  const pump = () => {
    while (active < concurrency && queue.length) {
      const job = queue.shift();
      active++;
      (async () => {
        const started = Date.now();
        const result = await run(job, { fetchImpl });
        const ok = await deliverCallback(job.callbackUrl, result, secret, { fetchImpl, ...callbackOptions });
        log.info?.(`[worker] ${job.jobId} ${job.kind} ${result.status} in ${Date.now() - started} ms${ok ? "" : " (callback not delivered)"}`);
      })()
        .catch((e) => log.error?.(`[worker] ${job.jobId} crashed: ${e?.message || e}`))
        .finally(() => {
          active--;
          processed++;
          pump();
        });
    }
  };

  const server = createServer((req, res) => {
    const send = (status, obj) => {
      res.writeHead(status, { "content-type": "application/json" });
      res.end(JSON.stringify(obj));
    };
    if (req.method === "GET" && (req.url === "/health" || req.url === "/")) {
      return send(200, { status: "ok", active, queued: queue.length, processed });
    }
    if (req.method !== "POST" || req.url !== "/jobs") return send(404, { error: "Not found" });
    const chunks = [];
    let size = 0;
    req.on("data", (c) => {
      size += c.length;
      if (size > 64 * 1024) req.destroy();
      else chunks.push(c);
    });
    req.on("end", () => {
      const raw = Buffer.concat(chunks).toString("utf8");
      if (!verifyBody(raw, req.headers[SIGNATURE_HEADER], secret)) return send(401, { error: "Bad signature" });
      let job;
      try {
        job = JSON.parse(raw);
      } catch {
        return send(400, { error: "Bad JSON" });
      }
      const problem = validateJob(job);
      if (problem) return send(400, { error: problem });
      if (queue.some((q) => q.jobId === job.jobId)) return send(202, { accepted: true, duplicate: true });
      if (queue.length >= maxQueue) return send(429, { error: "Queue full" });
      queue.push(job);
      pump();
      send(202, { accepted: true, position: queue.length });
    });
  });

  return { server, stats: () => ({ active, queued: queue.length, processed }) };
}
