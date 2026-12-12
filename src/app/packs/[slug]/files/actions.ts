"use server";

import { revalidatePath } from "next/cache";
import { after } from "next/server";
import { queuePackProcessing } from "@/lib/processing/runtime";
import { packFileBackendForCurrentUser } from "@/lib/commerce/context";
import { confirmPackFiles, editPackFile, importPackMetadata, preparePackFileUploads, removePackFile, setPackPrice } from "@/lib/pack-files/service";
import type { ImportError } from "@/lib/pack-files/metadata-import";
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
  const res = await run((b) => confirmPackFiles(b, input));
  const packId = (input as { packId?: unknown } | null)?.packId;
  // Loudness analysis (no-op unless PROCESSING_WORKER_URL is set); runs after the response.
  if (res.ok && typeof packId === "string") after(() => queuePackProcessing(packId));
  return res;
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

export async function importPackMetadataAction(
  input: unknown,
): Promise<Result<{ updated: number }> | { ok: false; error: string; importErrors: ImportError[] }> {
  const ctx = await packFileBackendForCurrentUser();
  if (!ctx.ok) return { ok: false, error: ctx.error };
  try {
    const res = await importPackMetadata(ctx.backend, input);
    if (res.ok) revalidatePath("/packs", "layout");
    return res;
  } catch (e) {
    console.error("[pack-files] metadata import failed:", (e as Error).message);
    return { ok: false, error: "That didn't work. Please try again." };
  }
}
