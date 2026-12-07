"use server";

import { moderationBackendForCurrentUser } from "@/lib/moderation/backend-for-user";
import { fileReport } from "@/lib/moderation/service";
import type { Result } from "@/lib/publish/service";

export type ReportActionResult = Result<{ id: string }> & { signedOut?: boolean };

/** Report a project, profile, or challenge entry. Signed-in users only; 20 per hour. */
export async function fileReportAction(input: unknown): Promise<ReportActionResult> {
  const ctx = await moderationBackendForCurrentUser();
  if (!ctx.ok) return { ok: false, error: ctx.error, signedOut: ctx.signedOut };
  try {
    return await fileReport(ctx.backend, input);
  } catch (e) {
    console.error("[report] failed:", (e as Error).message);
    return { ok: false, error: "Couldn't send the report. Please try again." };
  }
}
