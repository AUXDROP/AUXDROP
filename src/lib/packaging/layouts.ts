/**
 * Engine layouts built from a pack's hosted WAVs at download time: the
 * creator's files in the structure each engine or middleware expects, plus
 * native project files (a .unitypackage, Unreal SoundCue stubs + data tables,
 * an FMOD Studio project, a Wwise project), a UCS metadata sheet, and a
 * manifest with loop points. These are AUXDROP-generated starting points, not
 * "Creator-tested" claims: only pack_deliverables rows (the creator's own
 * test, with version and date) produce engine labels.
 */
import { LICENSE_LABELS } from "../types";
import { deliverableLabel } from "../validation/pack";
import { join, pascalName as pascalNameOf, placeFiles, secs, variationGroups, type LayoutEntry, type LayoutFile, type LayoutPack, type Placed } from "./common";
import { fmodFiles } from "./fmod";
import { unityPackageItems } from "./unity";
import { unrealFiles } from "./unreal";
import { wwiseFiles } from "./wwise";

export { pascalName, placeFiles, stableGuid, ucsFileBase, variationGroups } from "./common";
export type { LayoutEntry, LayoutFile, LayoutPack, UnityPackageItem } from "./common";

/** "@handle" for an AUXDROP pack, the plain name for a packager build. */
const byline = (pack: LayoutPack) => (pack.packager ? pack.creatorUsername : `@${pack.creatorUsername}`);
const packUrl = (pack: LayoutPack) => (pack.packager ? undefined : `${pack.siteUrl}/packs/${pack.slug}`);

export const PACKAGE_TARGETS = ["wav", "unity", "unreal", "godot", "fmod", "wwise"] as const;
export type PackageTarget = (typeof PACKAGE_TARGETS)[number];

export const PACKAGE_LABELS: Record<PackageTarget, { label: string; hint: string }> = {
  wav: { label: "WAV folders", hint: "Clean folders, UCS names, metadata sheet" },
  unity: { label: "Unity package", hint: ".unitypackage with import settings + AudioLibrary asset" },
  unreal: { label: "Unreal layout", hint: "Content/Audio/ + SoundCue stubs, data tables, import script" },
  godot: { label: "Godot layout", hint: "res://audio/ folder with .import loop settings" },
  fmod: { label: "FMOD project", hint: "FMOD Studio project: events, loop regions, bank" },
  wwise: { label: "Wwise project", hint: ".wproj + Work Units: Random Containers, events, SoundBank" },
};


function csvCell(v: string | number | boolean | null): string {
  const s = v === null ? "" : String(v);
  return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
}

function ucsSheet(pack: LayoutPack, placed: Placed[], pathFor: (p: Placed) => string): string {
  const head = ["Filename", "Path", "CatID", "FXName", "CreatorID", "SourceID", "Loop", "LoopStartSample", "LoopEndSample", "DurationSec", "SampleRate", "BitDepth", "Channels", "BPM", "Key", "Keywords"];
  const creatorId = pascalNameOf(pack.creatorUsername).slice(0, 16).toUpperCase();
  const sourceId = pascalNameOf(pack.slug).slice(0, 24);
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
      generator: "AUXDROP engine layouts v2",
      generatedNotTested: UNTESTED[target] || undefined,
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
    "Double-click the .unitypackage (or Assets > Import Package > Custom Package) and import everything.",
    "It holds the WAVs under Assets/AUXDROP/<Pack>/ with AudioImporter settings:",
    "  short one-shots: Decompress On Load, ADPCM; loops, music, and files over 10 s: Streaming, Vorbis 70%.",
    "<Pack>_AudioLibrary.asset lists every cue (clips, category, tags, volume offset, pitch variation, loop points)",
    "for Assets/AUXDROP/Scripts/AudioLibrary.cs: library.PlayOneShot(source, \"CueName\") or PlayLoop(...).",
    "Numbered one-shots (\"Hit 01\", \"Hit 02\") share one cue with ±8% pitch variation.",
    "Unity loops the whole clip; the loop points are in the asset for your own code.",
  ],
  unreal: [
    "Copy Content/Audio into your project's Content folder, then run Scripts/auxdrop_unreal_import.py",
    "from the Unreal Editor (Tools > Execute Python Script). It imports the WAVs, sets Looping on loop files,",
    "and creates a SoundCue for each stub in SoundCues/. The stubs describe each cue's graph: wave players,",
    "Random node for numbered variations, Modulator with ±8% pitch, Looping node for loops.",
    "Python can't add SoundCue graph nodes, so the script wires the first wave player; add the Random/Modulator",
    "nodes from the stub by hand where you want them.",
    "Data/*.json are Data Table imports (cues, attenuation, concurrency) for the row structs in Source/AuxdropSoundRows.h.",
    "Attenuation and concurrency values are AUXDROP defaults per sound type, not the creator's settings.",
  ],
  godot: ["Copy the audio folder into your Godot project. The .import files set loop mode and loop points (Godot 4 WAV importer)."],
  fmod: [
    "This folder is an FMOD Studio project: open <Pack>.fspro. Metadata/ holds one event per cue (multi instrument",
    "with ±8% pitch randomization for numbered variations, a loop region at the file's loop points for loops),",
    "Intensity and Speed parameter presets on loop and music events, and one bank with every event.",
    "To add the sounds to a project you already have instead, copy Assets/ next to its .fspro, put",
    "Scripts/auxdrop_fmod_import.js in its Scripts folder, then Scripts > Reload and Scripts > AUXDROP > Import.",
  ],
  wwise: [
    "This folder is a Wwise project: open <Pack>.wproj. Actor-Mixer Hierarchy/<Pack>.wwu has a Random Container",
    "(±8% pitch, avoid repeat) for each set of numbered one-shots and a Sound SFX per file, with looping set on loops.",
    "Events/<Pack>.wwu has Play_ events (and Stop_ for loops); SoundBanks/<Pack>.wwu includes them all.",
    "To add the sounds to a project you already have instead, copy Originals into it, then",
    "Project > Import Tab Delimited and pick AUXDROP_Wwise_Import.tsv.",
  ],
};

/** What AUXDROP generated for each target and what nobody has checked (shown in every README). */
const UNTESTED: Record<PackageTarget, string> = {
  wav: "",
  unity: "AUXDROP built this .unitypackage to Unity's package format; it has not been imported into Unity by AUXDROP.",
  unreal: "AUXDROP generated the stubs, data tables, header, and script; none of it has been run in Unreal Engine by AUXDROP.",
  godot: "AUXDROP generated the .import files; they have not been opened in Godot by AUXDROP.",
  fmod: "AUXDROP wrote the FMOD Studio project and metadata XML; it has not been opened in FMOD Studio by AUXDROP. If your FMOD version refuses it, use the import script.",
  wwise: "AUXDROP wrote the Wwise project and Work Units (Wwise 2021.1 schema; newer versions migrate on open); they have not been opened in Wwise by AUXDROP. If your Wwise version refuses them, use the import sheet.",
};

function readme(pack: LayoutPack, target: PackageTarget, count: number, packFolder: string): string {
  const tested = pack.deliverables.map((d) => `  - ${deliverableLabel(d.target, d.engineVersion)} (tested ${d.testedOn})`);
  return [
    `${pack.title}`,
    pack.packager ? `by ${byline(pack)} · packaged with the free AUXDROP Engine Packager: ${pack.packager.url}` : `by ${byline(pack)} · ${packUrl(pack)}`,
    "",
    `${PACKAGE_LABELS[target].label}: ${count} file${count === 1 ? "" : "s"}.`,
    ...TARGET_NOTES[target].map((l) => l.replace(/<Pack>/g, packFolder)),
    "",
    "This layout and its import settings were generated by AUXDROP from the creator's WAV files.",
    ...(UNTESTED[target] ? [UNTESTED[target]] : []),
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

/**
 * The full file list for one target: { path, text } for generated files,
 * { path, fileId } for WAVs, and { path, unityPackage } for the .unitypackage.
 */
export function buildLayout(target: PackageTarget, pack: LayoutPack, files: LayoutFile[]): { root: string; entries: LayoutEntry[] } {
  const packFolder = pascalNameOf(pack.title);
  const root = `${packFolder}_${target === "wav" ? "WAV" : PACKAGE_LABELS[target].label.split(" ")[0]}`;
  const placed = placeFiles(pack, files);
  const groups = variationGroups(placed);
  const entries: LayoutEntry[] = [];
  const add = (path: string, v: { text: string } | { fileId: string }) => entries.push({ path: join(root, path), ...v });
  const addAll = (list: { path: string; text: string }[]) => list.forEach((f) => add(f.path, { text: f.text }));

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

  if (target === "unity") {
    // The WAVs travel inside the package (paths in it are the project paths pathFor gives).
    entries.push({ path: join(root, `${packFolder}.unitypackage`), unityPackage: unityPackageItems(pack, packFolder, placed, groups, pathFor) });
  } else {
    for (const p of placed) {
      const path = pathFor(p);
      add(path, { fileId: p.file.id });
      if (target === "godot") add(`${path}.import`, { text: godotImport(`res://${path}`, p.file) });
    }
  }
  if (target === "unreal") addAll(unrealFiles(packFolder, placed, groups));
  if (target === "fmod") addAll(fmodFiles(pack, packFolder, placed, groups));
  if (target === "wwise") addAll(wwiseFiles(pack, packFolder, placed, groups));

  add("README.txt", { text: readme(pack, target, placed.length, packFolder) });
  add("LICENSE.txt", { text: license(pack) });
  add("metadata/ucs.csv", { text: ucsSheet(pack, placed, pathFor) });
  add("metadata/manifest.json", { text: manifest(pack, target, placed, pathFor) });
  return { root, entries };
}

/** Output file name (e.g. "UIClick_Confirm.wav") per source file id, including WAVs inside a .unitypackage. */
export function layoutFileNames(entries: LayoutEntry[]): Map<string, string> {
  const out = new Map<string, string>();
  for (const e of entries) {
    if ("fileId" in e) out.set(e.fileId, e.path.split("/").pop()!);
    if ("unityPackage" in e) for (const it of e.unityPackage) if (it.asset && "fileId" in it.asset) out.set(it.asset.fileId, it.pathname.split("/").pop()!);
  }
  return out;
}
