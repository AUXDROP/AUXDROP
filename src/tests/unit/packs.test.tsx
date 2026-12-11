/**
 * Stage 3 packs: https-only store links (validated on save AND re-checked at
 * render), structured creator-tested engine labels, and the pack filters.
 */
import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import {
  deliverableLabel,
  deliverableSchema,
  inquirySchema,
  latestTestDate,
  packSchema,
  safeStoreUrl,
  storeName,
} from "@/lib/validation/pack";
import { displayableLabels, EngineLabels } from "@/components/packs/EngineLabels";
import { filterPacks, packFilterQuery, packFormatFacts, parsePackFilters } from "@/lib/packs/filters";
import { getLocalPackDetails, toPackSummary } from "@/lib/packs/local-source";
import { SEED_PACKS, seedStoreUrl } from "@/lib/seed/data";
import type { PackDeliverable } from "@/lib/types";

const ITEM = "00000000-0000-4000-b000-000000000001";
const base = {
  title: "Sci-Fi HUD Starter",
  category: "ui_audio",
  storeUrl: "https://foleyform.itch.io/hud",
  licenseType: "royalty_free_unlimited",
  rightsConfirmed: true,
  aiDisclosure: "Human-Performed",
  itemIds: [ITEM],
};
const label = (extra: Record<string, unknown> = {}) => ({
  target: "unity",
  engineVersion: "6.0",
  testedOn: "2026-11-01",
  attested: true,
  ...extra,
});

describe("pack store links are https only", () => {
  it.each([
    "javascript:alert(1)",
    "JaVaScRiPt:alert(1)",
    "http://foleyform.itch.io/hud",
    "data:text/html,<script>alert(1)</script>",
    "ftp://example.com/pack.zip",
    "//example.com/pack",
    "foleyform.itch.io/hud",
    " http://x.io",
  ])("rejects %s on save", (storeUrl) => {
    expect(packSchema.safeParse({ ...base, storeUrl }).success).toBe(false);
  });

  it("accepts an https store link", () => {
    expect(packSchema.safeParse(base).success).toBe(true);
  });

  it("a store link is optional (Stage 5: packs can sell only on AUXDROP); blank becomes null", () => {
    for (const storeUrl of ["", "   ", null]) {
      const r = packSchema.safeParse({ ...base, storeUrl });
      expect(r.success).toBe(true);
      expect(r.success && r.data.storeUrl).toBe(null);
    }
  });

  it("re-checks at render: only https URLs without credentials become hrefs", () => {
    expect(safeStoreUrl("https://foleyform.itch.io/hud")).toBe("https://foleyform.itch.io/hud");
    for (const bad of ["javascript:alert(1)", "http://x.com", "data:text/html,x", "https://user:pw@x.com/", "not a url", null, undefined, ""]) {
      expect(safeStoreUrl(bad)).toBeNull();
    }
  });

  it("also requires https for a studio's project link on inquiries", () => {
    const msg = { recipientUsername: "nightshift", kind: "commission", subject: "UI set", message: "We need 40 UI sounds for a roguelike." };
    expect(inquirySchema.safeParse({ ...msg, projectUrl: "javascript:alert(1)" }).success).toBe(false);
    expect(inquirySchema.safeParse({ ...msg, projectUrl: "http://game.com" }).success).toBe(false);
    expect(inquirySchema.safeParse({ ...msg, projectUrl: "https://game.com" }).success).toBe(true);
  });

  it("names well-known stores", () => {
    expect(storeName("https://foleyform.itch.io/hud")).toBe("itch.io");
    expect(storeName("https://lena.gumroad.com/l/city")).toBe("Gumroad");
    expect(storeName("https://www.example.org/x")).toBe("example.org");
  });

  it("every seed pack links out over https", () => {
    for (const p of SEED_PACKS) expect(safeStoreUrl(seedStoreUrl(p.slug))).not.toBeNull();
  });
});

describe("creator-tested engine labels are structured", () => {
  it("needs an engine from the list, a version, a tested date, and the attestation", () => {
    expect(deliverableSchema.safeParse(label()).success).toBe(true);
    expect(deliverableSchema.safeParse(label({ engineVersion: "" })).success).toBe(false);
    expect(deliverableSchema.safeParse(label({ engineVersion: "   " })).success).toBe(false);
    expect(deliverableSchema.safeParse(label({ target: "unity 6" })).success).toBe(false);
    expect(deliverableSchema.safeParse(label({ target: "cryengine" })).success).toBe(false);
    expect(deliverableSchema.safeParse(label({ testedOn: "" })).success).toBe(false);
    expect(deliverableSchema.safeParse(label({ attested: false })).success).toBe(false);
    expect(deliverableSchema.safeParse(label({ testedOn: "2999-01-01" })).success).toBe(false);
    expect(deliverableSchema.safeParse(label({ testedOn: latestTestDate() })).success).toBe(true);
  });

  it("allows one label per engine", () => {
    const r = packSchema.safeParse({ ...base, deliverables: [label(), label({ engineVersion: "2022.3" })] });
    expect(r.success).toBe(false);
    expect(packSchema.safeParse({ ...base, deliverables: [label(), label({ target: "fmod", engineVersion: "2.02" })] }).success).toBe(true);
  });

  it("formats labels without doubling the engine name", () => {
    expect(deliverableLabel("unity", "6.0")).toBe("Unity 6.0");
    expect(deliverableLabel("unity", "Unity 6.0")).toBe("Unity 6.0");
    expect(deliverableLabel("unreal", "UE 5.4")).toBe("Unreal Engine 5.4");
    expect(deliverableLabel("fmod", "2.02")).toBe("FMOD 2.02");
  });

  it("only shows a badge when engine and version are both present", () => {
    const rows: PackDeliverable[] = [
      { id: "1", target: "unity", engineVersion: "6.0", includes: "", testedOn: "2026-11-01" },
      { id: "2", target: "godot", engineVersion: " ", includes: "", testedOn: "2026-11-01" },
      { id: "3", target: "" as PackDeliverable["target"], engineVersion: "5.4", includes: "", testedOn: "2026-11-01" },
    ];
    expect(displayableLabels(rows).map((d) => d.id)).toEqual(["1"]);
    const html = renderToStaticMarkup(<EngineLabels labels={rows} />);
    expect(html).toContain("Creator-tested: Unity 6.0");
    expect(html.match(/data-testid="engine-label"/g)).toHaveLength(1);
    expect(html).not.toMatch(/compatible|engine-ready/i);
    expect(renderToStaticMarkup(<EngineLabels labels={[rows[1]!]} />)).toBe("");
  });
});

describe("pack filters", () => {
  const packs = getLocalPackDetails(false).map(toPackSummary);
  const withUnity = { ...packs[0]!, deliverables: [{ id: "x", target: "unity" as const, engineVersion: "6.0", includes: "", testedOn: "2026-11-01" }] };
  const withFmod = { ...packs[1]!, deliverables: [{ id: "y", target: "fmod" as const, engineVersion: "2.02", includes: "", testedOn: "2026-11-01" }] };
  const all = [withUnity, withFmod, ...packs.slice(2)];

  it("matches the exact engine from the structured labels", () => {
    expect(filterPacks(all, parsePackFilters({ engine: "unity" })).map((p) => p.id)).toEqual([withUnity.id]);
    expect(filterPacks(all, parsePackFilters({ engine: "fmod" })).map((p) => p.id)).toEqual([withFmod.id]);
    expect(filterPacks(all, parsePackFilters({ engine: "wwise" }))).toEqual([]);
  });

  it("ignores unknown filter values instead of failing", () => {
    const f = parsePackFilters({ engine: "unity 6", format: "exe", sort: "random", category: "nope" });
    expect(f).toMatchObject({ engine: null, format: null, sort: "latest", category: null });
    expect(filterPacks(all, f)).toHaveLength(all.length);
  });

  it("filters by hire, category, and text, and round-trips the query string", () => {
    expect(filterPacks(all, parsePackFilters({ hire: "1" })).every((p) => p.creatorOpenToWork)).toBe(true);
    expect(filterPacks(all, parsePackFilters({ category: "sfx" })).every((p) => p.category === "sfx")).toBe(true);
    expect(packFilterQuery({ engine: "unity", loopable: true, sort: "latest" })).toBe("?engine=unity&loop=1");
  });

  it("describes formats as plain facts", () => {
    expect(packFormatFacts({ fileFormats: ["wav", "ogg"], sampleRateHz: 48000, bitDepth: 24, fileCount: 64, loopable: true, ucsNamed: false })).toEqual(
      expect.arrayContaining(["WAV / OGG", "48 kHz / 24-bit", "64 files", "Loopable"]),
    );
  });
});
