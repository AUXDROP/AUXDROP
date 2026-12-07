"use server";

import { revalidatePath } from "next/cache";
import { publishBackendForCurrentUser } from "@/lib/publish/backend-for-user";
import type { Result, UploadTarget } from "@/lib/publish/service";
import { prepareProfileImages, saveProfile } from "@/lib/profile/service";

export async function prepareProfileImagesAction(input: unknown): Promise<Result<{ targets: UploadTarget[] }>> {
  const ctx = await publishBackendForCurrentUser();
  if (!ctx.ok) return { ok: false, error: ctx.error === "Sign in to publish." ? "Sign in to edit your profile." : ctx.error };
  try {
    return await prepareProfileImages(ctx.backend, input);
  } catch (e) {
    console.error("[profile] prepare failed:", (e as Error).message);
    return { ok: false, error: "Couldn't start the upload. Please try again." };
  }
}

export async function saveProfileAction(input: unknown): Promise<Result<{ username: string }>> {
  const ctx = await publishBackendForCurrentUser();
  if (!ctx.ok) return { ok: false, error: ctx.error === "Sign in to publish." ? "Sign in to edit your profile." : ctx.error };
  try {
    const res = await saveProfile(ctx.backend, input);
    if (!res.ok) return res;
    revalidatePath(`/u/${ctx.user.username}`);
    revalidatePath("/creators");
    return { ok: true, username: ctx.user.username };
  } catch (e) {
    console.error("[profile] save failed:", (e as Error).message);
    return { ok: false, error: "Couldn't save your profile. Please try again." };
  }
}
