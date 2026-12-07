import { describe, expect, it } from "vitest";
import {
  externalLinkSchema,
  parseTags,
  prepareUploadsSchema,
  publishCreditSchema,
  publishMetadataSchema,
  publishPayloadSchema,
  variantSetError,
} from "@/lib/validation/publish";
import { AI_DISCLOSURES } from "@/lib/types";

const base = { title: "Night Drive", category: "beat_production", aiDisclosure: "Human-Performed" } as const;

describe("AI disclosure", () => {
  it("accepts exactly Human-Performed, AI-Assisted, and AI-Generated", () => {
    expect(AI_DISCLOSURES).toEqual(["Human-Performed", "AI-Assisted", "AI-Generated"]);
    for (const d of AI_DISCLOSURES) expect(publishMetadataSchema.safeParse({ ...base, aiDisclosure: d }).success).toBe(true);
  });
  it("rejects missing, lowercased, or invented labels", () => {
    for (const d of [undefined, "human-performed", "Mostly Human", "AI", ""]) {
      expect(publishMetadataSchema.safeParse({ ...base, aiDisclosure: d }).success).toBe(false);
    }
  });
});

describe("collaborator credits", () => {
  it("requires a name and role, trims, and strips @ from usernames", () => {
    const c = publishCreditSchema.parse({ creditedName: "  Lena Ortiz ", roleLabel: "Mix Engineer", creditedUsername: "@Lena.Mixes" });
    expect(c).toEqual({ creditedName: "Lena Ortiz", roleLabel: "Mix Engineer", creditedUsername: "lena.mixes" });
  });
  it("treats an empty username as unlinked", () => {
    expect(publishCreditSchema.parse({ creditedName: "Sam", roleLabel: "Keys", creditedUsername: "" }).creditedUsername).toBeUndefined();
  });
  it("rejects blank names/roles, over-long values, and malformed usernames", () => {
    expect(publishCreditSchema.safeParse({ creditedName: " ", roleLabel: "Keys" }).success).toBe(false);
    expect(publishCreditSchema.safeParse({ creditedName: "Sam", roleLabel: "" }).success).toBe(false);
    expect(publishCreditSchema.safeParse({ creditedName: "x".repeat(81), roleLabel: "Keys" }).success).toBe(false);
    expect(publishCreditSchema.safeParse({ creditedName: "Sam", roleLabel: "Keys", creditedUsername: "no spaces" }).success).toBe(false);
  });
  it("caps credits at 20", () => {
    const credits = Array.from({ length: 21 }, (_, i) => ({ creditedName: `P${i}`, roleLabel: "Session" }));
    expect(publishMetadataSchema.safeParse({ ...base, credits }).success).toBe(false);
  });
});

describe("project metadata", () => {
  it("applies defaults and normalises tags", () => {
    const m = publishMetadataSchema.parse({ ...base, genres: ["Lo-Fi", "lo-fi", "boom bap"], daw: "  " });
    expect(m.genres).toEqual(["lo-fi", "boom bap"]);
    expect(m.daw).toBeNull();
    expect(m.bpm).toBeNull();
    expect(m.credits).toEqual([]);
  });
  it("validates BPM range and integer-ness", () => {
    expect(publishMetadataSchema.safeParse({ ...base, bpm: 19 }).success).toBe(false);
    expect(publishMetadataSchema.safeParse({ ...base, bpm: 401 }).success).toBe(false);
    expect(publishMetadataSchema.safeParse({ ...base, bpm: 92.5 }).success).toBe(false);
    expect(publishMetadataSchema.safeParse({ ...base, bpm: 92 }).success).toBe(true);
  });
  it("only allows https external links, up to 8", () => {
    expect(externalLinkSchema.safeParse({ label: "Bandcamp", url: "https://x.bandcamp.com/track/a" }).success).toBe(true);
    expect(externalLinkSchema.safeParse({ label: "Bad", url: "http://x.com" }).success).toBe(false);
    expect(externalLinkSchema.safeParse({ label: "Bad", url: "javascript:alert(1)" }).success).toBe(false);
    expect(externalLinkSchema.safeParse({ label: "", url: "https://x.com" }).success).toBe(false);
    const links = Array.from({ length: 9 }, (_, i) => ({ label: `L${i}`, url: `https://x.com/${i}` }));
    expect(publishMetadataSchema.safeParse({ ...base, externalLinks: links }).success).toBe(false);
  });
  it("parses comma-separated tags", () => {
    expect(parseTags(" boom bap, ,lo-fi ,")).toEqual(["boom bap", "lo-fi"]);
  });
});

describe("audio variants (single track or A/B)", () => {
  it("accepts a primary, an A/B pair, or both", () => {
    expect(variantSetError(["primary"])).toBeNull();
    expect(variantSetError(["comparison_a", "comparison_b"])).toBeNull();
    expect(variantSetError(["primary", "comparison_a", "comparison_b"])).toBeNull();
  });
  it("rejects A without B, duplicates, and empty sets", () => {
    expect(variantSetError(["comparison_a"])).toMatch(/both an A and a B/);
    expect(variantSetError(["primary", "comparison_b"])).toMatch(/both an A and a B/);
    expect(variantSetError(["primary", "primary"])).toMatch(/once/);
    expect(variantSetError([])).toMatch(/Add an audio/);
  });
});

describe("upload request limits (server re-check of the client)", () => {
  const id = "3f2c6c1e-5d1a-4c4e-9b62-6f0b1f8a9a11";
  const art = { name: "cover.png", type: "image/png", size: 1000 };
  const mp3 = { variant: "primary", name: "a.mp3", type: "audio/mpeg", size: 1000, durationSeconds: 60 };

  it("accepts files inside the limits", () => {
    expect(prepareUploadsSchema.safeParse({ projectId: id, artwork: art, audio: [mp3] }).success).toBe(true);
  });
  it("rejects > 25 MB audio, > 600 s audio, and > 5 MB artwork", () => {
    expect(prepareUploadsSchema.safeParse({ projectId: id, artwork: art, audio: [{ ...mp3, size: 25 * 1024 * 1024 + 1 }] }).success).toBe(false);
    expect(prepareUploadsSchema.safeParse({ projectId: id, artwork: art, audio: [{ ...mp3, durationSeconds: 600.5 }] }).success).toBe(false);
    expect(prepareUploadsSchema.safeParse({ projectId: id, artwork: { ...art, size: 5 * 1024 * 1024 + 1 }, audio: [mp3] }).success).toBe(false);
  });
  it("rejects a non-uuid project id and a lone comparison file", () => {
    expect(prepareUploadsSchema.safeParse({ projectId: "../x", artwork: art, audio: [mp3] }).success).toBe(false);
    expect(prepareUploadsSchema.safeParse({ projectId: id, artwork: art, audio: [{ ...mp3, variant: "comparison_a" }] }).success).toBe(false);
  });
  it("publish payload requires metadata, artwork path, and a valid variant set", () => {
    const ok = { projectId: id, metadata: base, artworkPath: "u/x.png", audio: [{ variant: "primary", path: "u/p/primary-a.mp3" }] };
    expect(publishPayloadSchema.safeParse(ok).success).toBe(true);
    expect(publishPayloadSchema.safeParse({ ...ok, audio: [] }).success).toBe(false);
    expect(publishPayloadSchema.safeParse({ ...ok, metadata: { ...base, aiDisclosure: "Robot" } }).success).toBe(false);
  });
});
