"use server";

import { revalidatePath } from "next/cache";
import { commissionBackendForCurrentUser } from "@/lib/commerce/context";
import { getSiteUrl } from "@/lib/env";
import { createEmailNotifier } from "@/lib/notify/email";
import { postCommissionMessage, requestCommission, takeCommissionAction } from "@/lib/commissions/service";
import { COMMISSION_ACTIONS, type CommissionAction, type CommissionStatus } from "@/lib/types";
import type { Result } from "@/lib/publish/service";

const isId = (v: unknown): v is string => typeof v === "string" && /^[0-9a-f-]{36}$/i.test(v);

export async function requestCommissionAction(input: unknown): Promise<Result<{ id: string }> & { signedOut?: boolean }> {
  const ctx = await commissionBackendForCurrentUser();
  if (!ctx.ok) return { ok: false, error: ctx.error, signedOut: ctx.signedOut };
  try {
    const res = await requestCommission(ctx.backend, createEmailNotifier(), { username: ctx.user.username, displayName: ctx.user.displayName }, input, getSiteUrl());
    if (res.ok) revalidatePath("/account/commissions");
    return res;
  } catch (e) {
    console.error("[commission] request failed:", (e as Error).message);
    return { ok: false, error: "Couldn't send your request. Please try again." };
  }
}

export async function commissionStepAction(id: unknown, action: unknown, input: unknown): Promise<Result<{ status: CommissionStatus }>> {
  if (!isId(id) || !(COMMISSION_ACTIONS as readonly unknown[]).includes(action)) return { ok: false, error: "Not found." };
  const ctx = await commissionBackendForCurrentUser();
  if (!ctx.ok) return { ok: false, error: ctx.error };
  try {
    const res = await takeCommissionAction(ctx.backend, createEmailNotifier(), id, action as CommissionAction, input, getSiteUrl());
    if (res.ok) {
      revalidatePath("/account/commissions");
      revalidatePath(`/account/commissions/${id}`);
    }
    return res;
  } catch (e) {
    console.error("[commission] step failed:", (e as Error).message);
    return { ok: false, error: "That didn't work. Please try again." };
  }
}

export async function commissionMessageAction(id: unknown, input: unknown): Promise<Result<object>> {
  if (!isId(id)) return { ok: false, error: "Not found." };
  const ctx = await commissionBackendForCurrentUser();
  if (!ctx.ok) return { ok: false, error: ctx.error };
  const res = await postCommissionMessage(ctx.backend, id, input);
  if (res.ok) revalidatePath(`/account/commissions/${id}`);
  return res;
}
