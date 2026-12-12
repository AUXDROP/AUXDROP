import "server-only";
import { NextResponse, type NextRequest } from "next/server";
import { limiter } from "../rate-limit";
import { checkAutomationToken, serverMarketingBackend } from "./backend";
import type { MarketingBackend } from "./service";

/**
 * Shared guard for /api/automation/*: bearer token (AUTOMATION_API_TOKEN),
 * a per-instance rate limit, and a backend. Returns a response to send on failure.
 */
export function automationGuard(req: NextRequest): { backend: MarketingBackend } | NextResponse {
  const check = checkAutomationToken(req.headers.get("authorization"));
  if (check === "not_configured") return json({ error: "Automation is not configured (set AUTOMATION_API_TOKEN, 32+ characters)." }, 503);
  if (check === "unauthorized") return json({ error: "Unauthorized." }, 401);
  if (!limiter("automation").check("n8n").allowed) return json({ error: "Too many requests." }, 429);
  const backend = serverMarketingBackend();
  if (!backend) return json({ error: "The database isn't connected (needs the Supabase secret key)." }, 503);
  return { backend };
}

export function json(body: unknown, status = 200) {
  return NextResponse.json(body, { status, headers: { "cache-control": "no-store" } });
}

export async function readJson(req: NextRequest, maxBytes = 512 * 1024): Promise<unknown> {
  const text = await req.text();
  if (text.length > maxBytes) throw new Error("too large");
  return text ? JSON.parse(text) : {};
}
