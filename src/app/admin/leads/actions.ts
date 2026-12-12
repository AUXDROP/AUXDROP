"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { adminMarketingBackend } from "@/lib/marketing/backend";
import {
  generateTemplateDraft,
  optOutLeadAuthor,
  saveLeadDraft,
  setLeadStatus,
  type MarketingBackend,
  type Result,
} from "@/lib/marketing/service";
import type { SessionUser } from "@/lib/types";
import { limiter } from "@/lib/rate-limit";
import { isCronJob } from "@/lib/marketing/cron/config";
import { summarizeStats } from "@/lib/marketing/cron/format";
import { runJobOnServer } from "@/lib/marketing/cron/server";

/** Every action re-checks admin status on the server; RLS (is_admin()) checks again. */
async function asAdmin<T extends object>(label: string, fn: (b: MarketingBackend, user: SessionUser) => Promise<Result<T>>): Promise<Result<T>> {
  const ctx = await adminMarketingBackend();
  if (!ctx) return { ok: false, error: "Admins only." };
  try {
    const res = await fn(ctx.backend, ctx.user);
    if (res.ok) revalidatePath("/admin/leads");
    return res;
  } catch (e) {
    console.error(`[admin/leads] ${label} failed:`, (e as Error).message);
    return { ok: false, error: "Something went wrong. Please try again." };
  }
}

const idSchema = z.uuid();

export async function saveLeadDraftAction(input: unknown) {
  return asAdmin("saveDraft", (b) => saveLeadDraft(b, input));
}

export async function generateLeadDraftAction(id: unknown) {
  return asAdmin("generateDraft", async (b) => {
    const parsed = idSchema.safeParse(id);
    if (!parsed.success) return { ok: false as const, error: "Unknown lead." };
    return generateTemplateDraft(b, parsed.data);
  });
}

export async function setLeadStatusAction(input: unknown) {
  return asAdmin("setStatus", (b, user) => setLeadStatus(b, input, user.id));
}

export async function optOutLeadAction(id: unknown) {
  return asAdmin("optOut", async (b) => {
    const parsed = idSchema.safeParse(id);
    if (!parsed.success) return { ok: false as const, error: "Unknown lead." };
    return optOutLeadAuthor(b, parsed.data);
  });
}

/** "Run now" on the Leads page: the same job Vercel Cron runs, triggered by an admin (logged as trigger "admin"). */
export async function runLeadJobAction(job: unknown): Promise<Result<{ status: string; message: string }>> {
  const ctx = await adminMarketingBackend();
  if (!ctx) return { ok: false, error: "Admins only." };
  if (!isCronJob(job)) return { ok: false, error: "Unknown job." };
  if (!limiter("cron").check(`admin:${job}`).allowed) return { ok: false, error: "Too many runs. Try again later." };
  const res = await runJobOnServer(job, "admin");
  if (!res) return { ok: false, error: "The database isn't connected (needs the Supabase secret key)." };
  revalidatePath("/admin/leads");
  if (res.status === "error") return { ok: false, error: res.error ?? "The job failed." };
  const message = res.status === "skipped" ? `Skipped: ${res.reason}` : `Done: ${summarizeStats(res.stats)}`;
  return { ok: true, status: res.status, message };
}
