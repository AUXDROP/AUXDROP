/**
 * Free Engine Packager (Technical Architecture doc, "Channel 5: Free Engine
 * Packager Lead Magnet"): a sound designer drops WAVs (or a zip of them),
 * names and sorts them, and downloads the same engine layouts paid packs get
 * (src/lib/packaging/layouts.ts). Everything runs in the browser: files are
 * read locally with Blob slices and never uploaded or stored.
 *
 * Limits mirror AUXDROP pack files, so a packaged set can be listed as a pack
 * without changes (the zip includes a metadata CSV the Files page imports).
 */
import { LICENSE_TYPES, type LicenseType } from "../types";
import { buildLayout, PACKAGE_LABELS, PACKAGE_TARGETS, pascalName, type LayoutFile, type LayoutPack, type PackageTarget } from "../packaging/layouts";
import { zipStream, type ZipEntry } from "../packaging/zip";
import { metadataTemplateCsv, parseMetadataFile, validateMetadataRows, type ImportError } from "../pack-files/metadata-import";
import { probeWav, type WavInfo } from "../validation/wav";
import { slugify } from "../validation/project";
import { extractZipEntry, listZip } from "./zip-reader";

export const PACKAGER_PATH = "/tools/engine-packager";
export const MAX_PACKAGER_FILES = 200;
export const MAX_PACKAGER_FILE_BYTES = 50 * 1024 * 1024;
export const MAX_PACKAGER_TOTAL_BYTES = 2 * 1024 * 1024 * 1024;
/** Stored zips use 32-bit offsets. */
export const MAX_PACKAGER_OUTPUT_BYTES = 0xfffffff0;
export const MAX_ZIP_INPUT_BYTES = 2 * 1024 * 1024 * 1024;
/** Path of the import sheet inside each layout (Files & pricing → Import metadata). */
export const IMPORT_SHEET = "metadata/auxdrop-pack-import.csv";

/** One WAV the visitor added (from a drop, a folder pick, or inside a zip). */
export interface SourceFile {
  id: string;
  /** File name without folders, e.g. "UIClick_Confirm_01.wav". */
  name: string;
  /** Folder it came from inside a zip or a picked folder ("" = top). */
  dir: string;
  blob: Blob;
}

export interface Skipped {
  name: string;
  reason: string;
}

/** A row the visitor edits: LayoutFile facts read from the WAV + their names. */
export type PackagerRow = LayoutFile & { sourceName: string };

export interface PackagerMeta {
  title: string;
  creator: string;
  licenseType: LicenseType;
  licenseNotes: string;
}

const isWavName = (n: string) => /\.wav$/i.test(n);
const isZipName = (n: string) => /\.zip$/i.test(n);
/** macOS resource forks, dotfiles, and Windows thumbnails inside zips. */
const isJunk = (path: string) => path.split("/").some((s) => s === "__MACOSX" || s.startsWith(".")) || /(^|\/)(thumbs\.db|desktop\.ini)$/i.test(path);

let seq = 0;
const nextId = () => `f${(++seq).toString(36)}${Math.random().toString(36).slice(2, 6)}`;

const splitPath = (p: string) => {
  const parts = p.split("/").filter(Boolean);
  return { name: parts.pop() ?? p, dir: parts.join("/") };
};

/**
 * Turns dropped files into WAV sources: WAVs as they are, zips expanded
 * (WAVs inside only), anything else skipped with a reason. `relativePath`
 * is a folder pick's webkitRelativePath.
 */
export async function expandDrop(files: { file: File | Blob; name: string; relativePath?: string }[]): Promise<{ sources: SourceFile[]; skipped: Skipped[] }> {
  const sources: SourceFile[] = [];
  const skipped: Skipped[] = [];
  for (const { file, name, relativePath } of files) {
    if (isWavName(name)) {
      const { dir } = splitPath(relativePath || name);
      // A picked folder's own name is the pack, not a sub-folder.
      const inner = relativePath ? dir.split("/").slice(1).join("/") : "";
      sources.push({ id: nextId(), name, dir: inner, blob: file });
    } else if (isZipName(name)) {
      if (file.size > MAX_ZIP_INPUT_BYTES) {
        skipped.push({ name, reason: "Zip is over 2 GB." });
        continue;
      }
      try {
        const entries = await listZip(file);
        // A zip whose files all sit in one top folder: drop that folder.
        const tops = new Set(entries.filter((e) => !isJunk(e.path)).map((e) => (e.path.includes("/") ? e.path.split("/")[0] : "")));
        const strip = tops.size === 1 && !tops.has("") ? `${[...tops][0]}/` : "";
        let wavs = 0;
        for (const e of entries) {
          if (isJunk(e.path)) continue;
          const rel = strip && e.path.startsWith(strip) ? e.path.slice(strip.length) : e.path;
          const { name: inner, dir } = splitPath(rel);
          if (!isWavName(inner)) {
            skipped.push({ name: `${name}: ${e.path}`, reason: "Not a WAV file." });
            continue;
          }
          if (e.size > MAX_PACKAGER_FILE_BYTES) {
            skipped.push({ name: `${name}: ${e.path}`, reason: "Over 50 MB." });
            continue;
          }
          try {
            sources.push({ id: nextId(), name: inner, dir, blob: await extractZipEntry(file, e) });
            wavs++;
          } catch (err) {
            skipped.push({ name: `${name}: ${e.path}`, reason: err instanceof Error ? err.message : "Couldn't read it." });
          }
        }
        if (wavs === 0 && entries.length > 0 && !skipped.some((s) => s.name.startsWith(`${name}:`))) skipped.push({ name, reason: "No WAV files inside." });
      } catch (err) {
        skipped.push({ name, reason: err instanceof Error ? err.message : "Couldn't read this zip." });
      }
    } else {
      skipped.push({ name, reason: "Only WAV files and .zip archives of WAVs." });
    }
  }
  return { sources, skipped };
}

const UCS_NAME = /^([A-Z][A-Za-z]{1,15})_([^_]+)/;

/**
 * Starting names from the file name: "UIClick_Confirm Soft_JD_Menu.wav" keeps
 * its UCS CatID and FXName; anything else becomes words ("laser-blast_02" →
 * "laser blast 02"). The folder comes from the zip or picked folder.
 */
export function guessNames(fileName: string, dir: string): { displayName: string; folder: string; ucsCatId: string | null } {
  const stem = fileName.replace(/\.wav$/i, "");
  const ucs = UCS_NAME.exec(stem);
  const words = (s: string) =>
    s
      .replace(/([a-z])([A-Z])/g, "$1 $2")
      .replace(/[_\-.]+/g, " ")
      .replace(/\s+/g, " ")
      .trim();
  const displayName = (ucs ? words(ucs[2]!) : words(stem)).slice(0, 80) || "Sound";
  const last = dir.split("/").filter(Boolean).pop() ?? "";
  const folder = last
    .replace(/[^A-Za-z0-9 _-]+/g, " ")
    .replace(/\s+/g, " ")
    .trim()
    .replace(/^[^A-Za-z0-9]+/, "")
    .slice(0, 40)
    .trim();
  return { displayName, folder, ucsCatId: ucs ? ucs[1]! : null };
}

export const blobReader = (blob: Blob) => async (start: number, end: number) => new Uint8Array(await blob.slice(start, Math.min(end, blob.size)).arrayBuffer());

/** Reads one source's format and loop points; null with a reason if it isn't a usable WAV. */
export async function probeSource(src: SourceFile, sortOrder: number): Promise<{ row: PackagerRow } | { error: string }> {
  if (src.blob.size > MAX_PACKAGER_FILE_BYTES) return { error: "Over 50 MB." };
  let info: WavInfo | null = null;
  try {
    info = await probeWav(blobReader(src.blob), src.blob.size);
  } catch {
    info = null;
  }
  if (!info) return { error: "Not a readable PCM or float WAV." };
  const names = guessNames(src.name, src.dir);
  return {
    row: {
      id: src.id,
      sourceName: src.name,
      ...names,
      durationSeconds: info.durationSeconds,
      sampleRateHz: info.sampleRateHz,
      bitDepth: info.bitDepth,
      channels: info.channels,
      loopable: info.loop !== null,
      loopStartSample: info.loop?.start ?? null,
      loopEndSample: info.loop?.end ?? null,
      fileSizeBytes: src.blob.size,
      sortOrder: Math.min(sortOrder, 999),
      bpm: null,
      musicalKey: null,
      tags: [],
    },
  };
}

/** Rows as a pack import sheet, keyed by the file names the layouts write. */
export function importSheet(pack: Pick<LayoutPack, "creatorUsername" | "slug">, rows: PackagerRow[], target: PackageTarget = "wav"): string {
  const layout = buildLayout(target, packagerPack({ title: pack.slug, creator: pack.creatorUsername, licenseType: "royalty_free_unlimited", licenseNotes: "" }, ""), rows);
  const nameById = new Map(layout.entries.filter((e) => "fileId" in e).map((e) => [(e as { fileId: string }).fileId, e.path.split("/").pop()!]));
  return metadataTemplateCsv(
    rows.map((r) => ({
      originalName: nameById.get(r.id) ?? r.sourceName,
      displayName: r.displayName,
      folder: r.folder,
      ucsCatId: r.ucsCatId,
      loopable: r.loopable,
      sortOrder: r.sortOrder,
      bpm: r.bpm ?? null,
      musicalKey: r.musicalKey ?? null,
      tags: r.tags ?? [],
    })),
  );
}

export interface PackagerIssue {
  /** Row id, or "" for the pack itself. */
  id: string;
  field: string;
  message: string;
}

/**
 * Checks the pack details, targets, limits, and every row. Row fields go
 * through the same validator as the pack metadata import, so a sheet that
 * passes here imports on AUXDROP without errors.
 */
export function validatePackager(meta: PackagerMeta, rows: PackagerRow[], targets: PackageTarget[]): PackagerIssue[] {
  const issues: PackagerIssue[] = [];
  const title = meta.title.trim();
  if (title.length < 2 || title.length > 80) issues.push({ id: "", field: "title", message: "Pack name: 2 to 80 characters." });
  else if (!pascalName(title).replace(/^Sound$/, "")) issues.push({ id: "", field: "title", message: "Pack name needs letters or numbers." });
  const creator = meta.creator.trim();
  if (creator.length < 1 || creator.length > 60) issues.push({ id: "", field: "creator", message: "Your name or studio: 1 to 60 characters." });
  if (!LICENSE_TYPES.includes(meta.licenseType)) issues.push({ id: "", field: "license", message: "Pick a license." });
  if (meta.licenseType === "custom" && meta.licenseNotes.trim().length < 10) issues.push({ id: "", field: "license", message: "Describe the custom terms (at least 10 characters)." });
  if (meta.licenseNotes.length > 2000) issues.push({ id: "", field: "license", message: "License notes: up to 2,000 characters." });
  if (targets.length === 0) issues.push({ id: "", field: "targets", message: "Pick at least one layout." });
  if (rows.length === 0) issues.push({ id: "", field: "files", message: "Add at least one WAV." });
  if (rows.length > MAX_PACKAGER_FILES) issues.push({ id: "", field: "files", message: `Up to ${MAX_PACKAGER_FILES} files.` });
  const total = rows.reduce((n, r) => n + r.fileSizeBytes, 0);
  if (total > MAX_PACKAGER_TOTAL_BYTES) issues.push({ id: "", field: "files", message: "Up to 2 GB of WAVs in total." });
  else if (total * Math.max(1, targets.length) > MAX_PACKAGER_OUTPUT_BYTES) issues.push({ id: "", field: "targets", message: "That's over 4 GB in one zip. Pick fewer layouts and download them one at a time." });
  if (rows.length === 0 || rows.length > MAX_PACKAGER_FILES) return issues;

  const csv = importSheet({ creatorUsername: creator || "creator", slug: slugify(title) || "pack" }, rows);
  const parsed = parseMetadataFile(csv, "sheet.csv");
  const fileNames = parseCsvNames(csv);
  const result = parsed.ok ? validateMetadataRows(parsed.rows, fileNames.map((n, i) => ({ id: rows[i]!.id, originalName: n }))) : { ok: false as const, errors: parsed.errors };
  if (!result.ok) {
    for (const e of result.errors as ImportError[]) {
      const row = rows[e.row - 1];
      // Duplicate output names can't happen (placeFiles adds a suffix), so "file" errors are internal.
      issues.push({ id: row?.id ?? "", field: e.field === "ucs_cat_id" ? "ucsCatId" : e.field === "name" ? "displayName" : (e.field ?? "files"), message: e.message });
    }
  }
  return issues;
}

/** First column of each data row (the output file names), for matching. */
function parseCsvNames(csv: string): string[] {
  const parsed = parseMetadataFile(csv, "sheet.csv");
  return parsed.ok ? parsed.rows.map((r) => String(r.values.file ?? "")) : [];
}

/** The LayoutPack the shared generators expect, for a packager build. */
export function packagerPack(meta: PackagerMeta, siteUrl: string): LayoutPack {
  const slug = slugify(meta.title.trim()) || "pack";
  const creator = meta.creator.trim() || "creator";
  return {
    // Stable across runs, so Unity GUIDs stay the same when the visitor re-packages.
    id: `packager:${slug}:${creator.toLowerCase()}`,
    slug,
    title: meta.title.trim() || "Pack",
    creatorUsername: creator,
    licenseType: meta.licenseType,
    licenseNotes: meta.licenseNotes.trim(),
    deliverables: [],
    order: null,
    siteUrl,
    packager: { url: `${siteUrl}${PACKAGER_PATH}` },
  };
}

export const orderedTargets = (targets: Iterable<PackageTarget>) => PACKAGE_TARGETS.filter((t) => new Set(targets).has(t));

/**
 * The zip for the chosen layouts: one folder per layout (each with its own
 * README, LICENSE, metadata, import sheet, and SHA256SUMS.txt). WAVs are read
 * from their Blobs one at a time as the zip streams.
 */
export function buildPackagerZip(
  meta: PackagerMeta,
  rows: PackagerRow[],
  targets: PackageTarget[],
  siteUrl: string,
  read: (id: string) => Promise<Uint8Array>,
): { fileName: string; stream: ReadableStream<Uint8Array>; estimatedBytes: number } {
  const pack = packagerPack(meta, siteUrl);
  const enc = new TextEncoder();
  const entries: ZipEntry[] = [];
  const sums: string[] = [];
  const chosen = orderedTargets(targets);
  let roots: string[] = [];
  for (const target of chosen) {
    const layout = buildLayout(target, pack, rows);
    roots.push(layout.root);
    for (const e of layout.entries) entries.push({ path: e.path, data: "text" in e ? async () => enc.encode(e.text) : () => read(e.fileId) });
    entries.push({ path: `${layout.root}/${IMPORT_SHEET}`, data: async () => enc.encode(importSheet(pack, rows, target)) });
    sums.push(`${layout.root}/SHA256SUMS.txt`);
  }
  const packFolder = pascalName(pack.title);
  roots = roots.length === 1 ? roots : [`${packFolder}_${chosen.map((t) => PACKAGE_LABELS[t].label.split(" ")[0]).join("-")}`];
  const total = rows.reduce((n, r) => n + r.fileSizeBytes, 0);
  return {
    fileName: `${roots[0]}.zip`,
    stream: zipStream(entries, { checksumsPath: sums }),
    estimatedBytes: total * chosen.length,
  };
}
