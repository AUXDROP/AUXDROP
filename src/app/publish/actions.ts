"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { queueProjectProcessing } from "@/lib/processing/runtime";
import { publishBackendForCurrentUser } from "@/lib/publish/backend-for-user";
import { prepareUploads, publishProject, type Result, type UploadTarget } from "@/lib/publish/service";

/** Step 1: validate the chosen files and get upload targets (rate-limited). */
export async function prepareUploadsAction(input: unknown): Promise<Result<{ targets: UploadTarget[] }>> {
  const ctx = await publishBackendForCurrentUser();
  if (!ctx.ok) return { ok: false, error: ctx.error };
  try {
    return await prepareUploads(ctx.backend, input);
  } catch (e) {
    console.error("[publish] prepareUploads failed:", (e as Error).message);
    return { ok: false, error: "Couldn't start the upload. Please try again." };
  }
}

/** Step 2 (after the browser uploads): verify the stored files and create the project. */
export async function publishProjectAction(payload: unknown): Promise<Result<{ slug: string; username: string }>> {
  const ctx = await publishBackendForCurrentUser();
  if (!ctx.ok) return { ok: false, error: ctx.error };
  try {
    const result = await publishProject(ctx.backend, payload);
    if (!result.ok) return result;
    revalidatePath("/");
    revalidatePath(`/u/${ctx.user.username}`);
    // FFmpeg previews (no-op unless PROCESSING_WORKER_URL is set); runs after the response.
    after(() => queueProjectProcessing(result.slug));
    return { ok: true, slug: result.slug, username: ctx.user.username };
  } catch (e) {
    console.error("[publish] publishProject failed:", (e as Error).message);
    return { ok: false, error: "Publishing failed. Please try again." };
  }
}
