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
