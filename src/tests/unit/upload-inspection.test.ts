import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";
import { bufferReader, mimeMatches, probeAudio, sniffType } from "@/lib/validation/audio-metadata";
import { normalizeAudioType, normalizeImageType, validateAudioFile } from "@/lib/validation/audio";
import { PNG_1PX, makeCbrMp3, makeFlacHeader, makeWav, withId3 } from "../helpers/media-fixtures";

const probe = (b: Uint8Array) => probeAudio(bufferReader(b), b.length);

describe("server-side audio inspection (magic bytes + duration)", () => {
  it("reads WAV duration from the fmt/data chunks", async () => {
    const r = await probe(makeWav(3));
    expect(r.type).toBe("audio/wav");
    expect(r.durationSeconds).toBeCloseTo(3, 3);
  });

  it("detects WAV files longer than the 600 s limit", async () => {
    const r = await probe(makeWav(601, 1000));
    expect(r.durationSeconds).toBeGreaterThan(600);
  });

  it("reads FLAC duration from STREAMINFO", async () => {
    const r = await probe(makeFlacHeader(245.5));
    expect(r.type).toBe("audio/flac");
    expect(r.durationSeconds).toBeCloseTo(245.5, 2);
    expect((await probe(makeFlacHeader(900))).durationSeconds).toBeGreaterThan(600);
  });

  it("reads MP3 duration from the Xing/Info header (seed files)", async () => {
    const mp3 = new Uint8Array(readFileSync("public/seed/audio/after-hours-tape-primary.mp3"));
    const r = await probe(mp3);
    expect(r.type).toBe("audio/mpeg");
    expect(r.durationSeconds).toBeGreaterThan(10.5);
    expect(r.durationSeconds).toBeLessThan(11.5);
  });

  it("estimates constant-bitrate MP3 duration when there is no Xing header", async () => {
    const frames = 1000; // 1000 * 1152 / 44100 ≈ 26.1 s
    const r = await probe(makeCbrMp3(frames));
    expect(r.type).toBe("audio/mpeg");
    expect(r.durationSeconds).toBeCloseTo((frames * 417 * 8) / 128000, 1);
  });

  it("skips a large ID3 tag (embedded artwork) before the first frame", async () => {
    const reads: [number, number][] = [];
    const file = withId3(makeCbrMp3(200), 200_000);
    const r = await probeAudio(async (s, e) => {
      reads.push([s, e]);
      return file.subarray(s, e);
    }, file.length);
    expect(r.type).toBe("audio/mpeg");
    expect(r.durationSeconds).toBeCloseTo((200 * 417 * 8) / 128000, 1);
    // Only small ranges are fetched, never the whole file.
    expect(reads.every(([s, e]) => e - s <= 64 * 1024)).toBe(true);
  });

  it("rejects files whose contents are not audio, whatever their name says", async () => {
    const fake = new TextEncoder().encode("<html>definitely not an mp3</html>".padEnd(2000, " "));
    expect((await probe(fake)).type).toBeNull();
    expect((await probe(PNG_1PX)).durationSeconds).toBeNull();
  });

  it("sniffs artwork types and compares with declared MIME types", () => {
    expect(sniffType(PNG_1PX)).toBe("image/png");
    expect(sniffType(Uint8Array.from([0xff, 0xd8, 0xff, 0xe0]))).toBe("image/jpeg");
    expect(sniffType(new TextEncoder().encode("RIFF\0\0\0\0WEBPVP8 "))).toBe("image/webp");
    expect(mimeMatches("audio/wav", "audio/x-wav")).toBe(true);
    expect(mimeMatches("audio/mpeg", "audio/flac")).toBe(false);
    expect(mimeMatches(null, "audio/mpeg")).toBe(false);
  });
});

describe("client-side type normalisation", () => {
  it("maps browser MIME aliases and empty types to the canonical bucket types", () => {
    expect(normalizeAudioType("a.mp3", "audio/mp3")).toBe("audio/mpeg");
    expect(normalizeAudioType("a.flac", "audio/x-flac")).toBe("audio/flac");
    expect(normalizeAudioType("a.wav", "audio/vnd.wave")).toBe("audio/wav");
    expect(normalizeAudioType("a.flac", "")).toBe("audio/flac");
    expect(normalizeAudioType("a.ogg", "audio/ogg")).toBe("audio/ogg");
    expect(normalizeImageType("image/jpg")).toBe("image/jpeg");
  });

  it("the normalised type passes validation for real formats only", () => {
    expect(validateAudioFile({ name: "a.flac", type: normalizeAudioType("a.flac", ""), size: 10, durationSeconds: 5 }).ok).toBe(true);
    expect(validateAudioFile({ name: "a.ogg", type: normalizeAudioType("a.ogg", "audio/ogg"), size: 10 }).ok).toBe(false);
  });
});
