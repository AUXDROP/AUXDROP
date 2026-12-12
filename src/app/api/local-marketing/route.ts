import { NextResponse, type NextRequest } from "next/server";
import { getBackendMode } from "@/lib/backend";
import { createLocalMarketingBackend } from "@/lib/marketing/local-backend";
import { ingestLeads } from "@/lib/marketing/service";

export const dynamic = "force-dynamic";

/**
 * Local demo backend only (404 everywhere else): feeds raw leads through the
 * same ingest the cron jobs use, so the Playwright suite can test the admin
 * review flow without calling Reddit or itch.io.
 */
export async function POST(req: NextRequest) {
  if (getBackendMode() !== "local") return NextResponse.json({ error: "Not found" }, { status: 404 });
  let body: unknown;
  try {
    body = await req.json();
  } catch {
    return NextResponse.json({ error: "Send JSON." }, { status: 400 });
  }
  const res = await ingestLeads(createLocalMarketingBackend(), body);
  if (!res.ok) return NextResponse.json({ error: res.error }, { status: 400 });
  return NextResponse.json({ results: res.results, created: res.created, alert: res.alert });
}
