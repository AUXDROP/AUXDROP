import type { NextRequest } from "next/server";
import { automationGuard, json, readJson } from "@/lib/marketing/route-helpers";
import { draftQueue, ingestLeads } from "@/lib/marketing/service";

export const dynamic = "force-dynamic";

/**
 * n8n → app. POST { leads: [...] } (1 to 50 raw posts / listings): the app
 * classifies, drops irrelevant ones, dedupes, skips opted-out people, and
 * returns per-item results plus a Discord alert text for the new leads.
 */
export async function POST(req: NextRequest) {
  const g = automationGuard(req);
  if (!("backend" in g)) return g;
  let body: unknown;
  try {
    body = await readJson(req);
  } catch {
    return json({ error: "Send JSON (512 KB max)." }, 400);
  }
  try {
    const res = await ingestLeads(g.backend, body);
    if (!res.ok) return json({ error: res.error }, 400);
    return json({ results: res.results, created: res.created, alert: res.alert });
  } catch (e) {
    console.error("[automation] ingest failed:", (e as Error).message);
    return json({ error: "Ingest failed." }, 500);
  }
}

/** GET ?queue=drafts&limit=10: new leads that need a draft, with a template draft and a Claude prompt for each. */
export async function GET(req: NextRequest) {
  const g = automationGuard(req);
  if (!("backend" in g)) return g;
  const limit = Number(req.nextUrl.searchParams.get("limit") ?? 10);
  try {
    return json({ leads: await draftQueue(g.backend, limit) });
  } catch (e) {
    console.error("[automation] queue failed:", (e as Error).message);
    return json({ error: "Could not read leads." }, 500);
  }
}
