#!/usr/bin/env node
// AUXDROP FFmpeg worker. Env: WORKER_SECRET (required, = the app's PROCESSING_SECRET),
// PORT (8080), CONCURRENCY (1), MAX_QUEUE (50), MAX_INPUT_MB (120), MAX_DURATION_SECONDS (900).
import { createWorker } from "./lib/server.mjs";
import { processJob } from "./lib/process.mjs";

const port = Number(process.env.PORT || 8080);
const maxInputBytes = Number(process.env.MAX_INPUT_MB || 120) * 1024 * 1024;
const { server } = createWorker({
  secret: process.env.WORKER_SECRET,
  concurrency: Math.max(1, Number(process.env.CONCURRENCY || 1)),
  maxQueue: Math.max(1, Number(process.env.MAX_QUEUE || 50)),
  process: (job, opts) => processJob(job, { ...opts, maxInputBytes }),
});
server.listen(port, () => console.log(`[worker] listening on :${port}`));
const stop = () => server.close(() => process.exit(0));
process.on("SIGTERM", stop);
process.on("SIGINT", stop);
