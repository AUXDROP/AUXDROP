// @vitest-environment node
/** Free Engine Packager: browser zip reading, naming, validation, and the shared layout generators. */
import { createHash } from "node:crypto";
import { deflateRawSync } from "node:zlib";
import { gunzipSync } from "node:zlib";
import { readTar } from "@/lib/packaging/tar";
import { describe, expect, it } from "vitest";
import { makeWav } from "@/lib/validation/wav";
import { md5Hex } from "@/lib/packaging/md5";
import { stableGuid } from "@/lib/packaging/layouts";
import { crc32, readStoredZip, zipStream } from "@/lib/packaging/zip";
import { extractZipEntry, listZip } from "@/lib/packager/zip-reader";
import {
  buildPackagerZip,
  expandDrop,
  guessNames,
  IMPORT_SHEET,
  probeSource,
  validatePackager,
  type PackagerMeta,
  type PackagerRow,
} from "@/lib/packager/packager";
import { packagerJsonLd, PACKAGER_FAQ } from "@/lib/packager/seo";
import { parseMetadataFile, validateMetadataRows } from "@/lib/pack-files/metadata-import";

async function collect(stream: ReadableStream<Uint8Array>): Promise<Uint8Array> {
  return new Uint8Array(await new Response(stream).arrayBuffer());
}

const enc = new TextEncoder();
const dec = new TextDecoder();
const toBlob = (b: Uint8Array) => new Blob([b as Uint8Array<ArrayBuffer>]);

/** A zip with deflated entries (what Finder / Explorer "Compress" produces). */
function deflatedZip(files: { path: string; data: Uint8Array }[]): Uint8Array {
  const parts: Uint8Array[] = [];
  const central: Uint8Array[] = [];
  let offset = 0;
  for (const f of files) {
    const name = enc.encode(f.path);
    const comp = new Uint8Array(deflateRawSync(f.data));
    const crc = crc32(f.data);
    const local = new Uint8Array(30 + name.length);
    const lv = new DataView(local.buffer);
    lv.setUint32(0, 0x04034b50, true);
    lv.setUint16(4, 20, true);
    lv.setUint16(8, 8, true);
    lv.setUint32(14, crc, true);
    lv.setUint32(18, comp.length, true);
    lv.setUint32(22, f.data.length, true);
    lv.setUint16(26, name.length, true);
    local.set(name, 30);
    const cd = new Uint8Array(46 + name.length);
    const cv = new DataView(cd.buffer);
    cv.setUint32(0, 0x02014b50, true);
    cv.setUint16(10, 8, true);
    cv.setUint32(16, crc, true);
    cv.setUint32(20, comp.length, true);
    cv.setUint32(24, f.data.length, true);
    cv.setUint16(28, name.length, true);
    cv.setUint32(42, offset, true);
    cd.set(name, 46);
    parts.push(local, comp);
    central.push(cd);
    offset += local.length + comp.length;
  }
  const cdSize = central.reduce((n, c) => n + c.length, 0);
  const end = new Uint8Array(22);
  const ev = new DataView(end.buffer);
  ev.setUint32(0, 0x06054b50, true);
  ev.setUint16(8, files.length, true);
  ev.setUint16(10, files.length, true);
  ev.setUint32(12, cdSize, true);
  ev.setUint32(16, offset, true);
  const all = [...parts, ...central, end];
  const out = new Uint8Array(all.reduce((n, p) => n + p.length, 0));
  let o = 0;
  for (const p of all) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

describe("md5 (Unity GUIDs) without node:crypto", () => {
  it("matches node's MD5 for ASCII, UTF-8, and block-boundary lengths", () => {
    for (const s of ["", "abc", "a".repeat(55), "a".repeat(56), "a".repeat(64), "é漢|x".repeat(40), "pack-1|Assets/AUXDROP/Pack/Ui/A.wav"]) {
      expect(md5Hex(s)).toBe(createHash("md5").update(s).digest("hex"));
    }
  });

  it("keeps existing pack GUIDs unchanged", () => {
    expect(stableGuid("pack-1", "Assets/AUXDROP/X/a.wav")).toBe(createHash("md5").update("pack-1|Assets/AUXDROP/X/a.wav").digest("hex"));
  });
});

describe("zip reader (browser)", () => {
  it("reads stored zips written by zipStream", async () => {
    const zip = await collect(zipStream([{ path: "a/one.wav", data: async () => enc.encode("one") }, { path: "two.txt", data: async () => enc.encode("2") }]));
    const list = await listZip(toBlob(zip));
    expect(list.map((e) => e.path)).toEqual(["a/one.wav", "two.txt"]);
    expect(await (await extractZipEntry(toBlob(zip), list[0]!)).text()).toBe("one");
  });

  it("inflates deflated entries", async () => {
    const wav = makeWav({ frames: 4000, sampleRateHz: 8000, bitDepth: 16, channels: 1 });
    const zip = deflatedZip([{ path: "Kit/Hit.wav", data: wav }]);
    const [e] = await listZip(toBlob(zip));
    const out = new Uint8Array(await (await extractZipEntry(toBlob(zip), e!)).arrayBuffer());
    expect(out).toEqual(wav);
  });

  it("refuses non-zips with a readable message", async () => {
    await expect(listZip(toBlob(enc.encode("x".repeat(100))))).rejects.toThrow("doesn't look like a zip");
  });
});

describe("expandDrop", () => {
  it("takes WAVs, expands zips, drops one shared top folder and macOS junk, and skips other files", async () => {
    const wav = makeWav({ frames: 800, sampleRateHz: 8000, bitDepth: 16, channels: 1 });
    const zip = deflatedZip([
      { path: "MyPack/UI/Click.wav", data: wav },
      { path: "MyPack/Hit.WAV", data: wav },
      { path: "MyPack/notes.txt", data: enc.encode("hi") },
      { path: "__MACOSX/MyPack/._Hit.WAV", data: enc.encode("junk") },
    ]);
    const res = await expandDrop([
      { file: toBlob(zip), name: "MyPack.zip" },
      { file: toBlob(wav), name: "Loose.wav" },
      { file: toBlob(enc.encode("x")), name: "cover.png" },
    ]);
    expect(res.sources.map((s) => [s.dir, s.name])).toEqual([
      ["UI", "Click.wav"],
      ["", "Hit.WAV"],
      ["", "Loose.wav"],
    ]);
    expect(res.skipped.map((s) => s.name)).toEqual(["MyPack.zip: MyPack/notes.txt", "cover.png"]);
  });

  it("uses a picked folder's sub-folders, not the picked folder itself", async () => {
    const wav = makeWav({ frames: 800, sampleRateHz: 8000, bitDepth: 16, channels: 1 });
    const res = await expandDrop([{ file: toBlob(wav), name: "a.wav", relativePath: "Pack/Doors/a.wav" }]);
    expect(res.sources[0]).toMatchObject({ dir: "Doors", name: "a.wav" });
  });
});

describe("guessNames", () => {
  it("keeps UCS CatID and FXName from UCS file names", () => {
    expect(guessNames("UIClick_Confirm Soft_JD_Menu.wav", "")).toEqual({ displayName: "Confirm Soft", folder: "", ucsCatId: "UIClick" });
  });
  it("turns other names into words and the last folder into a folder", () => {
    expect(guessNames("laser-blast_02.wav", "SFX/Weapons & Guns")).toEqual({ displayName: "laser blast 02", folder: "Weapons Guns", ucsCatId: null });
    expect(guessNames("doorOpenHeavy.wav", "")).toMatchObject({ displayName: "door Open Heavy" });
  });
});

const meta: PackagerMeta = { title: "Menu UI Kit", creator: "Jane Doe Audio", licenseType: "royalty_free_unlimited", licenseNotes: "" };

async function rowsFor(wavs: { name: string; dir?: string; data: Uint8Array }[]) {
  const blobs = new Map<string, Blob>();
  const rows: PackagerRow[] = [];
  for (const [i, w] of wavs.entries()) {
    const src = { id: `s${i}`, name: w.name, dir: w.dir ?? "", blob: toBlob(w.data) };
    const res = await probeSource(src, i);
    if ("error" in res) throw new Error(res.error);
    blobs.set(src.id, src.blob);
    rows.push(res.row);
  }
  return { rows, read: async (id: string) => new Uint8Array(await blobs.get(id)!.arrayBuffer()) };
}

describe("probeSource + validatePackager", () => {
  it("reads loop points from the smpl chunk and marks the file loopable", async () => {
    const loop = makeWav({ frames: 8000, sampleRateHz: 8000, bitDepth: 16, channels: 2, loop: { start: 100, endInclusive: 7999 } });
    const { rows } = await rowsFor([{ name: "AMBForest_Birds.wav", dir: "Ambience", data: loop }]);
    expect(rows[0]).toMatchObject({ displayName: "Birds", folder: "Ambience", ucsCatId: "AMBForest", loopable: true, loopStartSample: 100, loopEndSample: 8000, channels: 2 });
  });

  it("rejects files that aren't WAVs", async () => {
    expect(await probeSource({ id: "x", name: "fake.wav", dir: "", blob: toBlob(enc.encode("RIFF but not really".padEnd(80, "."))) }, 0)).toEqual({ error: "Not a readable PCM or float WAV." });
  });

  it("flags bad rows with the pack-import rules, and pack-level problems", async () => {
    const wav = makeWav({ frames: 800, sampleRateHz: 8000, bitDepth: 16, channels: 1 });
    const { rows } = await rowsFor([{ name: "a.wav", data: wav }, { name: "b.wav", data: wav }]);
    expect(validatePackager(meta, rows, ["wav"])).toEqual([]);
    rows[1] = { ...rows[1]!, ucsCatId: "ui click", folder: "../etc" };
    const issues = validatePackager({ ...meta, licenseType: "custom", title: "" }, rows, []);
    expect(issues).toEqual(
      expect.arrayContaining([
        expect.objectContaining({ id: "", field: "title" }),
        expect.objectContaining({ id: "", field: "license" }),
        expect.objectContaining({ id: "", field: "targets" }),
        expect.objectContaining({ id: rows[1]!.id, field: "ucsCatId" }),
        expect.objectContaining({ id: rows[1]!.id, field: "folder" }),
      ]),
    );
    expect(issues.some((i) => i.id === rows[0]!.id)).toBe(false);
  });
});

describe("buildPackagerZip", () => {
  it("builds several layouts in one zip with the shared generators, per-layout checksums, and an import sheet AUXDROP accepts", async () => {
    const loop = makeWav({ frames: 8000, sampleRateHz: 8000, bitDepth: 16, channels: 1, loop: { start: 0, endInclusive: 3999 } });
    const hit = makeWav({ frames: 800, sampleRateHz: 8000, bitDepth: 16, channels: 1 });
    const { rows, read } = await rowsFor([
      { name: "UIClick_Confirm.wav", dir: "UI", data: hit },
      { name: "menu loop.wav", dir: "Music", data: loop },
    ]);
    const out = buildPackagerZip(meta, rows, ["godot", "unity"], "https://auxdrop.com", read);
    expect(out.fileName).toBe("MenuUIKit_Unity-Godot.zip");
    const files = readStoredZip(await collect(out.stream));
    const paths = [...files.keys()];

    // Unity layout: a .unitypackage whose WAVs keep their UCS names, and the import sheet uses those names.
    expect(paths).toContain("MenuUIKit_Unity/MenuUIKit.unitypackage");
    const unityTar = readTar(gunzipSync(files.get("MenuUIKit_Unity/MenuUIKit.unitypackage")!));
    const pathnames = [...unityTar].filter(([n]) => n.endsWith("/pathname")).map(([, d]) => dec.decode(d));
    expect(pathnames).toContain("Assets/AUXDROP/MenuUIKit/UI/UIClick_Confirm_JANEDOEAUDIO_MenuUiKit.wav");
    expect(dec.decode(files.get("MenuUIKit_Unity/metadata/auxdrop-pack-import.csv"))).toContain("UIClick_Confirm_JANEDOEAUDIO_MenuUiKit.wav");
    // Godot loop points come from the smpl chunk.
    const godotImport = paths.find((p) => p.startsWith("MenuUIKit_Godot/") && p.endsWith("MenuLoop.wav.import"))!;
    expect(dec.decode(files.get(godotImport))).toContain("edit/loop_end=4000");

    // Each layout's SHA256SUMS.txt covers only its own folder, and the hashes are right.
    for (const root of ["MenuUIKit_Unity", "MenuUIKit_Godot"]) {
      const sums = dec.decode(files.get(`${root}/SHA256SUMS.txt`)).trim().split("\n");
      expect(sums.length).toBe(paths.filter((p) => p.startsWith(`${root}/`) && !p.endsWith("SHA256SUMS.txt")).length);
      for (const line of sums) {
        const [hash, rel] = line.split("  ");
        expect(createHash("sha256").update(files.get(`${root}/${rel}`)!).digest("hex")).toBe(hash);
      }
    }

    // README / LICENSE point at the tool, not a pack page, and make no "confirmed" or tested claims.
    const readme = dec.decode(files.get("MenuUIKit_Unity/README.txt"));
    expect(readme).toContain("by Jane Doe Audio · packaged with the free AUXDROP Engine Packager: https://auxdrop.com/tools/engine-packager");
    expect(readme).not.toContain("/packs/");
    expect(readme).not.toContain("tested this pack");
    const license = dec.decode(files.get("MenuUIKit_Unity/LICENSE.txt"));
    expect(license).toContain("by Jane Doe Audio");
    expect(license).not.toContain("confirmed");
    const manifest = JSON.parse(dec.decode(files.get("MenuUIKit_Unity/metadata/manifest.json")));
    expect(manifest.pack.url).toBeUndefined();
    expect(manifest.packagedWith).toBe("https://auxdrop.com/tools/engine-packager");

    // The import sheet matches the uploaded WAV names and passes the pack metadata import.
    const sheet = dec.decode(files.get(`MenuUIKit_Unity/${IMPORT_SHEET}`));
    const wavNames = pathnames.filter((p) => p.endsWith(".wav")).map((p) => p.split("/").pop()!);
    const parsed = parseMetadataFile(sheet, "sheet.csv");
    expect(parsed.ok).toBe(true);
    if (!parsed.ok) return;
    const res = validateMetadataRows(parsed.rows, wavNames.map((n, i) => ({ id: `id${i}`, originalName: n })));
    expect(res.ok).toBe(true);
    if (res.ok) expect(res.patches.find((p) => p.ucs_cat_id === "UIClick")).toMatchObject({ folder: "UI", loopable: false, display_name: "Confirm" });
  });

  it("is deterministic: the same files and names give the same zip", async () => {
    const hit = makeWav({ frames: 800, sampleRateHz: 8000, bitDepth: 16, channels: 1 });
    const { rows, read } = await rowsFor([{ name: "hit.wav", data: hit }]);
    const a = await collect(buildPackagerZip(meta, rows, ["unity"], "https://auxdrop.com", read).stream);
    const b = await collect(buildPackagerZip(meta, rows, ["unity"], "https://auxdrop.com", read).stream);
    expect(a).toEqual(b);
  });
});

describe("packager SEO", () => {
  it("publishes a free WebApplication and the on-page FAQ, without engine-compatibility claims", () => {
    const [app, faq] = packagerJsonLd();
    expect(app).toMatchObject({ "@type": "WebApplication", isAccessibleForFree: true, offers: { price: "0" } });
    expect((faq!.mainEntity as unknown[]).length).toBe(PACKAGER_FAQ.length);
    const all = JSON.stringify(packagerJsonLd()).toLowerCase();
    expect(all).not.toMatch(/compatible|engine-ready/);
  });
});
