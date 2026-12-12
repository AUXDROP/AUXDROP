/**
 * Shared pieces of the engine layouts: pack/file shapes, UCS naming, file
 * placement, deterministic ids, and variation groups.
 */
import { md5Hex } from "./md5";
import type { LicenseType, PackDeliverable, PackFile } from "../types";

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

/** One file inside a .unitypackage: a GUID folder holding asset (optional for folders), asset.meta, and pathname. */
export interface UnityPackageItem {
  guid: string;
  pathname: string;
  meta: string;
  asset?: { text: string } | { fileId: string };
}

/**
 * A zip entry: generated text, one of the creator's WAVs, or a .unitypackage
 * (gzipped tar) that is streamed together from generated text and WAVs.
 */
export type LayoutEntry =
  | { path: string; text: string }
  | { path: string; fileId: string }
  | { path: string; unityPackage: UnityPackageItem[] };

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

export interface Placed {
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


export const join = (...p: string[]) => p.filter(Boolean).join("/");
export const secs = (f: LayoutFile, samples: number | null) => (samples === null ? null : Number((samples / f.sampleRateHz).toFixed(6)));

const md5 = (parts: string[]) => Uint8Array.from(md5Hex(parts.join("|")).match(/../g)!, (h) => parseInt(h, 16));

/** Deterministic RFC 4122 v4-shaped GUID, "{xxxxxxxx-xxxx-4xxx-8xxx-xxxxxxxxxxxx}" (FMOD lower case, Wwise upper case). */
export function bracedGuid(upper: boolean, ...parts: string[]): string {
  const b = md5(parts);
  b[6] = (b[6]! & 0x0f) | 0x40;
  b[8] = (b[8]! & 0x3f) | 0x80;
  const h = [...b].map((x) => x.toString(16).padStart(2, "0")).join("");
  const g = `{${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}}`;
  return upper ? g.toUpperCase() : g;
}

/** Deterministic non-zero 32-bit id (Wwise ShortID / MediaID). */
export function shortId(...parts: string[]): number {
  const b = md5(parts);
  return (b[0]! | (b[1]! << 8) | (b[2]! << 16) | (b[3]! << 24)) >>> 0 || 1;
}

/** Escapes text for XML attributes and content, dropping characters XML 1.0 can't hold. */
export function xmlEscape(s: string | number | boolean): string {
  return String(s)
    .replace(/[\x00-\x08\x0b\x0c\x0e-\x1f\ufffe\uffff]/g, "")
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&apos;");
}

/**
 * Sounds an engine should play as one cue. One-shots in the same folder whose
 * names differ only by a trailing number ("Sword Clash 01", "Sword Clash 02")
 * become one group (a Random Container / Multi Instrument / Random node);
 * everything else, loops included, is a group of one.
 */
export interface SoundGroup {
  /** PascalCase cue name, unique within the pack. */
  name: string;
  folder: string;
  items: Placed[];
  loop: boolean;
}

export function variationGroups(placed: Placed[]): SoundGroup[] {
  const groups: SoundGroup[] = [];
  const byKey = new Map<string, SoundGroup>();
  for (const p of placed) {
    const stem = p.file.displayName.replace(/[\s_-]*\d+\s*$/, "").trim();
    const numbered = stem !== p.file.displayName.trim() && stem.length > 0;
    const key = `${p.folder}/${pascalName(stem)}`.toLowerCase();
    const g = !p.file.loopable && numbered ? byKey.get(key) : undefined;
    if (g) {
      g.items.push(p);
      continue;
    }
    const ng: SoundGroup = { name: numbered && !p.file.loopable ? pascalName(stem) : p.base, folder: p.folder, items: [p], loop: p.file.loopable };
    if (!p.file.loopable && numbered) byKey.set(key, ng);
    groups.push(ng);
  }
  // A group of one keeps its file's own name; names stay unique.
  const seen = new Map<string, number>();
  for (const g of groups) {
    if (g.items.length === 1) g.name = g.items[0]!.base;
    const k = g.name.toLowerCase();
    const n = (seen.get(k) ?? 0) + 1;
    seen.set(k, n);
    if (n > 1) g.name = `${g.name}_${String(n).padStart(2, "0")}`;
  }
  return groups;
}

/** Plain sound type used for attenuation / bus defaults. */
export function soundKind(g: SoundGroup): "ui" | "music" | "ambience" | "sfx" {
  const f = g.items[0]!.file;
  const hay = `${g.folder} ${f.ucsCatId ?? ""} ${f.displayName}`.toLowerCase();
  if (/\bui\b|^ui|interface|menu|click|button/.test(hay)) return "ui";
  if (/mus|music|stem|theme|score/.test(hay) || f.bpm) return "music";
  if (/amb|ambience|ambient|room ?tone|bed\b/.test(hay)) return "ambience";
  return "sfx";
}

/** ±8% pitch variation for grouped one-shots (Technical Architecture doc §3). */
export const PITCH_VARIATION = 0.08;
/** The same in cents (1200 * log2(1.08) ≈ 133) and semitones. */
export const PITCH_VARIATION_CENTS = Math.round(1200 * Math.log2(1 + PITCH_VARIATION));
