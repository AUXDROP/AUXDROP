import { NextResponse, type NextRequest } from "next/server";
import { limiter } from "@/lib/rate-limit";
import { checkCronSecret, isCronJob } from "@/lib/marketing/cron/config";
import { runJobOnServer } from "@/lib/marketing/cron/server";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: { "cache-control": "no-store" } });
}

/**
 * Vercel Cron → /api/cron/reddit | itch | drafts | digest (schedules in vercel.json).
 * Vercel sends "Authorization: Bearer $CRON_SECRET"; anything else gets 401,
 * and without CRON_SECRET every job stays off (503). Jobs only read public
 * data, store leads and drafts, and alert the owner's Discord webhook.
 */
export async function GET(req: NextRequest, { params }: { params: Promise<{ job: string }> }) {
  const check = checkCronSecret(req.headers.get("authorization"));
  if (check === "not_configured") return json({ error: "Cron jobs are off (set CRON_SECRET, 16+ characters)." }, 503);
  if (check === "unauthorized") return json({ error: "Unauthorized." }, 401);
  const { job } = await params;
  if (!isCronJob(job)) return json({ error: "Unknown job." }, 404);
  if (!limiter("cron").check(job).allowed) return json({ error: "Too many requests." }, 429);
  const res = await runJobOnServer(job, "cron");
  if (!res) return json({ error: "The database isn't connected (needs the Supabase secret key)." }, 503);
  return json(res, res.status === "error" ? 500 : 200);
}
