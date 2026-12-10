import { describe, expect, it } from "vitest";
import { gameAudioSchema, publishMetadataSchema } from "@/lib/validation/publish";
import { normalizeCategory } from "@/lib/projects/categories";
import { cardSpecChips, formatSampleRate, gameCreditLine, hasGameCredit, specRows } from "@/lib/projects/specs";
import { projectJsonLd } from "@/lib/seo/structured-data";
import { getLocalProjectDetails } from "@/lib/projects/local-source";
import { EMPTY_GAME_AUDIO, PROJECT_CATEGORIES } from "@/lib/types";
import { SEED_PROJECTS } from "@/lib/seed/data";

const base = { title: "Reactor UI", category: "ui_audio", aiDisclosure: "Human-Performed" } as const;

describe("game-audio categories", () => {
  it("lists the game-audio channels", () => {
    expect(PROJECT_CATEGORIES).toEqual(["sfx", "ui_audio", "ambience", "foley", "game_music", "adaptive_music", "implementation"]);
  });

  it("maps legacy music categories the same way migration 5 does", () => {
    expect(normalizeCategory("sound_design")).toBe("sfx");
    expect(normalizeCategory("mixing_mastering")).toBe("implementation");
    expect(normalizeCategory("beat_production")).toBe("game_music");
    expect(normalizeCategory("film_game_audio")).toBe("game_music");
    expect(normalizeCategory("ambience")).toBe("ambience");
  });

  it("seed projects all use the new categories", () => {
    for (const p of SEED_PROJECTS) expect(PROJECT_CATEGORIES).toContain(p.category);
  });
});

describe("game credit + technical specs schema", () => {
  it("defaults everything to empty", () => {
    const m = publishMetadataSchema.parse(base);
    expect(m).toMatchObject({ ...EMPTY_GAME_AUDIO });
  });

  it("trims text, nulls blanks, and de-duplicates tools", () => {
    const g = gameAudioSchema.parse({
      gameTitle: "  Glass District ",
      studioName: "   ",
      gameUrl: "",
      toolsUsed: ["FMOD Studio", "FMOD Studio", " Unity "],
      loopable: true,
      sampleRateHz: 48000,
      bitDepth: 24,
      channelLayout: "stereo",
    });
    expect(g).toEqual({
      gameTitle: "Glass District",
      studioName: null,
      gameUrl: null,
      toolsUsed: ["FMOD Studio", "Unity"],
      loopable: true,
      sampleRateHz: 48000,
      bitDepth: 24,
      channelLayout: "stereo",
    });
  });

  it("enforces the same limits as the database", () => {
    const bad = (patch: Record<string, unknown>) => publishMetadataSchema.safeParse({ ...base, ...patch }).success;
    expect(bad({ gameUrl: "http://insecure.example" })).toBe(false);
    expect(bad({ sampleRateHz: 12345 })).toBe(false);
    expect(bad({ bitDepth: 8 })).toBe(false);
    expect(bad({ channelLayout: "9.1" })).toBe(false);
    expect(bad({ toolsUsed: Array.from({ length: 9 }, (_, i) => `Tool ${i}`) })).toBe(false);
    expect(bad({ toolsUsed: ["x".repeat(41)] })).toBe(false);
    expect(bad({ gameTitle: "x".repeat(121) })).toBe(false);
    expect(bad({ gameUrl: "https://store.example/game", sampleRateHz: 96000, channelLayout: "5.1" })).toBe(true);
  });
});

describe("spec sheet", () => {
  it("formats sample rates", () => {
    expect(formatSampleRate(48000)).toBe("48 kHz");
    expect(formatSampleRate(44100)).toBe("44.1 kHz");
  });

  it("lists only the declared facts", () => {
    expect(specRows(EMPTY_GAME_AUDIO)).toEqual([]);
    expect(specRows({ ...EMPTY_GAME_AUDIO, loopable: false, bitDepth: 24, channelLayout: "5.1" })).toEqual([
      { label: "Loops seamlessly", value: "No" },
      { label: "Bit depth", value: "24-bit" },
      { label: "Channels", value: "5.1 surround" },
    ]);
    expect(hasGameCredit(EMPTY_GAME_AUDIO)).toBe(false);
    expect(hasGameCredit({ ...EMPTY_GAME_AUDIO, studioName: "Northwall" })).toBe(true);
  });
});

describe("structured data by category", () => {
  const all = getLocalProjectDetails(false);
  it("describes music as a MusicRecording and SFX as an AudioObject, with no compatibility claims", () => {
    const music = projectJsonLd(all.find((p) => p.slug === "harbor-lights-theme")!);
    const sfx = projectJsonLd(all.find((p) => p.slug === "reactor-ui-pack")!);
    expect(music["@type"]).toBe("MusicRecording");
    expect(sfx).toMatchObject({ "@type": "AudioObject", creator: { "@type": "Person" } });
    expect(JSON.stringify(sfx)).not.toMatch(/compatib|engine-ready/i);
  });
});

describe("card spec chips", () => {
  it("summarises loop, format, channels, and up to two tools", () => {
    const g = { ...EMPTY_GAME_AUDIO, loopable: true, sampleRateHz: 48000, bitDepth: 24, channelLayout: "stereo" as const, toolsUsed: ["FMOD Studio", "Unity", "Reaper"] };
    expect(cardSpecChips(g)).toEqual(["Loops", "48 kHz · 24-bit", "Stereo", "FMOD Studio", "Unity"]);
  });
  it("leaves out what the creator didn't declare (and never says 'no loop')", () => {
    expect(cardSpecChips(EMPTY_GAME_AUDIO)).toEqual([]);
    expect(cardSpecChips({ ...EMPTY_GAME_AUDIO, loopable: false, bitDepth: 16 })).toEqual(["16-bit"]);
  });
  it("joins game and studio for the card credit line", () => {
    expect(gameCreditLine({ ...EMPTY_GAME_AUDIO, gameTitle: "Glass District", studioName: "Northwall Interactive" })).toBe("Glass District · Northwall Interactive");
    expect(gameCreditLine({ ...EMPTY_GAME_AUDIO, studioName: "Ember & Oak" })).toBe("Ember & Oak");
    expect(gameCreditLine(EMPTY_GAME_AUDIO)).toBeNull();
  });
});
