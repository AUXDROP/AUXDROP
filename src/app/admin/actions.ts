"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { getAdminContext } from "@/lib/moderation/backend-for-user";
import {
  deleteChallenge,
  prepareChallengeCover,
  removePackLabel,
  reviewReport,
  saveChallenge,
  setContentHidden,
  type ModerationBackend,
} from "@/lib/moderation/service";
import { publishBackendForCurrentUser } from "@/lib/publish/backend-for-user";
import type { Result, UploadTarget } from "@/lib/publish/service";

/** Every admin action re-checks admin status on the server (the database checks again). */
async function asAdmin<T extends object>(label: string, fn: (backend: ModerationBackend) => Promise<Result<T>>): Promise<Result<T>> {
  const ctx = await getAdminContext();
  if (!ctx) return { ok: false, error: "Admins only." };
  try {
    return await fn(ctx.backend);
  } catch (e) {
    console.error(`[admin] ${label} failed:`, (e as Error).message);
    return { ok: false, error: "Something went wrong. Please try again." };
  }
}

function revalidatePublic() {
  // Hiding or editing can change any public listing.
  revalidatePath("/", "layout");
}

export async function reviewReportAction(input: unknown): Promise<Result<object>> {
  return asAdmin("reviewReport", async (b) => {
    const res = await reviewReport(b, input);
    if (res.ok) revalidatePath("/admin");
    return res;
  });
}

export async function setHiddenAction(input: unknown): Promise<Result<object>> {
  return asAdmin("setHidden", async (b) => {
    const res = await setContentHidden(b, input);
    if (res.ok) revalidatePublic();
    return res;
  });
}

export async function prepareChallengeCoverAction(input: unknown): Promise<Result<{ target: UploadTarget }>> {
  return asAdmin("prepareCover", async (b) => {
    const files = await publishBackendForCurrentUser();
    if (!files.ok) return { ok: false, error: files.error };
    return prepareChallengeCover(b, files.backend, input);
  });
}

export async function saveChallengeAction(input: unknown): Promise<Result<{ id: string; slug: string }>> {
  return asAdmin("saveChallenge", async (b) => {
    const files = await publishBackendForCurrentUser();
    const res = await saveChallenge(b, files.ok ? files.backend : null, input);
    if (res.ok) revalidatePublic();
    return res;
  });
}

export async function deleteChallengeAction(id: string): Promise<Result<object>> {
  if (!z.string().uuid().safeParse(id).success) return { ok: false, error: "Challenge not found." };
  return asAdmin("deleteChallenge", async (b) => {
    const res = await deleteChallenge(b, id);
    if (res.ok) revalidatePublic();
    return res;
  });
}

/** Remove a misleading creator-tested label from a pack (logged in moderation_actions). */
export async function removePackLabelAction(input: unknown): Promise<Result<object>> {
  return asAdmin("removePackLabel", async (b) => {
    const res = await removePackLabel(b, input);
    if (res.ok) revalidatePublic();
    return res;
  });
}
