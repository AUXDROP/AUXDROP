"use client";

import type { UploadTarget } from "./publish/service";
import { createSupabaseBrowserClient } from "./supabase/client";
import { computePeaks, isValidPeaks } from "./audio/peaks";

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

/**
 * Waveform peaks for a file the creator is publishing, so viewers never have
 * to decode audio just to see its shape. Decodes into an OfflineAudioContext
 * at a low sample rate (no audio device, and about 40 MB for a 10-minute
 * stereo file); returns null when the browser can't decode it in time.
 */
export async function measurePeaks(file: File, timeoutMs = 20_000): Promise<number[] | null> {
  const Offline =
    typeof window === "undefined"
      ? undefined
      : (window.OfflineAudioContext ??
        (window as unknown as { webkitOfflineAudioContext?: typeof OfflineAudioContext }).webkitOfflineAudioContext);
  if (!Offline) return null;
  const work = (async () => {
    const bytes = await file.arrayBuffer();
    let ctx: OfflineAudioContext;
    try {
      ctx = new Offline(1, 1, 8000);
    } catch {
      if (file.size > 8 * 1024 * 1024) return null; // Safari without low rates: skip big files
      ctx = new Offline(1, 1, 44100);
    }
    const buf = await ctx.decodeAudioData(bytes);
    const channels = Array.from({ length: buf.numberOfChannels }, (_, i) => buf.getChannelData(i));
    const peaks = computePeaks(channels);
    return isValidPeaks(peaks) ? peaks : null;
  })();
  const timeout = new Promise<null>((resolve) => setTimeout(() => resolve(null), timeoutMs));
  return Promise.race([work.catch(() => null), timeout]);
}
