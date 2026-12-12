// @vitest-environment node
/** Native engine project files: .unitypackage structure, Unreal stubs, FMOD and Wwise XML. */
import { gunzipSync } from "node:zlib";
import { createHash } from "node:crypto";
import { describe, expect, it } from "vitest";
import { makeWav } from "@/lib/validation/wav";
import { buildLayout, placeFiles, variationGroups, PACKAGE_TARGETS, type LayoutFile, type LayoutPack } from "@/lib/packaging/layouts";
import { layoutZipEntries } from "@/lib/packaging/entries";
import { gzipChunks, readTar, tarHeader } from "@/lib/packaging/tar";
import { Sha256 } from "@/lib/packaging/sha256";
import { AUDIO_LIBRARY_SCRIPT_GUID, unityImportRule } from "@/lib/packaging/unity";
import { readStoredZip, zipStream } from "@/lib/packaging/zip";
import { parseXml, walk, type XmlElement } from "../helpers/xml";

const PACK: LayoutPack = {
  id: "00000000-0000-4000-8c00-0000000000bb",
  slug: "blade-kit",
  title: "Blade & Foley Kit",
  creatorUsername: "foleyform",
  licenseType: "royalty_free_unlimited",
  licenseNotes: "",
  deliverables: [],
  order: { licenseKey: "key-123", buyerName: "Tiny <Studio>", paidAt: "2026-12-11T00:00:00Z" },
  siteUrl: "https://auxdrop.com",
};

const file = (id: string, extra: Partial<LayoutFile> = {}): LayoutFile => ({
  id,
  displayName: "Confirm beep",
  folder: "UI",
  ucsCatId: null,
  durationSeconds: 0.5,
  sampleRateHz: 48000,
  bitDepth: 16,
  channels: 1,
  loopable: false,
  loopStartSample: null,
  loopEndSample: null,
  fileSizeBytes: 1000,
  sortOrder: 0,
  ...extra,
});

const FILES: LayoutFile[] = [
  file("f1"),
  file("f2", { displayName: "Sword clash 01", folder: "Combat", sortOrder: 1 }),
  file("f3", { displayName: "Sword clash 02", folder: "Combat", sortOrder: 2 }),
  file("f4", { displayName: "Sword clash 03", folder: "Combat", sortOrder: 3, tags: ["metal", "it's sharp"] }),
  file("f5", { displayName: "Forest night loop 01", folder: "Ambience", loopable: true, loopStartSample: 4800, loopEndSample: 24000, durationSeconds: 0.5, sortOrder: 4 }),
  file("f6", { displayName: "Theme 'combat' & <bass>", folder: "Music", durationSeconds: 12, sortOrder: 5, bpm: 120 }),
];

const WAV = new Map(FILES.map((f, i) => [f.id, makeWav({ sampleRateHz: 48000, bitDepth: 16, channels: 1, frames: 24000 + i })]));
const read = async (id: string) => WAV.get(id)!;

async function collect(stream: ReadableStream<Uint8Array>): Promise<Uint8Array> {
  const parts: Uint8Array[] = [];
  const r = stream.getReader();
  for (;;) {
    const { done, value } = await r.read();
    if (done) break;
    parts.push(value);
  }
  return Buffer.concat(parts);
}

async function zipOf(target: (typeof PACKAGE_TARGETS)[number], pack = PACK) {
  const layout = buildLayout(target, pack, FILES);
  const bytes = await collect(zipStream(layoutZipEntries(layout.entries, read), { checksumsPath: `${layout.root}/SHA256SUMS.txt` }));
  return { layout, bytes, zip: readStoredZip(bytes) };
}

const text = (b: Uint8Array) => new TextDecoder().decode(b);
const sha = (b: Uint8Array) => createHash("sha256").update(b).digest("hex");

describe("incremental SHA-256", () => {
  it("matches node:crypto for any chunking, including block edges and empty input", () => {
    const data = new Uint8Array(1000).map((_, i) => (i * 31 + 7) & 0xff);
    for (const n of [0, 1, 55, 56, 63, 64, 65, 119, 120, 1000]) {
      const want = createHash("sha256").update(data.subarray(0, n)).digest("hex");
      expect(new Sha256().update(data.subarray(0, n)).digestHex()).toBe(want);
      const h = new Sha256();
      for (let at = 0; at < n; at += 13) h.update(data.subarray(at, Math.min(n, at + 13)));
      expect(h.digestHex()).toBe(want);
    }
  });
});

describe("variation groups", () => {
  it("groups numbered one-shots in a folder; loops and unnumbered files stay single", () => {
    const groups = variationGroups(placeFiles(PACK, FILES));
    expect(groups.map((g) => [g.name, g.items.length, g.loop])).toEqual([
      ["ConfirmBeep", 1, false],
      ["SwordClash", 3, false],
      ["ForestNightLoop01", 1, true],
      ["ThemeCombatBass", 1, false],
    ]);
  });
});

describe("Unity .unitypackage", () => {
  it("is a gzipped ustar of GUID folders with asset, asset.meta, and pathname; WAVs are byte-identical", async () => {
    const { layout, zip } = await zipOf("unity");
    const pkgPath = `${layout.root}/BladeFoleyKit.unitypackage`;
    const pkg = zip.get(pkgPath)!;
    expect([pkg[0], pkg[1], pkg[2]]).toEqual([0x1f, 0x8b, 8]); // gzip, deflate
    expect(pkg[9]).toBe(3); // OS byte pinned
    const tar = gunzipSync(pkg);
    expect(tar.length % 512).toBe(0);
    const members = readTar(tar);
    const byGuid = new Map<string, Map<string, Uint8Array>>();
    for (const [name, data] of members) {
      const m = /^([0-9a-f]{32})\/(asset|asset\.meta|pathname)$/.exec(name);
      expect(m, name).toBeTruthy();
      if (!byGuid.has(m![1]!)) byGuid.set(m![1]!, new Map());
      byGuid.get(m![1]!)!.set(m![2]!, data);
    }
    const pathnames = new Set<string>();
    const guidByPath = new Map<string, string>();
    for (const [guid, parts] of byGuid) {
      expect(parts.has("asset.meta") && parts.has("pathname"), guid).toBe(true);
      const meta = text(parts.get("asset.meta")!);
      expect(meta).toContain(`guid: ${guid}`);
      const pathname = text(parts.get("pathname")!);
      expect(pathname === "Assets/AUXDROP" || pathname.startsWith("Assets/AUXDROP/")).toBe(true);
      expect(pathnames.has(pathname)).toBe(false);
      pathnames.add(pathname);
      guidByPath.set(pathname, guid);
      if (/folderAsset: yes/.test(meta)) expect(parts.has("asset")).toBe(false);
      else expect(parts.has("asset")).toBe(true);
    }
    // GUIDs are unique (one folder each) and every WAV arrived intact.
    expect(byGuid.size).toBe(pathnames.size);
    const wavPaths = [...pathnames].filter((p) => p.endsWith(".wav"));
    expect(wavPaths).toHaveLength(FILES.length);
    const placed = placeFiles(PACK, FILES);
    for (const p of placed) {
      const path = ["Assets/AUXDROP/BladeFoleyKit", p.folder, `${p.base}.wav`].filter(Boolean).join("/");
      const data = byGuid.get(guidByPath.get(path)!)!.get("asset")!;
      expect(sha(data), path).toBe(sha(WAV.get(p.file.id)!));
    }
    for (const folder of ["Assets/AUXDROP", "Assets/AUXDROP/Scripts", "Assets/AUXDROP/BladeFoleyKit", "Assets/AUXDROP/BladeFoleyKit/Combat"]) expect(pathnames.has(folder), folder).toBe(true);
  });

  it("AudioImporter settings follow the loadType rules", async () => {
    expect(unityImportRule({ loopable: false, durationSeconds: 0.4 })).toMatchObject({ loadType: 0, compressionFormat: 2 });
    expect(unityImportRule({ loopable: true, durationSeconds: 2 })).toMatchObject({ loadType: 2, compressionFormat: 1, quality: 0.7 });
    expect(unityImportRule({ loopable: false, durationSeconds: 12 })).toMatchObject({ loadType: 2, compressionFormat: 1 });
    const items = (buildLayout("unity", PACK, FILES).entries.find((e) => "unityPackage" in e) as { unityPackage: { pathname: string; meta: string }[] }).unityPackage;
    const meta = (end: string) => items.find((i) => i.pathname.endsWith(end))!.meta;
    expect(meta("ForestNightLoop01.wav")).toMatch(/loadType: 2[\s\S]*compressionFormat: 1[\s\S]*quality: 0.7/);
    expect(meta("SwordClash01.wav")).toMatch(/loadType: 0[\s\S]*compressionFormat: 2/);
    expect(meta("ThemeCombatBass.wav")).toMatch(/loadType: 2/);
  });

  it("the AudioLibrary asset references every clip GUID and the shared script; the script GUID is the same for every pack", () => {
    const items = (buildLayout("unity", PACK, FILES).entries.find((e) => "unityPackage" in e) as { unityPackage: { guid: string; pathname: string; asset?: { text?: string } }[] }).unityPackage;
    const lib = items.find((i) => i.pathname.endsWith("BladeFoleyKit_AudioLibrary.asset"))!;
    const yaml = lib.asset!.text!;
    expect(yaml.startsWith("%YAML 1.1\n%TAG !u! tag:unity3d.com,2011:\n--- !u!114 &11400000\n")).toBe(true);
    expect(yaml).toContain(`m_Script: {fileID: 11500000, guid: ${AUDIO_LIBRARY_SCRIPT_GUID}, type: 3}`);
    for (const w of items.filter((i) => i.pathname.endsWith(".wav"))) expect(yaml).toContain(`{fileID: 8300000, guid: ${w.guid}, type: 3}`);
    expect(yaml).toContain("  - id: 'SwordClash'\n");
    expect(yaml).toContain("    pitchVariation: 0.08\n");
    expect(yaml).toContain("    - 'it''s sharp'\n");
    expect(yaml).toMatch(/id: 'ForestNightLoop01'[\s\S]*?loop: 1[\s\S]*?loopStartSeconds: 0.1\n    loopEndSeconds: 0.5\n/);
    const script = items.find((i) => i.pathname === "Assets/AUXDROP/Scripts/AudioLibrary.cs")!;
    expect(script.guid).toBe(AUDIO_LIBRARY_SCRIPT_GUID);
    expect(script.asset!.text).toContain("public class AudioLibrary : ScriptableObject");
    const other = (buildLayout("unity", { ...PACK, id: "00000000-0000-4000-8c00-0000000000cc" }, FILES).entries.find((e) => "unityPackage" in e) as { unityPackage: { guid: string; pathname: string }[] }).unityPackage;
    expect(other.find((i) => i.pathname === script.pathname)!.guid).toBe(script.guid);
    expect(other.find((i) => i.pathname.endsWith("SwordClash01.wav"))!.guid).not.toBe(items.find((i) => i.pathname.endsWith("SwordClash01.wav"))!.guid);
  });

  it("downloads are byte-identical and SHA256SUMS covers the package", async () => {
    const a = await zipOf("unity");
    const b = await zipOf("unity");
    expect(sha(a.bytes)).toBe(sha(b.bytes));
    const sums = text(a.zip.get(`${a.layout.root}/SHA256SUMS.txt`)!);
    const pkg = a.zip.get(`${a.layout.root}/BladeFoleyKit.unitypackage`)!;
    expect(sums).toContain(`${sha(pkg)}  BladeFoleyKit.unitypackage`);
  });

  it("the stored-block gzip round-trips through zlib, across 64 KB block edges and when empty", async () => {
    const gz = async (parts: Uint8Array[]) => {
      async function* src() {
        yield* parts;
      }
      const out: Uint8Array[] = [];
      for await (const c of gzipChunks(src())) out.push(c);
      return Buffer.concat(out);
    };
    const big = new Uint8Array(200_000).map((_, i) => (i * 7919) & 0xff);
    expect(Buffer.compare(gunzipSync(await gz([big.subarray(0, 70_000), new Uint8Array(), big.subarray(70_000)])), Buffer.from(big))).toBe(0);
    expect(gunzipSync(await gz([])).length).toBe(0);
  });

  it("tar headers reject long or unsafe names", () => {
    expect(() => tarHeader("a".repeat(101), 0, 0)).toThrow();
    expect(() => tarHeader("../x", 0, 0)).toThrow();
    expect(() => tarHeader("/x", 0, 0)).toThrow();
  });
});

describe("Unreal SoundCue stubs and data tables", () => {
  it("builds a Random + ±8% Modulator for variations and a Looping node for loops; tables have unique row names", () => {
    const { root, entries } = buildLayout("unreal", PACK, FILES);
    const json = (p: string) => JSON.parse((entries.find((e) => e.path === `${root}/${p}`) as { text: string }).text);
    const clash = json("Content/Audio/BladeFoleyKit/SoundCues/SC_SwordClash.json");
    expect(clash.Nodes.filter((n: { Type: string }) => n.Type === "SoundNodeWavePlayer")).toHaveLength(3);
    expect(clash.Nodes.find((n: { Type: string }) => n.Type === "SoundNodeModulator").Properties).toMatchObject({ PitchMin: 0.92, PitchMax: 1.08 });
    expect(clash.Nodes.at(-1)).toMatchObject({ Type: "SoundCueOutput", Inputs: ["Modulator_0"] });
    const loop = json("Content/Audio/BladeFoleyKit/SoundCues/SC_ForestNightLoop01.json");
    expect(loop.Nodes.map((n: { Type: string }) => n.Type)).toEqual(["SoundNodeWavePlayer", "SoundNodeLooping", "SoundCueOutput"]);
    // Every node input points at a node in the same stub.
    for (const stub of [clash, loop]) {
      const ids = new Set(stub.Nodes.map((n: { Id: string }) => n.Id));
      for (const n of stub.Nodes) for (const i of n.Inputs ?? []) expect(ids.has(i)).toBe(true);
    }
    const cues = json("Content/Audio/BladeFoleyKit/Data/DT_BladeFoleyKit_SoundCues.json");
    expect(new Set(cues.map((r: { Name: string }) => r.Name)).size).toBe(cues.length);
    expect(cues.find((r: { Name: string }) => r.Name === "SC_ForestNightLoop01")).toMatchObject({ bLooping: true, LoopStartSeconds: 0.1, LoopEndSeconds: 0.5 });
    const att = json("Content/Audio/BladeFoleyKit/Data/DT_BladeFoleyKit_Attenuation.json");
    for (const r of cues) expect(att.some((a: { Name: string }) => a.Name === r.Attenuation)).toBe(true);
    expect(entries.some((e) => e.path === `${root}/Source/AuxdropSoundRows.h`)).toBe(true);
  });
});

function xmlFiles(target: "fmod" | "wwise") {
  const { root, entries } = buildLayout(target, PACK, FILES);
  return entries.filter((e): e is { path: string; text: string } => "text" in e && /\.(xml|fspro|wwu|wproj)$/.test(e.path)).map((e) => ({ path: e.path.slice(root.length + 1), text: e.text, doc: parseXml(e.text) }));
}

describe("FMOD Studio project", () => {
  it("every file is well-formed XML, object ids are unique GUIDs, and every relationship resolves", () => {
    const files = xmlFiles("fmod");
    expect(files.map((f) => f.path)).toEqual(expect.arrayContaining(["BladeFoleyKit.fspro", "Metadata/Workspace.xml", "Metadata/Mixer.xml"]));
    const ids = new Map<string, string>();
    const dests: string[] = [];
    for (const f of files) {
      expect(f.doc.name).toBe("objects");
      expect(f.doc.attrs.serializationModel).toMatch(/^Studio\.\d\d\.\d\d\.\d\d$/);
      walk(f.doc, (e) => {
        if (e.name === "object") {
          expect(e.attrs.id).toMatch(/^\{[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}\}$/);
          expect(ids.has(e.attrs.id!), `duplicate ${e.attrs.id}`).toBe(false);
          ids.set(e.attrs.id!, e.attrs.class!);
        }
        if (e.name === "destination") dests.push(e.text);
      });
      // Per-object files are named after their object.
      const m = /^Metadata\/\w+\/(\{.+\})\.xml$/.exec(f.path);
      if (m) expect(f.doc.children[0]!.attrs.id).toBe(m[1]);
    }
    for (const d of dests) expect(ids.has(d), `dangling ${d}`).toBe(true);
    const classes = [...ids.values()];
    expect(classes.filter((c) => c === "Event")).toHaveLength(4);
    expect(classes.filter((c) => c === "AudioFile")).toHaveLength(FILES.length);
    expect(classes.filter((c) => c === "MultiSound")).toHaveLength(1);
    expect(classes.filter((c) => c === "LoopRegion")).toHaveLength(1);
    expect(classes.filter((c) => c === "ParameterPreset")).toHaveLength(2);
  });

  it("loop regions sit on the file's loop points and variations randomize pitch", () => {
    const files = xmlFiles("fmod");
    const objects: XmlElement[] = [];
    for (const f of files) walk(f.doc, (e) => e.name === "object" && objects.push(e));
    const prop = (o: XmlElement, n: string) => o.children.find((c) => c.name === "property" && c.attrs.name === n)?.children[0]?.text;
    const region = objects.find((o) => o.attrs.class === "LoopRegion")!;
    expect(prop(region, "position")).toBe("0.1");
    expect(prop(region, "length")).toBe("0.4");
    const rnd = objects.find((o) => o.attrs.class === "RandomizerModulator")!;
    expect(prop(rnd, "nameOfPropertyBeingModulated")).toBe("pitch");
    const asset = objects.find((o) => o.attrs.class === "AudioFile" && prop(o, "assetPath")!.endsWith("ThemeCombatBass.wav"))!;
    expect(prop(asset, "assetPath")).toBe("BladeFoleyKit/Music/ThemeCombatBass.wav");
  });
});

describe("Wwise project", () => {
  it("every work unit is well-formed, IDs are unique GUIDs, and every ObjectRef resolves by ID and name", () => {
    const files = xmlFiles("wwise");
    expect(files.map((f) => f.path).sort()).toEqual(
      ["Actor-Mixer Hierarchy/BladeFoleyKit.wwu", "BladeFoleyKit.wproj", "Conversion Settings/Default Work Unit.wwu", "Events/BladeFoleyKit.wwu", "Master-Mixer Hierarchy/Default Work Unit.wwu", "SoundBanks/BladeFoleyKit.wwu"].sort(),
    );
    const defined = new Map<string, string>();
    const shortIds = new Set<string>();
    const refs: { id: string; name: string; wu: string }[] = [];
    const wus = new Set<string>();
    for (const f of files) {
      expect(f.doc.name).toBe("WwiseDocument");
      wus.add(f.doc.attrs.ID!);
      walk(f.doc, (e) => {
        if (e.name === "ObjectRef") refs.push({ id: e.attrs.ID!, name: e.attrs.Name!, wu: e.attrs.WorkUnitID! });
        else if (e.attrs.ID && e.name !== "WwiseDocument" && e.name !== "ActiveSource" && e.name !== "MediaID" && !(e.name === "WorkUnit" && e.attrs.ID === f.doc.attrs.ID) && e.name !== "Project") {
          expect(e.attrs.ID).toMatch(/^\{[0-9A-F]{8}-[0-9A-F]{4}-4[0-9A-F]{3}-[89AB][0-9A-F]{3}-[0-9A-F]{12}\}$/);
          expect(defined.has(e.attrs.ID), `duplicate ${e.attrs.ID}`).toBe(false);
          defined.set(e.attrs.ID, e.attrs.Name ?? "");
        }
        if (e.attrs.ShortID) {
          expect(shortIds.has(e.attrs.ShortID)).toBe(false);
          shortIds.add(e.attrs.ShortID);
        }
      });
    }
    expect(refs.length).toBeGreaterThan(0);
    for (const r of refs) {
      expect(defined.get(r.id), `dangling ${r.name}`).toBe(r.name);
      expect(wus.has(r.wu)).toBe(true);
    }
  });

  it("numbered one-shots become a Random Container with a ±8% pitch randomizer; loops get looping and a Stop event", () => {
    const files = xmlFiles("wwise");
    const amh = files.find((f) => f.path.startsWith("Actor-Mixer"))!.doc;
    const containers: XmlElement[] = [];
    walk(amh, (e) => e.name === "RandomSequenceContainer" && containers.push(e));
    expect(containers.map((c) => c.attrs.Name)).toEqual(["SwordClash"]);
    const sounds: XmlElement[] = [];
    walk(containers[0]!, (e) => e.name === "Sound" && sounds.push(e));
    expect(sounds).toHaveLength(3);
    const props: Record<string, string> = {};
    walk(containers[0]!, (e) => e.name === "Property" && e.attrs.Value && (props[e.attrs.Name!] = e.attrs.Value));
    expect(props).toMatchObject({ RandomOrSequence: "1", Max: "133", Min: "-133", Enabled: "True" });
    expect(files.find((f) => f.path.startsWith("Actor-Mixer"))!.text).toMatch(/<Sound Name="ForestNightLoop01"[\s\S]*?IsLoopingEnabled" Type="bool" Value="True"/);
    const events: string[] = [];
    walk(files.find((f) => f.path.startsWith("Events/"))!.doc, (e) => e.name === "Event" && events.push(e.attrs.Name!));
    expect(events).toEqual(["Play_ConfirmBeep", "Play_SwordClash", "Play_ForestNightLoop01", "Stop_ForestNightLoop01", "Play_ThemeCombatBass"]);
    // Names with XML specials are escaped, and the AudioFile path is relative to Originals/SFX.
    expect(files.find((f) => f.path.startsWith("Actor-Mixer"))!.text).toContain("<AudioFile>BladeFoleyKit\\Music\\ThemeCombatBass.wav</AudioFile>");
  });
});

describe("honesty", () => {
  it("generated files never claim engine compatibility or a creator test; READMEs say what wasn't tested", async () => {
    for (const t of PACKAGE_TARGETS) {
      const { root, entries } = buildLayout(t, PACK, FILES);
      for (const e of entries) {
        if (!("text" in e)) continue;
        expect(e.text, e.path).not.toMatch(/creator[- ]tested|compatible|engine[- ]ready/i);
      }
      const readme = (entries.find((e) => e.path === `${root}/README.txt`) as { text: string }).text;
      expect(readme).toContain("The creator hasn't listed an engine they tested this pack in.");
      if (t !== "wav") expect(readme).toMatch(/has not been|have not been|none of it has been run/);
    }
  });
});
