/**
 * FFmpeg processing worker (env-gated, off by default).
 *   PROCESSING_WORKER_URL  base URL of the worker container (it exposes POST /jobs)
 *   PROCESSING_SECRET      shared HMAC secret (also set as WORKER_SECRET on the worker)
 * Without both, nothing is queued and publishing works exactly as before.
 */
export interface ProcessingEnv {
  workerUrl: string;
  secret: string;
}

export function processingEnv(env: NodeJS.ProcessEnv = process.env): ProcessingEnv | null {
  const url = env.PROCESSING_WORKER_URL?.trim();
  const secret = env.PROCESSING_SECRET?.trim();
  if (!url || !secret) return null;
  try {
    const u = new URL(url);
    if (u.protocol !== "https:" && u.protocol !== "http:") return null;
    return { workerUrl: `${u.origin}${u.pathname.replace(/\/+$/, "")}`, secret };
  } catch {
    console.warn("[processing] Ignoring invalid PROCESSING_WORKER_URL");
    return null;
  }
}
