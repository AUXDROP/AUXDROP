# AUXDROP FFmpeg worker

Stateless container that turns uploaded audio into audition previews
(Technical Architecture §3.2). It holds no storage keys: the app sends signed
URLs to read the input and write the outputs, and the worker posts a signed
result back.

| Step | What it does |
|---|---|
| ffprobe | Confirms an audio stream and a duration (max 900 s); for pack files, flags anything that isn't 24-bit linear PCM at 48 or 96 kHz (advisory). |
| EBU R128 | Two-pass `loudnorm`, linear gain. SFX target -15 LUFS (range -16 to -14), beds/music -20 LUFS (range -23 to -18), true peak -1 dBTP. One-shots too short for R128 gating are measured looped and get a plain gain. Pack files are only measured, never changed. |
| Previews | 192 kbps CBR MP3 and ~96 kbps VBR Opus (Ogg), 48 kHz. |
| Peaks | 800 RMS values 0..100 from the normalized audio. |

## API

`POST /jobs` with header `X-Auxdrop-Signature: t=<unix>,v1=<hex HMAC-SHA256 of "<t>.<body>">`
(secret `WORKER_SECRET`, 5-minute tolerance). Answers `202` and queues the job
(`429` when the queue is full, `401` on a bad signature). When it finishes it
POSTs `{ jobId, status: "done" | "failed", result | error }` to the job's
`callbackUrl`, signed the same way, retrying 5xx with backoff.
`GET /health` reports queue depth.

## Env

| Name | Default | |
|---|---|---|
| `WORKER_SECRET` | (required) | Same value as the app's `PROCESSING_SECRET`. |
| `PORT` | 8080 | |
| `CONCURRENCY` | 1 | Jobs at once. ~1 per vCPU. |
| `MAX_QUEUE` | 50 | Waiting jobs before `429`. |
| `MAX_INPUT_MB` | 120 | |
| `MAX_DURATION_SECONDS` | 900 | |

The queue is in memory: a restart drops waiting jobs, and the app's backfill
(`/admin/storage` → **Queue unprocessed audio**, or `POST /api/processing/backfill`)
re-queues anything that never called back after 30 minutes.

## Run

```bash
docker build -t auxdrop-worker worker
docker run -p 8080:8080 -e WORKER_SECRET=$(openssl rand -hex 32) auxdrop-worker
```

Fly.io: `cd worker && fly launch --no-deploy` (internal port 8080), `fly secrets set WORKER_SECRET=...`, `fly deploy`.
Railway / Render / Cloud Run: deploy the `worker/` folder as a Dockerfile service and set `WORKER_SECRET`.

## Test

`cd worker && npm test` (Node 22 + ffmpeg on PATH; the FFmpeg tests skip without it).
