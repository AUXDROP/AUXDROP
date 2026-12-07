"use server";

import { revalidatePath } from "next/cache";
import { z } from "zod";
import { publishBackendForCurrentUser } from "@/lib/publish/backend-for-user";
import type { Result, UploadTarget } from "@/lib/publish/service";
import {
  prepareEntryUpload,
  preparePromotionArtwork,
  promoteEntry,
  submitEntry,
  withdrawEntry,
} from "@/lib/challenges/service";

const slugSchema = z.string().regex(/^[a-z0-9]+(-[a-z0-9]+)*$/).max(120);
const idSchema = z.string().uuid();

async function run<T extends object>(label: string, fn: (ctx: Extract<Awaited<ReturnType<typeof publishBackendForCurrentUser>>, { ok: true }>) => Promise<Result<T>>): Promise<Result<T>> {
  const ctx = await publishBackendForCurrentUser();
  if (!ctx.ok) return { ok: false, error: ctx.error === "Sign in to publish." ? "Sign in to enter challenges." : ctx.error };
  try {
    return await fn(ctx);
  } catch (e) {
    console.error(`[challenge] ${label} failed:`, (e as Error).message);
    return { ok: false, error: "Something went wrong. Please try again." };
  }
}

/** Step 1 of entering: validate the file, check the window + one-entry rule, get an upload target. */
export async function prepareEntryAction(input: unknown): Promise<Result<{ target: UploadTarget }>> {
  return run("prepareEntry", ({ backend }) => prepareEntryUpload(backend, input));
}

/** Step 2 (after the browser uploads): verify the stored file and create the entry. */
export async function submitEntryAction(input: unknown, challengeSlug: string): Promise<Result<{ id: string }>> {
  return run("submitEntry", async ({ backend, user }) => {
    const res = await submitEntry(backend, input);
    if (res.ok && slugSchema.safeParse(challengeSlug).success) {
      revalidatePath(`/challenges/${challengeSlug}`);
      revalidatePath("/challenges");
      revalidatePath(`/u/${user.username}`);
    }
    return res;
  });
}

export async function withdrawEntryAction(submissionId: string, challengeSlug: string): Promise<Result<object>> {
  if (!idSchema.safeParse(submissionId).success) return { ok: false, error: "Entry not found." };
  return run("withdrawEntry", async ({ backend, user }) => {
    const res = await withdrawEntry(backend, submissionId);
    if (res.ok && slugSchema.safeParse(challengeSlug).success) {
      revalidatePath(`/challenges/${challengeSlug}`);
      revalidatePath("/challenges");
      revalidatePath(`/u/${user.username}`);
    }
    return res;
  });
}

/** Portfolio promotion step 1: artwork upload target. */
export async function preparePromotionAction(submissionId: string, input: unknown): Promise<Result<{ target: UploadTarget }>> {
  if (!idSchema.safeParse(submissionId).success) return { ok: false, error: "Entry not found." };
  return run("preparePromotion", ({ backend }) => preparePromotionArtwork(backend, submissionId, input));
}

/** Portfolio promotion step 2: verify artwork and create the project (reusing the entry audio). */
export async function promoteEntryAction(input: unknown, challengeSlug: string): Promise<Result<{ slug: string }>> {
  return run("promoteEntry", async ({ backend, user }) => {
    const res = await promoteEntry(backend, input);
    if (res.ok) {
      revalidatePath("/");
      revalidatePath(`/u/${user.username}`);
      if (slugSchema.safeParse(challengeSlug).success) revalidatePath(`/challenges/${challengeSlug}`);
    }
    return res;
  });
}
