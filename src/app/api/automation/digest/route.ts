import type { NextRequest } from "next/server";
import { automationGuard, json } from "@/lib/marketing/route-helpers";
import { dailyDigest } from "@/lib/marketing/service";

export const dynamic = "force-dynamic";

/** GET: lead counts + a Discord digest text. Also applies the retention purge (90 days idle, 30 days opted out). */
export async function GET(req: NextRequest) {
  const g = automationGuard(req);
  if (!("backend" in g)) return g;
  try {
    return json(await dailyDigest(g.backend));
  } catch (e) {
    console.error("[automation] digest failed:", (e as Error).message);
    return json({ error: "Digest failed." }, 500);
  }
}
