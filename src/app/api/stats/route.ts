import { NextResponse, type NextRequest } from "next/server";
import { statEventSchema } from "@/lib/analytics/metrics";
import { recordStat } from "@/lib/analytics/service";
import { getCurrentUser } from "@/lib/auth/session";
import { limiter } from "@/lib/rate-limit";

export const dynamic = "force-dynamic";

const BOT = /bot|crawl|spider|slurp|preview|facebookexternalhit|headless|lighthouse/i;

/**
 * Analytics beacon for Creator Pro stats: { metric, id }. Counts are anonymous
 * daily totals; the visitor's IP is only used in memory to limit and de-duplicate
 * (one count per visitor + metric + subject per 30 minutes; per account when
 * signed in) and is never stored.
 * Always answers 204 so the beacon reveals nothing.
 */
export async function POST(req: NextRequest) {
  const done = new NextResponse(null, { status: 204 });
  if (BOT.test(req.headers.get("user-agent") ?? "")) return done;
  let body: unknown;
  try {
    body = JSON.parse((await req.text()).slice(0, 512));
  } catch {
    return done;
  }
  const parsed = statEventSchema.safeParse(body);
  if (!parsed.success) return done;
  const ip = req.headers.get("x-forwarded-for")?.split(",")[0]?.trim() || req.headers.get("x-real-ip") || "local";
  if (!limiter("stats").check(ip).allowed) return done;
  const user = await getCurrentUser();
  // Signed-in visitors are de-duplicated per account, everyone else per IP (memory only).
  const who = user ? `u:${user.id}` : `ip:${ip}`;
  if (!limiter("statsDedupe").check(`${who}:${parsed.data.metric}:${parsed.data.id}`).allowed) return done;
  await recordStat(parsed.data, user?.id ?? null);
  return done;
}
