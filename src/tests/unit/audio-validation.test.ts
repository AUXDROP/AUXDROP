import { describe, expect, it } from "vitest";
import {
  MAX_AUDIO_BYTES,
  formatDuration,
  safeFileName,
  storagePaths,
  validateAudioFile,
  validateImageFile,
} from "@/lib/validation/audio";

const ok = { name: "beat.mp3", type: "audio/mpeg", size: 1_000_000, durationSeconds: 180 };

describe("validateAudioFile", () => {
  it("accepts MP3, WAV (both MIME spellings), and FLAC", () => {
    expect(validateAudioFile(ok)).toEqual({ ok: true });
    expect(validateAudioFile({ ...ok, name: "a.wav", type: "audio/wav" }).ok).toBe(true);
    expect(validateAudioFile({ ...ok, name: "a.WAV", type: "audio/x-wav" }).ok).toBe(true);
    expect(validateAudioFile({ ...ok, name: "a.flac", type: "audio/flac" }).ok).toBe(true);
  });

  it("rejects other formats and mismatched extension/MIME", () => {
    expect(validateAudioFile({ ...ok, name: "a.ogg", type: "audio/ogg" }).ok).toBe(false);
    expect(validateAudioFile({ ...ok, name: "a.mp3", type: "audio/flac" }).ok).toBe(false);
    expect(validateAudioFile({ ...ok, name: "a.mp3", type: "application/octet-stream" }).ok).toBe(false);
    expect(validateAudioFile({ ...ok, name: "noext", type: "audio/mpeg" }).ok).toBe(false);
  });

  it("enforces the 25 MB size limit", () => {
    expect(validateAudioFile({ ...ok, size: MAX_AUDIO_BYTES }).ok).toBe(true);
    expect(validateAudioFile({ ...ok, size: MAX_AUDIO_BYTES + 1 })).toEqual({
      ok: false,
      error: "Audio files must be 25 MB or smaller.",
    });
    expect(validateAudioFile({ ...ok, size: 0 }).ok).toBe(false);
  });

  it("enforces the 10 minute duration limit", () => {
    expect(validateAudioFile({ ...ok, durationSeconds: 600 }).ok).toBe(true);
    expect(validateAudioFile({ ...ok, durationSeconds: 600.5 }).ok).toBe(false);
    expect(validateAudioFile({ ...ok, durationSeconds: Number.NaN }).ok).toBe(false);
  });
});

describe("validateImageFile", () => {
  it("allows JPEG/PNG/WebP up to 5 MB", () => {
    expect(validateImageFile({ type: "image/png", size: 5 * 1024 * 1024 }).ok).toBe(true);
    expect(validateImageFile({ type: "image/gif", size: 10 }).ok).toBe(false);
    expect(validateImageFile({ type: "image/jpeg", size: 5 * 1024 * 1024 + 1 }).ok).toBe(false);
  });
});

describe("storage paths", () => {
  it("match the bucket folder conventions used by RLS", () => {
    expect(storagePaths.artwork("u1", "My Cover!.PNG")).toBe("u1/my-cover.png");
    expect(storagePaths.projectAudio("u1", "p1", "comparison_a", "Final Mix v2.wav")).toBe(
      "u1/p1/comparison_a-final-mix-v2.wav",
    );
    expect(storagePaths.challengeAudio("c1", "u1", "entry.mp3")).toBe("c1/u1/entry.mp3");
  });

  it("sanitizes path traversal and empty names", () => {
    expect(safeFileName("../../etc/passwd")).toBe("passwd");
    expect(safeFileName("..\\..\\evil.mp3")).toBe("evil.mp3");
    expect(safeFileName("....mp3")).toBe("file.mp3");
  });
});

describe("formatDuration", () => {
  it("formats m:ss and h:mm:ss", () => {
    expect(formatDuration(0)).toBe("0:00");
    expect(formatDuration(65.9)).toBe("1:05");
    expect(formatDuration(600)).toBe("10:00");
    expect(formatDuration(3725)).toBe("1:02:05");
    expect(formatDuration(Number.NaN)).toBe("0:00");
  });
});
