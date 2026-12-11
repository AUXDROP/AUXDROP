"use server";

import { revalidatePath } from "next/cache";
import { packFileBackendForCurrentUser } from "@/lib/commerce/context";
import { confirmPackFiles, editPackFile, preparePackFileUploads, removePackFile, setPackPrice } from "@/lib/pack-files/service";
import type { Result, UploadTarget } from "@/lib/publish/service";

async function run<T extends object>(fn: (b: Extract<Awaited<ReturnType<typeof packFileBackendForCurrentUser>>, { ok: true }>["backend"]) => Promise<Result<T>>): Promise<Result<T>> {
  const ctx = await packFileBackendForCurrentUser();
  if (!ctx.ok) return { ok: false, error: ctx.error };
  try {
    const res = await fn(ctx.backend);
    if (res.ok) revalidatePath("/packs", "layout");
    return res;
  } catch (e) {
    console.error("[pack-files] failed:", (e as Error).message);
    return { ok: false, error: "That didn't work. Please try again." };
  }
}

export async function preparePackFilesAction(input: unknown): Promise<Result<{ targets: UploadTarget[] }>> {
  return run((b) => preparePackFileUploads(b, input));
}

export async function confirmPackFilesAction(input: unknown): Promise<Result<{ added: number; rejected: string[] }>> {
  return run((b) => confirmPackFiles(b, input));
}

export async function editPackFileAction(input: unknown): Promise<Result<object>> {
  return run((b) => editPackFile(b, input));
}

export async function removePackFileAction(fileId: unknown): Promise<Result<object>> {
  return run((b) => removePackFile(b, fileId));
}

export async function setPackPriceAction(input: unknown): Promise<Result<object>> {
  return run((b) => setPackPrice(b, input));
}
