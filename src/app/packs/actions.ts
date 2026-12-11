"use server";

import { revalidatePath } from "next/cache";
import { packBackendForCurrentUser } from "@/lib/packs/backend-for-user";
import { deletePack, savePack } from "@/lib/packs/service";
import type { Result } from "@/lib/publish/service";

export async function savePackAction(input: unknown): Promise<Result<{ slug: string }>> {
  const ctx = await packBackendForCurrentUser();
  if (!ctx.ok) return { ok: false, error: ctx.error };
  try {
    const res = await savePack(ctx.backend, input);
    if (res.ok) {
      revalidatePath("/packs");
      revalidatePath(`/packs/${res.slug}`);
      revalidatePath(`/u/${ctx.user.username}`);
    }
    return res;
  } catch (e) {
    console.error("[pack] save failed:", (e as Error).message);
    return { ok: false, error: "Saving the pack failed. Please try again." };
  }
}

export async function deletePackAction(packId: unknown): Promise<Result<object>> {
  const ctx = await packBackendForCurrentUser();
  if (!ctx.ok) return { ok: false, error: ctx.error };
  try {
    const res = await deletePack(ctx.backend, packId);
    if (res.ok) {
      revalidatePath("/packs");
      revalidatePath(`/u/${ctx.user.username}`);
    }
    return res;
  } catch (e) {
    console.error("[pack] delete failed:", (e as Error).message);
    return { ok: false, error: "Deleting the pack failed. Please try again." };
  }
}
