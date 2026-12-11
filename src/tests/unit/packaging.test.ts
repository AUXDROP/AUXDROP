// @vitest-environment node
/** Stage 5 packaging: WAV header + loop points, the streaming zip, and engine layouts. */
import { describe, expect, it } from "vitest";
import { bufferReader } from "@/lib/validation/audio-metadata";
import { makeWav, probeWav } from "@/lib/validation/wav";
import { crc32, readStoredZip, safeZipPath, zipStream } from "@/lib/packaging/zip";
import { buildLayout, pascalName, placeFiles, PACKAGE_TARGETS, type LayoutFile, type LayoutPack } from "@/lib/packaging/layouts";
import { displayNameFromFile } from "@/lib/pack-files/service";

async function collect(stream: ReadableStream<Uint8Array>): Promise<Uint8Array> {
  const parts: Uint8Array[] = [];
  const r = stream.getReader();
  for (;;) {
    const { done, value } = await r.read();
    if (done) break;
    parts.push(value);
  }
  const out = new Uint8Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

describe("probeWav", () => {
  it("reads format and the smpl loop that sits after the data chunk", async () => {
    const wav = makeWav({ sampleRateHz: 48000, bitDepth: 24, channels: 2, frames: 48000, loop: { start: 1200, endInclusive: 47999 } });
    const info = await probeWav(bufferReader(wav), wav.length);
    expect(info).toMatchObject({ sampleRateHz: 48000, bitDepth: 24, channels: 2, frames: 48000, durationSeconds: 1, loop: { start: 1200, end: 48000 } });
  });

  it("no smpl chunk means no loop; junk and non-WAV are rejected", async () => {
    const wav = makeWav({ sampleRateHz: 44100, bitDepth: 16, channels: 1, frames: 22050 });
    expect(await probeWav(bufferReader(wav), wav.length)).toMatchObject({ durationSeconds: 0.5, loop: null, bitDepth: 16, channels: 1 });
    const junk = new TextEncoder().encode("not a wav at all, just text padding to 64 bytes..............");
    expect(await probeWav(bufferReader(junk), junk.length)).toBeNull();
    const mp3ish = new Uint8Array(100).fill(0xff);
    expect(await probeWav(bufferReader(mp3ish), mp3ish.length)).toBeNull();
  });

  it("only reads headers, not the audio data", async () => {
    const wav = makeWav({ frames: 480000, loop: { start: 0, endInclusive: 1000 } });
    let bytes = 0;
    const reader = bufferReader(wav);
    await probeWav(async (s, e) => {
      bytes += e - s;
      return reader(s, e);
    }, wav.length);
    expect(bytes).toBeLessThan(200);
  });
});

describe("zip", () => {
  it("crc32 matches the standard check value", () => {
    expect(crc32(new TextEncoder().encode("123456789"))).toBe(0xcbf43926);
  });

  it("round-trips entries, fetching each only when reached", async () => {
    const order: string[] = [];
    const enc = new TextEncoder();
    const stream = zipStream([
      { path: "Pack/README.txt", data: async () => (order.push("a"), enc.encode("hello")) },
      { path: "Pack/Sounds/Ünïcode.wav", data: async () => (order.push("b"), makeWav({ frames: 10 })) },
      { path: "Pack/empty.txt", data: async () => new Uint8Array() },
    ]);
    expect(order).toEqual([]);
    const files = readStoredZip(await collect(stream));
    expect([...files.keys()]).toEqual(["Pack/README.txt", "Pack/Sounds/Ünïcode.wav", "Pack/empty.txt"]);
    expect(new TextDecoder().decode(files.get("Pack/README.txt"))).toBe("hello");
    expect(order).toEqual(["a", "b"]);
  });

  it("refuses unsafe paths (zip slip)", async () => {
    for (const p of ["../evil", "/abs", "a/../../b", "a\\b", "./x", ""]) expect(safeZipPath(p)).toBe(false);
    await expect(collect(zipStream([{ path: "../evil.txt", data: async () => new Uint8Array() }]))).rejects.toThrow(/Unsafe/);
  });
});

const PACK: LayoutPack = {
  id: "00000000-0000-4000-8c00-0000000000aa",
  slug: "neon-ui-kit",
  title: "Neon UI Kit",
  creatorUsername: "foleyform",
  licenseType: "royalty_free_unlimited",
  licenseNotes: "",
  deliverables: [{ id: "d1", target: "unity", engineVersion: "6.0", includes: "", testedOn: "2026-11-20" }],
  order: { licenseKey: "abc123licensekey", buyerName: "Tiny Studio", paidAt: "2026-12-11T00:00:00Z" },
  siteUrl: "https://auxdrop.com",
};

const file = (id: string, extra: Partial<LayoutFile> = {}): LayoutFile => ({
  id,
  displayName: "Confirm beep",
  folder: "",
  ucsCatId: null,
  durationSeconds: 0.42,
  sampleRateHz: 48000,
  bitDepth: 24,
  channels: 2,
  loopable: false,
  loopStartSample: null,
  loopEndSample: null,
  fileSizeBytes: 1000,
  sortOrder: 0,
  ...extra,
});

const FILES = [
  file("f1", { ucsCatId: "UIClick", folder: "UI" }),
  file("f2", { displayName: "Hum loop", folder: "Ambience", loopable: true, loopStartSample: 1200, loopEndSample: 96000, durationSeconds: 2, sortOrder: 1 }),
  file("f3", { ucsCatId: "UIClick", folder: "UI", sortOrder: 2 }),
];

describe("engine layouts", () => {
  it("names files UCS-style when a CatID is set and de-duplicates clashes", () => {
    const placed = placeFiles(PACK, FILES);
    expect(placed.map((p) => `${p.folder}/${p.base}`)).toEqual(["UI/UIClick_ConfirmBeep_FOLEYFORM_NeonUiKit", "Ambience/HumLoop", "UI/UIClick_ConfirmBeep_FOLEYFORM_NeonUiKit_02"]);
    expect(pascalName("laser blast (heavy) 02")).toBe("LaserBlastHeavy02");
    expect(pascalName("../../etc")).toBe("Etc");
    expect(displayNameFromFile("Laser_Blast-02.wav")).toBe("Laser Blast 02");
  });

  it("every target has the WAVs, README, LICENSE with the buyer's key, UCS sheet, and manifest; all paths are safe", () => {
    for (const t of PACKAGE_TARGETS) {
      const { root, entries } = buildLayout(t, PACK, FILES);
      const paths = entries.map((e) => e.path);
      expect(entries.filter((e) => "fileId" in e)).toHaveLength(3);
      expect(paths).toContain(`${root}/README.txt`);
      expect(paths.every(safeZipPath)).toBe(true);
      expect(new Set(paths).size).toBe(paths.length);
      const text = (p: string) => (entries.find((e) => e.path === `${root}/${p}`) as { text: string }).text;
      expect(text("LICENSE.txt")).toContain("abc123licensekey");
      expect(text("README.txt")).toMatch(/generated by AUXDROP/);
      expect(text("README.txt")).toContain("Unity 6.0 (tested 2026-11-20)");
      expect(text("metadata/ucs.csv").split("\r\n")[0]).toMatch(/^Filename,Path,CatID,FXName/);
      const manifest = JSON.parse(text("metadata/manifest.json"));
      expect(manifest.files.find((f: { name: string }) => f.name === "Hum loop").loop).toEqual({ startSample: 1200, endSample: 96000, startSeconds: 0.025, endSeconds: 2 });
    }
  });

  it("Unity: a .meta per WAV and per folder, stable GUIDs, streaming Vorbis for loops", () => {
    const a = buildLayout("unity", PACK, FILES);
    const b = buildLayout("unity", PACK, FILES);
    const metas = a.entries.filter((e) => e.path.endsWith(".meta")) as { path: string; text: string }[];
    expect(metas.map((m) => m.path)).toEqual(
      expect.arrayContaining([
        "NeonUIKit_Unity/Assets/AUXDROP.meta",
        "NeonUIKit_Unity/Assets/AUXDROP/NeonUIKit.meta",
        "NeonUIKit_Unity/Assets/AUXDROP/NeonUIKit/Ambience/HumLoop.wav.meta",
      ]),
    );
    expect(a).toEqual(b);
    const guids = metas.map((m) => /guid: ([0-9a-f]{32})/.exec(m.text)![1]);
    expect(new Set(guids).size).toBe(guids.length);
    const loopMeta = metas.find((m) => m.path.endsWith("HumLoop.wav.meta"))!.text;
    expect(loopMeta).toMatch(/loadType: 2/);
    expect(loopMeta).toMatch(/compressionFormat: 1/);
    expect(metas.find((m) => m.path.includes("UIClick_ConfirmBeep_FOLEYFORM_NeonUiKit.wav.meta"))!.text).toMatch(/loadType: 0/);
  });

  it("Godot: .import files carry loop mode and loop points", () => {
    const { entries } = buildLayout("godot", PACK, FILES);
    const imp = entries.find((e) => e.path.endsWith("HumLoop.wav.import")) as { text: string };
    expect(imp.text).toContain('source_file="res://audio/neon_ui_kit/ambience/HumLoop.wav"');
    expect(imp.text).toContain("edit/loop_mode=2");
    expect(imp.text).toContain("edit/loop_begin=1200");
    expect(imp.text).toContain("edit/loop_end=96000");
  });

  it("Unreal, FMOD, and Wwise get their import helpers", () => {
    const ue = buildLayout("unreal", PACK, FILES).entries.map((e) => e.path);
    expect(ue).toContain("NeonUIKit_Unreal/Scripts/auxdrop_unreal_import.py");
    expect(ue).toContain("NeonUIKit_Unreal/Content/Audio/NeonUIKit/AUXDROP_Sounds.csv");
    const fm = buildLayout("fmod", PACK, FILES).entries.find((e) => e.path.endsWith("auxdrop_fmod_import.js")) as { text: string };
    expect(fm.text).toContain("studio.project.importAudioFile");
    const ww = buildLayout("wwise", PACK, FILES).entries.find((e) => e.path.endsWith(".tsv")) as { text: string };
    expect(ww.text.split("\r\n")[0]).toBe("Audio File\tObject Path\t@IsLoopingEnabled\tNotes");
    expect(ww.text).toContain("<Sound SFX>HumLoop\tTrue");
  });

  it("the creator's own download has no license key", () => {
    const { root, entries } = buildLayout("wav", { ...PACK, order: null }, FILES);
    expect((entries.find((e) => e.path === `${root}/LICENSE.txt`) as { text: string }).text).toContain("Creator's own copy.");
  });
});
