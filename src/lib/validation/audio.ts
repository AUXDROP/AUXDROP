/**
 * Audio upload guardrails. Shared by the client (reject before upload) and the
 * server (re-check before writing rows). Mirrors the CHECK constraints in the
 * migration and the Storage bucket limits.
 */

export const AUDIO_MIME_TYPES = ["audio/mpeg", "audio/wav", "audio/x-wav", "audio/flac"] as const;
export type AudioMimeType = (typeof AUDIO_MIME_TYPES)[number];

export const AUDIO_EXTENSIONS: Record<string, AudioMimeType[]> = {
  mp3: ["audio/mpeg"],
  wav: ["audio/wav", "audio/x-wav"],
  flac: ["audio/flac"],
};

export const MAX_AUDIO_BYTES = 25 * 1024 * 1024; // 25 MB
export const MAX_AUDIO_SECONDS = 600; // 10 minutes

export const IMAGE_MIME_TYPES = ["image/jpeg", "image/png", "image/webp"] as const;
export const MAX_IMAGE_BYTES = 5 * 1024 * 1024; // 5 MB

export type ValidationResult = { ok: true } | { ok: false; error: string };

export interface AudioFileInfo {
  name: string;
  type: string;
  size: number;
  /** Measured duration in seconds (client: from <audio> metadata; server: from file metadata). */
  durationSeconds?: number;
}

function extensionOf(name: string): string {
  const dot = name.lastIndexOf(".");
  return dot === -1 ? "" : name.slice(dot + 1).toLowerCase();
}

export function validateAudioFile(file: AudioFileInfo): ValidationResult {
  const ext = extensionOf(file.name);
  const allowedForExt = AUDIO_EXTENSIONS[ext];
  if (!allowedForExt) {
    return { ok: false, error: "Upload an MP3, WAV, or FLAC file." };
  }
  if (!(AUDIO_MIME_TYPES as readonly string[]).includes(file.type)) {
    return { ok: false, error: `File type ${file.type || "unknown"} is not supported. Use MP3, WAV, or FLAC.` };
  }
  if (!(allowedForExt as string[]).includes(file.type)) {
    return { ok: false, error: "File extension does not match its audio format." };
  }
  if (file.size <= 0) {
    return { ok: false, error: "The file is empty." };
  }
  if (file.size > MAX_AUDIO_BYTES) {
    return { ok: false, error: "Audio files must be 25 MB or smaller." };
  }
  if (file.durationSeconds !== undefined) {
    if (!Number.isFinite(file.durationSeconds) || file.durationSeconds <= 0) {
      return { ok: false, error: "Could not read the audio duration." };
    }
    if (file.durationSeconds > MAX_AUDIO_SECONDS) {
      return { ok: false, error: "Audio must be 10 minutes or shorter." };
    }
  }
  return { ok: true };
}

export function validateImageFile(file: { type: string; size: number }): ValidationResult {
  if (!(IMAGE_MIME_TYPES as readonly string[]).includes(file.type)) {
    return { ok: false, error: "Artwork must be JPEG, PNG, or WebP." };
  }
  if (file.size <= 0 || file.size > MAX_IMAGE_BYTES) {
    return { ok: false, error: "Artwork must be 5 MB or smaller." };
  }
  return { ok: true };
}

/** Storage object paths, matching the bucket policies in the migration. */
export const storagePaths = {
  artwork: (userId: string, fileName: string) => `${userId}/${safeFileName(fileName)}`,
  projectAudio: (userId: string, projectId: string, variant: string, fileName: string) =>
    `${userId}/${projectId}/${variant}-${safeFileName(fileName)}`,
  challengeAudio: (challengeId: string, userId: string, fileName: string) =>
    `${challengeId}/${userId}/${safeFileName(fileName)}`,
};

export function safeFileName(name: string): string {
  // Drop any directory components so "../" can never escape the user's folder.
  name = name.split(/[\\/]/).pop() ?? "";
  const rawExt = extensionOf(name);
  const ext = /^[a-z0-9]{1,5}$/.test(rawExt) ? rawExt : "";
  const base = (ext ? name.slice(0, -(ext.length + 1)) : name)
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 60);
  return `${base || "file"}${ext ? `.${ext}` : ""}`;
}

/** mm:ss (or h:mm:ss) for durations shown with tabular numerals. */
export function formatDuration(totalSeconds: number): string {
  if (!Number.isFinite(totalSeconds) || totalSeconds < 0) return "0:00";
  const s = Math.floor(totalSeconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = String(s % 60).padStart(2, "0");
  return h > 0 ? `${h}:${String(m).padStart(2, "0")}:${sec}` : `${m}:${sec}`;
}

/**
 * Browsers disagree on audio MIME types (audio/mp3, audio/x-flac, audio/vnd.wave,
 * or "" on some Windows setups). Map known extensions + aliases to the
 * canonical types the buckets accept. The server re-checks magic bytes anyway.
 */
const AUDIO_TYPE_ALIASES: Record<string, string> = {
  "audio/mp3": "audio/mpeg",
  "audio/mpeg3": "audio/mpeg",
  "audio/x-mpeg": "audio/mpeg",
  "audio/x-mp3": "audio/mpeg",
  "audio/vnd.wave": "audio/wav",
  "audio/wave": "audio/wav",
  "audio/x-flac": "audio/flac",
};
const CANONICAL_BY_EXT: Record<string, string> = { mp3: "audio/mpeg", wav: "audio/wav", flac: "audio/flac" };

export function normalizeAudioType(name: string, type: string): string {
  const t = (type || "").toLowerCase();
  if ((AUDIO_MIME_TYPES as readonly string[]).includes(t)) return t;
  if (AUDIO_TYPE_ALIASES[t]) return AUDIO_TYPE_ALIASES[t]!;
  if (!t || t === "application/octet-stream") return CANONICAL_BY_EXT[extensionOf(name)] ?? t;
  return t;
}

export function normalizeImageType(type: string): string {
  const t = (type || "").toLowerCase();
  return t === "image/jpg" || t === "image/pjpeg" ? "image/jpeg" : t;
}
