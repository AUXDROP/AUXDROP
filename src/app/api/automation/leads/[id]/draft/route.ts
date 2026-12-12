import type { NextRequest } from "next/server";
import { z } from "zod";
import { automationGuard, json, readJson } from "@/lib/marketing/route-helpers";
import { saveAutomationDraft } from "@/lib/marketing/service";

export const dynamic = "force-dynamic";

/**
 * n8n → app. POST { draft?, source: "claude" | "template" }: stores the draft
 * for a human to review (never sends anything). A Claude draft that fails the
 * checks (engine claims, links, length) is replaced by the template.
 */
export async function POST(req: NextRequest, { params }: { params: Promise<{ id: string }> }) {
  const g = automationGuard(req);
  if (!("backend" in g)) return g;
  const { id } = await params;
  if (!z.uuid().safeParse(id).success) return json({ error: "Unknown lead." }, 404);
  let body: unknown;
  try {
    body = await readJson(req, 32 * 1024);
  } catch {
    return json({ error: "Send JSON." }, 400);
  }
  try {
    const res = await saveAutomationDraft(g.backend, id, body);
    if (!res.ok) return json({ error: res.error }, res.error === "Lead not found." ? 404 : 409);
    return json({ ok: true, usedTemplate: res.usedTemplate, problems: res.problems });
  } catch (e) {
    console.error("[automation] draft failed:", (e as Error).message);
    return json({ error: "Could not save the draft." }, 500);
  }
}
