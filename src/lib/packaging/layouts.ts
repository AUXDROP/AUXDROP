/**
 * Engine folder layouts built from a pack's hosted WAVs at download time.
 * Each layout is the creator's files in the folder structure an engine or
 * middleware expects, plus generated import settings, a UCS metadata sheet,
 * and a manifest with loop points. These are AUXDROP-generated starting
 * points, not "Creator-tested" claims: only pack_deliverables rows (the
 * creator's own test, with version and date) produce engine labels.
 */
import { md5Hex } from "./md5";
import { LICENSE_LABELS, type LicenseType, type PackDeliverable, type PackFile } from "../types";
import { deliverableLabel } from "../validation/pack";

export const PACKAGE_TARGETS = ["wav", "unity", "unreal", "godot", "fmod", "wwise"] as const;
export type PackageTarget = (typeof PACKAGE_TARGETS)[number];

export const PACKAGE_LABELS: Record<PackageTarget, { label: string; hint: string }> = {
  wav: { label: "WAV folders", hint: "Clean folders, UCS names, metadata sheet" },
  unity: { label: "Unity layout", hint: "Assets/ folder with AudioImporter .meta files" },
  unreal: { label: "Unreal layout", hint: "Content/Audio/ folder + editor import script" },
  godot: { label: "Godot layout", hint: "res://audio/ folder with .import loop settings" },
  fmod: { label: "FMOD layout", hint: "Assets/ folder + FMOD Studio import script" },
  wwise: { label: "Wwise layout", hint: "Originals/SFX/ folder + tab-delimited import sheet" },
};

export interface LayoutPack {
  id: string;
  slug: string;
  title: string;
  creatorUsername: string;
  licenseType: LicenseType;
  licenseNotes: string;
  deliverables: PackDeliverable[];
  /** Present for a buyer's order. */
  order: { licenseKey: string; buyerName: string; paidAt: string | null } | null;
  siteUrl: string;
  /**
   * Set when the free Engine Packager (/tools/engine-packager) built this from
   * the visitor's own files: there is no AUXDROP pack page, so the README and
   * manifest link to the tool instead, and `creatorUsername` is a free-text name.
   */
  packager?: { url: string };
}

export type LayoutFile = Pick<
  PackFile,
  | "id"
  | "displayName"
  | "folder"
  | "ucsCatId"
  | "durationSeconds"
  | "sampleRateHz"
  | "bitDepth"
  | "channels"
  | "loopable"
  | "loopStartSample"
  | "loopEndSample"
  | "fileSizeBytes"
  | "sortOrder"
  | "bpm"
  | "musicalKey"
  | "tags"
>;

export type LayoutEntry = { path: string; text: string } | { path: string; fileId: string };

/** "laser blast (heavy) 02" -> "LaserBlastHeavy02" */
export function pascalName(s: string): string {
  const words = s
    .normalize("NFKD")
    .replace(/[^\x20-\x7e]/g, "")
    .split(/[^A-Za-z0-9]+/)
    .filter(Boolean);
  const out = words.map((w) => w[0]!.toUpperCase() + w.slice(1)).join("");
  return out.slice(0, 60) || "Sound";
}

const folderName = (s: string) => (s.trim() ? pascalName(s) : "");

/**
 * UCS-style name: CatID_FXName_CreatorID_SourceID, or FXName alone when the
 * creator didn't give a UCS category.
 */
export function ucsFileBase(f: Pick<LayoutFile, "displayName" | "ucsCatId">, creatorId: string, sourceId: string): string {
  const fx = pascalName(f.displayName);
  return f.ucsCatId ? `${f.ucsCatId}_${fx}_${creatorId}_${sourceId}` : fx;
}

/** Deterministic 32-hex GUID (Unity .meta) so re-downloads import as the same assets. */
export function stableGuid(...parts: string[]): string {
  return md5Hex(parts.join("|"));
}

/** "@handle" for an AUXDROP pack, the plain name for a packager build. */
const byline = (pack: LayoutPack) => (pack.packager ? pack.creatorUsername : `@${pack.creatorUsername}`);
const packUrl = (pack: LayoutPack) => (pack.packager ? undefined : `${pack.siteUrl}/packs/${pack.slug}`);

interface Placed {
  file: LayoutFile;
  folder: string;
  base: string;
}

/** Assigns folders and unique file names (a numeric suffix resolves clashes). */
export function placeFiles(pack: Pick<LayoutPack, "creatorUsername" | "slug">, files: LayoutFile[]): Placed[] {
  const creatorId = pascalName(pack.creatorUsername).slice(0, 16).toUpperCase();
  const sourceId = pascalName(pack.slug).slice(0, 24);
  const seen = new Map<string, number>();
  return [...files]
    .sort((a, b) => a.sortOrder - b.sortOrder || a.displayName.localeCompare(b.displayName))
    .map((file) => {
      const folder = folderName(file.folder);
      let base = ucsFileBase(file, creatorId, sourceId);
      const key = `${folder}/${base}`.toLowerCase();
      const n = (seen.get(key) ?? 0) + 1;
      seen.set(key, n);
      if (n > 1) base = `${base}_${String(n).padStart(2, "0")}`;
      return { file, folder, base };
    });
}

const join = (...p: string[]) => p.filter(Boolean).join("/");
const secs = (f: LayoutFile, samples: number | null) => (samples === null ? null : Number((samples / f.sampleRateHz).toFixed(6)));

function csvCell(v: string | number | boolean | null): string {
  const s = v === null ? "" : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function ucsSheet(pack: LayoutPack, placed: Placed[], pathFor: (p: Placed) => string): string {
  const head = ["Filename", "Path", "CatID", "FXName", "CreatorID", "SourceID", "Loop", "LoopStartSample", "LoopEndSample", "DurationSec", "SampleRate", "BitDepth", "Channels", "BPM", "Key", "Keywords"];
  const creatorId = pascalName(pack.creatorUsername).slice(0, 16).toUpperCase();
  const sourceId = pascalName(pack.slug).slice(0, 24);
  const rows = placed.map((p) =>
    [
      `${p.base}.wav`,
      pathFor(p),
      p.file.ucsCatId,
      p.file.displayName,
      creatorId,
      sourceId,
      p.file.loopable,
      p.file.loopable ? (p.file.loopStartSample ?? 0) : null,
      p.file.loopable ? (p.file.loopEndSample ?? null) : null,
      Number(p.file.durationSeconds.toFixed(3)),
      p.file.sampleRateHz,
      p.file.bitDepth,
      p.file.channels,
      p.file.bpm ?? null,
      p.file.musicalKey ?? null,
      (p.file.tags ?? []).join(", ") || null,
    ]
      .map(csvCell)
      .join(","),
  );
  return [head.join(","), ...rows].join("\r\n") + "\r\n";
}

function manifest(pack: LayoutPack, target: PackageTarget, placed: Placed[], pathFor: (p: Placed) => string): string {
  return JSON.stringify(
    {
      generator: "AUXDROP engine layouts v1",
      target,
      pack: { title: pack.title, slug: pack.slug, url: packUrl(pack), creator: pack.creatorUsername },
      packagedWith: pack.packager?.url,
      license: { type: pack.licenseType, label: LICENSE_LABELS[pack.licenseType].label, notes: pack.licenseNotes || undefined, key: pack.order?.licenseKey },
      creatorTested: pack.deliverables.map((d) => ({ label: deliverableLabel(d.target, d.engineVersion), testedOn: d.testedOn, includes: d.includes || undefined })),
      files: placed.map((p) => ({
        path: pathFor(p),
        name: p.file.displayName,
        ucsCatId: p.file.ucsCatId,
        durationSeconds: Number(p.file.durationSeconds.toFixed(3)),
        sampleRateHz: p.file.sampleRateHz,
        bitDepth: p.file.bitDepth,
        channels: p.file.channels,
        bpm: p.file.bpm ?? undefined,
        key: p.file.musicalKey ?? undefined,
        tags: p.file.tags?.length ? p.file.tags : undefined,
        loop: p.file.loopable
          ? {
              startSample: p.file.loopStartSample ?? 0,
              endSample: p.file.loopEndSample,
              startSeconds: secs(p.file, p.file.loopStartSample ?? 0),
              endSeconds: secs(p.file, p.file.loopEndSample),
            }
          : null,
      })),
    },
    null,
    2,
  );
}

const TARGET_NOTES: Record<PackageTarget, string[]> = {
  wav: ["Folders follow the pack's categories. File names follow UCS (CatID_FXName_CreatorID_SourceID) where the creator set a UCS category."],
  unity: [
    "Copy the Assets folder into your Unity project. The .meta files set AudioImporter options:",
    "  short one-shots: Decompress On Load, ADPCM; loops and files over 10 s: Streaming, Vorbis 70%.",
    "Unity does not read loop points from import settings; set AudioSource.loop for looping clips.",
  ],
  unreal: [
    "Copy Content/Audio into your project's Content folder, or run Scripts/auxdrop_unreal_import.py",
    "from the Unreal Editor (Tools > Execute Python Script) to import the WAVs and set Looping on loop files.",
    "AUXDROP_Sounds.csv lists every sound for a Data Table.",
  ],
  godot: ["Copy the audio folder into your Godot project. The .import files set loop mode and loop points (Godot 4 WAV importer)."],
  fmod: [
    "Copy Assets next to your FMOD Studio project, then run Scripts/auxdrop_fmod_import.js",
    "from FMOD Studio (Scripts > Reload, then Scripts > AUXDROP > Import pack) to add the files to the asset browser",
    "and create one event per sound (loop files get a looping sound).",
  ],
  wwise: [
    "Copy Originals into your Wwise project, then Project > Import Tab Delimited and pick AUXDROP_Wwise_Import.tsv.",
    "It creates one Sound SFX per file under the Default Work Unit; loop files are marked looping.",
  ],
};

function readme(pack: LayoutPack, target: PackageTarget, count: number): string {
  const tested = pack.deliverables.map((d) => `  - ${deliverableLabel(d.target, d.engineVersion)} (tested ${d.testedOn})`);
  return [
    `${pack.title}`,
    pack.packager ? `by ${byline(pack)} · packaged with the free AUXDROP Engine Packager: ${pack.packager.url}` : `by ${byline(pack)} · ${packUrl(pack)}`,
    "",
    `${PACKAGE_LABELS[target].label}: ${count} file${count === 1 ? "" : "s"}.`,
    ...TARGET_NOTES[target],
    "",
    "This layout and its import settings were generated by AUXDROP from the creator's WAV files.",
    "They are a starting point: check them in your engine version before you ship.",
    ...(pack.packager ? [] : [tested.length ? "The creator tested this pack in:" : "The creator hasn't listed an engine they tested this pack in.", ...tested]),
    "",
    "metadata/ucs.csv: one row per file (UCS fields, loop points, format).",
    "metadata/manifest.json: the same, plus the license.",
    "SHA256SUMS.txt: a SHA-256 checksum of every file. From this folder run `sha256sum -c SHA256SUMS.txt` (macOS: `shasum -a 256 -c SHA256SUMS.txt`).",
    "",
  ].join("\n");
}

function license(pack: LayoutPack): string {
  const l = LICENSE_LABELS[pack.licenseType];
  return [
    `LICENSE: ${pack.title} by ${byline(pack)}`,
    "",
    l.label,
    l.hint.replace(/ \(at least 10 characters\)\.$/, "."),
    pack.licenseNotes ? `\n${pack.licenseNotes}` : "",
    "",
    pack.order
      ? `Licensed to: ${pack.order.buyerName}\nLicense key: ${pack.order.licenseKey}${pack.order.paidAt ? `\nDate: ${pack.order.paidAt.slice(0, 10)}` : ""}`
      : "Creator's own copy.",
    "",
    ...(pack.packager ? [] : ["The creator confirmed they own or can license every sound in this pack.", ""]),
  ].join("\n");
}

function unityMeta(guid: string, f: LayoutFile): string {
  const long = f.loopable || f.durationSeconds > 10;
  return [
    "fileFormatVersion: 2",
    `guid: ${guid}`,
    "AudioImporter:",
    "  externalObjects: {}",
    "  serializedVersion: 7",
    "  defaultSettings:",
    "    serializedVersion: 2",
    `    loadType: ${long ? 2 : 0}`,
    "    sampleRateSetting: 0",
    `    sampleRateOverride: ${f.sampleRateHz}`,
    `    compressionFormat: ${long ? 1 : 2}`,
    `    quality: ${long ? 0.7 : 1}`,
    "    conversionMode: 0",
    `    preloadAudioData: ${long ? 0 : 1}`,
    "  platformSettingOverrides: {}",
    "  forceToMono: 0",
    "  normalize: 0",
    `  loadInBackground: ${long ? 1 : 0}`,
    "  ambisonic: 0",
    "  3D: 1",
    "  userData: ",
    "  assetBundleName: ",
    "  assetBundleVariant: ",
    "",
  ].join("\n");
}

const unityFolderMeta = (guid: string) =>
  ["fileFormatVersion: 2", `guid: ${guid}`, "folderAsset: yes", "DefaultImporter:", "  externalObjects: {}", "  userData: ", "  assetBundleName: ", "  assetBundleVariant: ", ""].join("\n");

function godotImport(resPath: string, f: LayoutFile): string {
  const loop = f.loopable;
  return [
    "[remap]",
    "",
    'importer="wav"',
    'type="AudioStreamWAV"',
    "",
    "[deps]",
    "",
    `source_file="${resPath}"`,
    "",
    "[params]",
    "",
    "force/8_bit=false",
    "force/mono=false",
    "force/max_rate=false",
    `force/max_rate_hz=${f.sampleRateHz}`,
    "edit/trim=false",
    "edit/normalize=false",
    `edit/loop_mode=${loop ? 2 : 0}`,
    `edit/loop_begin=${loop ? (f.loopStartSample ?? 0) : 0}`,
    `edit/loop_end=${loop ? (f.loopEndSample ?? -1) : -1}`,
    "compress/mode=0",
    "",
  ].join("\n");
}

function unrealScript(packFolder: string, placed: Placed[]): string {
  const rows = placed.map((p) => `    (${JSON.stringify(join(p.folder, `${p.base}.wav`))}, ${p.file.loopable ? "True" : "False"}),`);
  return `# AUXDROP: imports this pack into /Game/Audio/${packFolder} and sets Looping.
# Unreal Editor: Tools > Execute Python Script (Python Editor Script Plugin enabled).
import os
import unreal

PACK = ${JSON.stringify(packFolder)}
HERE = os.path.dirname(os.path.abspath(__file__))
SOURCE = os.path.join(HERE, "..", "Content", "Audio", PACK)
FILES = [
${rows.join("\n")}
]

tools = unreal.AssetToolsHelpers.get_asset_tools()
tasks = []
for rel, _loop in FILES:
    task = unreal.AssetImportTask()
    task.filename = os.path.normpath(os.path.join(SOURCE, rel))
    sub = os.path.dirname(rel)
    task.destination_path = "/Game/Audio/" + PACK + ("/" + sub if sub else "")
    task.automated = True
    task.replace_existing = True
    task.save = True
    tasks.append(task)
tools.import_asset_tasks(tasks)

for (rel, loop), task in zip(FILES, tasks):
    for path in task.imported_object_paths:
        asset = unreal.load_asset(path)
        if isinstance(asset, unreal.SoundWave):
            asset.set_editor_property("looping", loop)
            unreal.EditorAssetLibrary.save_loaded_asset(asset)
print("AUXDROP: imported %d sounds into /Game/Audio/%s" % (len(FILES), PACK))
`;
}

function fmodScript(packFolder: string, placed: Placed[]): string {
  const rows = placed.map((p) => `    { path: ${JSON.stringify(join(packFolder, p.folder, `${p.base}.wav`))}, name: ${JSON.stringify(p.base)}, folder: ${JSON.stringify(p.folder)}, loop: ${p.file.loopable}, length: ${Number(p.file.durationSeconds.toFixed(3))} },`);
  return `// AUXDROP: FMOD Studio script. Put this file in your project's Scripts folder,
// copy the Assets folder next to the .fspro file, then Scripts > Reload and
// Scripts > AUXDROP > Import pack.
studio.menu.addMenuItem({
  name: "AUXDROP\\\\Import ${packFolder.replace(/"/g, "")}",
  execute: function () {
    var root = studio.project.filePath.replace(/[^\\\\/]*$/, "") + "Assets/";
    var files = [
${rows.join("\n")}
    ];
    var folder = studio.project.create("EventFolder");
    folder.name = ${JSON.stringify(packFolder)};
    folder.folder = studio.project.workspace.masterEventFolder;
    files.forEach(function (f) {
      var asset = studio.project.importAudioFile(root + f.path);
      if (!asset) { console.log("AUXDROP: could not import " + f.path); return; }
      var event = studio.project.create("Event");
      event.name = f.name;
      event.folder = folder;
      var track = event.addGroupTrack();
      var sound = track.addSound(event.timeline, "SingleSound", 0, f.length);
      sound.audioFile = asset;
      if (f.loop) { sound.looping = true; }
    });
    console.log("AUXDROP: imported " + files.length + " sounds.");
  }
});
`;
}

function wwiseSheet(packFolder: string, placed: Placed[]): string {
  const rows = placed.map((p) =>
    [
      join("Originals", "SFX", packFolder, p.folder, `${p.base}.wav`).replace(/\//g, "\\"),
      `\\Actor-Mixer Hierarchy\\Default Work Unit\\<Actor-Mixer>${packFolder}${p.folder ? `\\<Virtual Folder>${p.folder}` : ""}\\<Sound SFX>${p.base}`,
      p.file.loopable ? "True" : "False",
      p.file.displayName.replace(/[\t\r\n]/g, " "),
    ].join("\t"),
  );
  return ["Audio File\tObject Path\t@IsLoopingEnabled\tNotes", ...rows].join("\r\n") + "\r\n";
}

/** The full file list for one target: { path, text } for generated files, { path, fileId } for WAVs. */
export function buildLayout(target: PackageTarget, pack: LayoutPack, files: LayoutFile[]): { root: string; entries: LayoutEntry[] } {
  const packFolder = pascalName(pack.title);
  const root = `${packFolder}_${target === "wav" ? "WAV" : PACKAGE_LABELS[target].label.split(" ")[0]}`;
  const placed = placeFiles(pack, files);
  const entries: LayoutEntry[] = [];
  const add = (path: string, v: { text: string } | { fileId: string }) => entries.push({ path: join(root, path), ...v });

  let pathFor: (p: Placed) => string;
  switch (target) {
    case "wav":
      pathFor = (p) => join(packFolder, p.folder, `${p.base}.wav`);
      break;
    case "unity":
      pathFor = (p) => join("Assets", "AUXDROP", packFolder, p.folder, `${p.base}.wav`);
      break;
    case "unreal":
      pathFor = (p) => join("Content", "Audio", packFolder, p.folder, `${p.base}.wav`);
      break;
    case "godot":
      pathFor = (p) => join("audio", pack.slug.replace(/-/g, "_"), p.folder.toLowerCase(), `${p.base}.wav`);
      break;
    case "fmod":
      pathFor = (p) => join("Assets", packFolder, p.folder, `${p.base}.wav`);
      break;
    case "wwise":
      pathFor = (p) => join("Originals", "SFX", packFolder, p.folder, `${p.base}.wav`);
      break;
  }

  for (const p of placed) {
    const path = pathFor(p);
    add(path, { fileId: p.file.id });
    if (target === "unity") add(`${path}.meta`, { text: unityMeta(stableGuid(pack.id, path), p.file) });
    if (target === "godot") add(`${path}.import`, { text: godotImport(`res://${path}`, p.file) });
  }

  if (target === "unity") {
    const folders = new Set<string>();
    for (const p of placed) {
      const parts = pathFor(p).split("/").slice(0, -1);
      for (let i = 2; i <= parts.length; i++) folders.add(parts.slice(0, i).join("/"));
    }
    for (const f of [...folders].sort()) add(`${f}.meta`, { text: unityFolderMeta(stableGuid(pack.id, f)) });
  }
  if (target === "unreal") {
    add(join("Content", "Audio", packFolder, "AUXDROP_Sounds.csv"), {
      text:
        ["---,Name,File,Folder,Loop,LoopStartSeconds,LoopEndSeconds,DurationSeconds"]
          .concat(
            placed.map((p) =>
              [p.base, p.file.displayName, `${p.base}.wav`, p.folder, p.file.loopable, secs(p.file, p.file.loopable ? (p.file.loopStartSample ?? 0) : null), secs(p.file, p.file.loopable ? p.file.loopEndSample : null), Number(p.file.durationSeconds.toFixed(3))]
                .map(csvCell)
                .join(","),
            ),
          )
          .join("\r\n") + "\r\n",
    });
    add("Scripts/auxdrop_unreal_import.py", { text: unrealScript(packFolder, placed) });
  }
  if (target === "fmod") add("Scripts/auxdrop_fmod_import.js", { text: fmodScript(packFolder, placed) });
  if (target === "wwise") add("AUXDROP_Wwise_Import.tsv", { text: wwiseSheet(packFolder, placed) });

  add("README.txt", { text: readme(pack, target, placed.length) });
  add("LICENSE.txt", { text: license(pack) });
  add("metadata/ucs.csv", { text: ucsSheet(pack, placed, pathFor) });
  add("metadata/manifest.json", { text: manifest(pack, target, placed, pathFor) });
  return { root, entries };
}
