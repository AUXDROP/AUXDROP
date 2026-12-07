"use client";

import type { UploadTarget } from "./publish/service";
import { createSupabaseBrowserClient } from "./supabase/client";

/** Reads duration from file metadata without playing it (a detached element, so the app still renders one <audio>). */
export function measureDuration(file: File): Promise<number> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const probe = document.createElement("audio");
    const done = (fn: () => void) => {
      clearTimeout(timer);
      URL.revokeObjectURL(url);
      probe.removeAttribute("src");
      fn();
    };
    const timer = setTimeout(() => done(() => reject(new Error("timeout"))), 15_000);
    probe.preload = "metadata";
    probe.onloadedmetadata = () => done(() => resolve(probe.duration));
    probe.onerror = () => done(() => reject(new Error("unreadable")));
    probe.src = url;
  });
}

/** Uploads one file to a server-issued target (Supabase signed URL or the local demo route). */
export async function uploadToTarget(target: UploadTarget, file: File, contentType: string): Promise<void> {
  if (target.uploadUrl) {
    const res = await fetch(target.uploadUrl, { method: "PUT", body: file, headers: { "Content-Type": contentType } });
    if (!res.ok) throw new Error(`Upload failed (${res.status})`);
    return;
  }
  if (target.token) {
    const supabase = createSupabaseBrowserClient();
    if (!supabase) throw new Error("Supabase is not configured");
    const { error } = await supabase.storage.from(target.bucket).uploadToSignedUrl(target.path, target.token, file, { contentType, upsert: true });
    if (error) throw new Error(error.message);
    return;
  }
  throw new Error("No upload target");
}
