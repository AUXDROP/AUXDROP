import { NextResponse, type NextRequest } from "next/server";
import { processingEnv } from "@/lib/processing/config";
import { processingDeps } from "@/lib/processing/runtime";
import { handleCallback } from "@/lib/processing/service";
import { SIGNATURE_HEADER, verifyBody } from "@/lib/processing/signature";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * FFmpeg worker results. HMAC-verified (PROCESSING_SECRET, 300 s tolerance).
 * 4xx tells the worker to stop retrying; 500 makes it retry.
 */
export async function POST(request: NextRequest) {
  const cfg = processingEnv();
  const deps = processingDeps();
  if (!cfg || !deps) return NextResponse.json({ error: "Processing not configured" }, { status: 503 });
  const raw = await request.text();
  if (raw.length > 200_000) return NextResponse.json({ error: "Too large" }, { status: 413 });
  if (!verifyBody(raw, request.headers.get(SIGNATURE_HEADER), cfg.secret)) {
    return NextResponse.json({ error: "Bad signature" }, { status: 401 });
  }
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return NextResponse.json({ error: "Bad JSON" }, { status: 400 });
  }
  try {
    const res = await handleCallback(deps, body);
    if (!res.ok) return NextResponse.json({ error: res.error }, { status: res.status });
    return NextResponse.json({ received: true, applied: res.applied });
  } catch (e) {
    console.error("[processing] callback failed:", (e as Error).message);
    return NextResponse.json({ error: "Processing failed" }, { status: 500 });
  }
}
