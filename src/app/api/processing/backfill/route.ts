import { NextResponse, type NextRequest } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { processingEnv } from "@/lib/processing/config";
import { runBackfill } from "@/lib/processing/runtime";

export const dynamic = "force-dynamic";
export const runtime = "nodejs";

/**
 * Times out stuck jobs and queues unprocessed audio (for a cron or a one-off
 * curl): `Authorization: Bearer <PROCESSING_SECRET>`, optional `?limit=1..100`.
 * Admins can do the same from /admin/storage.
 */
export async function POST(request: NextRequest) {
  const cfg = processingEnv();
  if (!cfg) return NextResponse.json({ error: "Processing not configured" }, { status: 503 });
  const given = Buffer.from((request.headers.get("authorization") ?? "").replace(/^Bearer\s+/i, ""));
  const want = Buffer.from(cfg.secret);
  if (given.length !== want.length || !timingSafeEqual(given, want)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const limit = Number(request.nextUrl.searchParams.get("limit") ?? 25);
  const report = await runBackfill(Number.isFinite(limit) ? limit : 25);
  if (!report) return NextResponse.json({ error: "Processing not configured" }, { status: 503 });
  return NextResponse.json(report);
}
