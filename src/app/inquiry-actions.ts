"use server";

import { revalidatePath } from "next/cache";
import { inquiryBackendForCurrentUser } from "@/lib/inquiries/backend-for-user";
import { createInquiryMailer } from "@/lib/inquiries/mailer";
import { sendInquiry } from "@/lib/inquiries/service";
import type { Result } from "@/lib/publish/service";
import type { InquiryEmailStatus } from "@/lib/types";

export type InquiryActionResult = Result<{ emailStatus: InquiryEmailStatus }> & { signedOut?: boolean };

/** Send an inquiry to a creator who is open to work (or about their pack). Signed-in users only. */
export async function sendInquiryAction(input: unknown): Promise<InquiryActionResult> {
  const ctx = await inquiryBackendForCurrentUser();
  if (!ctx.ok) return { ok: false, error: ctx.error, signedOut: ctx.signedOut };
  try {
    const res = await sendInquiry(ctx.backend, createInquiryMailer(), { username: ctx.user.username, displayName: ctx.user.displayName }, input);
    if (res.ok) revalidatePath("/account/inquiries");
    return res;
  } catch (e) {
    console.error("[inquiry] failed:", (e as Error).message);
    return { ok: false, error: "Couldn't send your message. Please try again." };
  }
}

async function inbox<T extends object>(fn: (b: Awaited<ReturnType<typeof inquiryBackendForCurrentUser>> & { ok: true }) => Promise<Result<T>>): Promise<Result<T>> {
  const ctx = await inquiryBackendForCurrentUser();
  if (!ctx.ok) return { ok: false, error: ctx.error };
  const res = await fn(ctx);
  if (res.ok) revalidatePath("/account/inquiries");
  return res;
}

const id = (v: unknown) => (typeof v === "string" && /^[0-9a-f-]{36}$/i.test(v) ? v : null);

export async function markInquiryReadAction(inquiryId: unknown): Promise<Result<object>> {
  const i = id(inquiryId);
  if (!i) return { ok: false, error: "Not found." };
  return inbox((ctx) => ctx.backend.markRead(i));
}

export async function deleteInquiryAction(inquiryId: unknown): Promise<Result<object>> {
  const i = id(inquiryId);
  if (!i) return { ok: false, error: "Not found." };
  return inbox((ctx) => ctx.backend.deleteReceived(i));
}

export async function blockSenderAction(senderId: unknown): Promise<Result<object>> {
  const i = id(senderId);
  if (!i) return { ok: false, error: "Not found." };
  return inbox((ctx) => ctx.backend.block(i));
}

export async function unblockSenderAction(senderId: unknown): Promise<Result<object>> {
  const i = id(senderId);
  if (!i) return { ok: false, error: "Not found." };
  return inbox((ctx) => ctx.backend.unblock(i));
}
