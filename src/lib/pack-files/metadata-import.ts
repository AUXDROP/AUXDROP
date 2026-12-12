/**
 * Bulk pack-file metadata from a manifest.json or a CSV (Technical
 * Architecture doc: "A manifest file can accompany the upload to declare BPM,
 * musical keys, tags, and category classifications").
 *
 * Strict and all-or-nothing: the whole file is parsed and every row checked
 * against the pack's files before anything is written. Any error returns the
 * full list with row numbers and fields, and nothing is saved. The rows are
 * then written in one database transaction (apply_pack_file_metadata()).
 *
 * Rows match a file already in the pack by its uploaded file name
 * (case-insensitive). A missing field, or an empty CSV cell, leaves that
 * value unchanged.
 */
import type { PackFile } from "../types";

export const MAX_IMPORT_BYTES = 256 * 1024;
export const MAX_IMPORT_ROWS = 200;
export const MAX_TAGS = 12;

export const IMPORT_FIELDS = ["file", "name", "folder", "ucs_cat_id", "loopable", "sort_order", "bpm", "key", "tags"] as const;
type Field = (typeof IMPORT_FIELDS)[number];

/** Accepted spellings for each field (JSON keys and CSV headers, case-insensitive). */
const ALIASES: Record<string, Field> = {
  file: "file", filename: "file", file_name: "file", original_name: "file",
  name: "name", display_name: "name", title: "name",
  folder: "folder",
  ucs_cat_id: "ucs_cat_id", ucs: "ucs_cat_id", catid: "ucs_cat_id", cat_id: "ucs_cat_id", ucscatid: "ucs_cat_id",
  loopable: "loopable", loop: "loopable",
  sort_order: "sort_order", order: "sort_order", sortorder: "sort_order",
  bpm: "bpm", tempo: "bpm",
  key: "key", musical_key: "key", musicalkey: "key",
  tags: "tags", keywords: "tags",
};

export interface ImportError {
  /** 1-based data row (CSV header = row 0; JSON = position in the list). 0 = the file itself. */
  row: number;
  field?: string;
  message: string;
}

/** What one row changes; absent keys stay as they are. */
export interface MetadataPatch {
  id: string;
  display_name?: string;
  folder?: string;
  ucs_cat_id?: string | null;
  loopable?: boolean;
  sort_order?: number;
  bpm?: number | null;
  musical_key?: string | null;
  tags?: string[];
}

type RawValue = string | number | boolean | null | string[] | undefined;
type RawRow = { row: number; values: Partial<Record<Field, RawValue>> };

const FOLDER = /^([A-Za-z0-9][A-Za-z0-9 _-]{0,39})?$/;
const UCS = /^[A-Z][A-Za-z]{1,15}$/;
const KEY = /^[A-G](#|b|♯|♭)?( ?(major|minor|maj|min|m))?$/i;
const TAG = /^[a-z0-9][a-z0-9 _-]{0,31}$/;

/** RFC 4180-style CSV: quoted fields, "" escapes, commas/newlines inside quotes, CRLF or LF, optional BOM. */
export function parseCsv(text: string): string[][] {
  const src = text.replace(/^﻿/, "");
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let i = 0; i < src.length; i++) {
    const c = src[i]!;
    if (quoted) {
      if (c === '"' && src[i + 1] === '"') {
        cell += '"';
        i++;
      } else if (c === '"') quoted = false;
      else cell += c;
    } else if (c === '"' && cell === "") quoted = true;
    else if (c === ",") {
      row.push(cell);
      cell = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && src[i + 1] === "\n") i++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += c;
  }
  if (quoted) throw new Error("A quoted value is never closed.");
  if (cell !== "" || row.length) {
    row.push(cell);
    rows.push(row);
  }
  return rows.filter((r) => r.some((c) => c.trim() !== ""));
}

const fieldFor = (k: string): Field | undefined => ALIASES[k.trim().toLowerCase().replace(/[\s-]+/g, "_")];

/** Turns the uploaded text into raw rows, or file-level errors. */
export function parseMetadataFile(text: string, fileName: string): { ok: true; rows: RawRow[] } | { ok: false; errors: ImportError[] } {
  if (new TextEncoder().encode(text).length > MAX_IMPORT_BYTES) return { ok: false, errors: [{ row: 0, message: "The file is over 256 KB." }] };
  const isJson = /\.json$/i.test(fileName) || /^\s*[[{]/.test(text.replace(/^﻿/, ""));
  const rows: RawRow[] = [];
  const errors: ImportError[] = [];

  if (isJson) {
    let data: unknown;
    try {
      data = JSON.parse(text.replace(/^﻿/, ""));
    } catch {
      return { ok: false, errors: [{ row: 0, message: "manifest.json isn't valid JSON." }] };
    }
    const list = Array.isArray(data) ? data : (data as { files?: unknown })?.files;
    if (!Array.isArray(list)) return { ok: false, errors: [{ row: 0, message: 'manifest.json needs a "files" list (or be a list).' }] };
    list.forEach((item, i) => {
      if (!item || typeof item !== "object" || Array.isArray(item)) {
        errors.push({ row: i + 1, message: "Each entry must be an object." });
        return;
      }
      const values: RawRow["values"] = {};
      for (const [k, v] of Object.entries(item as Record<string, unknown>)) {
        const f = fieldFor(k);
        if (!f) {
          errors.push({ row: i + 1, field: k, message: `Unknown field "${k}".` });
          continue;
        }
        values[f] = v as RawValue;
      }
      rows.push({ row: i + 1, values });
    });
  } else {
    let table: string[][];
    try {
      table = parseCsv(text);
    } catch (e) {
      return { ok: false, errors: [{ row: 0, message: (e as Error).message }] };
    }
    if (table.length < 2) return { ok: false, errors: [{ row: 0, message: "The CSV needs a header row and at least one file row." }] };
    const header = table[0]!.map((h) => h.trim());
    const cols = header.map(fieldFor);
    header.forEach((h, i) => {
      if (!cols[i]) errors.push({ row: 0, field: h, message: `Unknown column "${h}". Use: ${IMPORT_FIELDS.join(", ")}.` });
    });
    if (!cols.includes("file")) errors.push({ row: 0, message: 'The CSV needs a "file" column.' });
    if (new Set(cols.filter(Boolean)).size !== cols.filter(Boolean).length) errors.push({ row: 0, message: "A column appears twice." });
    table.slice(1).forEach((cells, i) => {
      if (cells.length > header.length) errors.push({ row: i + 1, message: `Has ${cells.length} values but the header has ${header.length}.` });
      const values: RawRow["values"] = {};
      cols.forEach((f, c) => {
        const v = (cells[c] ?? "").trim();
        if (f && v !== "") values[f] = v;
      });
      rows.push({ row: i + 1, values });
    });
  }
  if (rows.length === 0 && errors.length === 0) errors.push({ row: 0, message: "No file rows found." });
  if (rows.length > MAX_IMPORT_ROWS) errors.push({ row: 0, message: `Up to ${MAX_IMPORT_ROWS} rows per import.` });
  return errors.length ? { ok: false, errors } : { ok: true, rows };
}

function asBool(v: RawValue): boolean | undefined {
  if (typeof v === "boolean") return v;
  if (typeof v === "number") return v === 1 ? true : v === 0 ? false : undefined;
  if (typeof v === "string") {
    const s = v.trim().toLowerCase();
    if (["true", "yes", "y", "1"].includes(s)) return true;
    if (["false", "no", "n", "0"].includes(s)) return false;
  }
  return undefined;
}

function asInt(v: RawValue): number | undefined {
  const n = typeof v === "number" ? v : typeof v === "string" && /^-?\d+$/.test(v.trim()) ? Number(v.trim()) : Number.NaN;
  return Number.isInteger(n) ? n : undefined;
}

/** Checks every row against the pack's files; returns all errors, or one patch per row. */
export function validateMetadataRows(
  rows: RawRow[],
  files: Pick<PackFile, "id" | "originalName">[],
): { ok: true; patches: MetadataPatch[] } | { ok: false; errors: ImportError[] } {
  const byName = new Map<string, string[]>();
  for (const f of files) {
    const k = f.originalName.toLowerCase();
    byName.set(k, [...(byName.get(k) ?? []), f.id]);
  }
  const errors: ImportError[] = [];
  const seen = new Map<string, number>();
  const patches: MetadataPatch[] = [];

  for (const { row, values: v } of rows) {
    const err = (field: string, message: string) => errors.push({ row, field, message });
    const fileName = typeof v.file === "string" ? v.file.trim() : "";
    if (!fileName) {
      err("file", "Missing the file name.");
      continue;
    }
    const ids = byName.get(fileName.toLowerCase());
    if (!ids) {
      err("file", `"${fileName}" isn't in this pack.`);
      continue;
    }
    if (ids.length > 1) {
      err("file", `More than one file in this pack is named "${fileName}". Rename one first.`);
      continue;
    }
    const prev = seen.get(fileName.toLowerCase());
    if (prev !== undefined) {
      err("file", `"${fileName}" is already on row ${prev}.`);
      continue;
    }
    seen.set(fileName.toLowerCase(), row);
    const p: MetadataPatch = { id: ids[0]! };

    if (v.name !== undefined) {
      const s = typeof v.name === "string" ? v.name.trim() : "";
      if (s.length < 1 || s.length > 80) err("name", "Name must be 1 to 80 characters.");
      else p.display_name = s;
    }
    if (v.folder !== undefined) {
      const s = typeof v.folder === "string" ? v.folder.trim() : "";
      if (typeof v.folder !== "string" || !FOLDER.test(s)) err("folder", "Folder: up to 40 letters, numbers, spaces, - and _.");
      else p.folder = s;
    }
    if (v.ucs_cat_id !== undefined) {
      const s = typeof v.ucs_cat_id === "string" ? v.ucs_cat_id.trim() : v.ucs_cat_id === null ? "" : null;
      if (s === null || (s !== "" && !UCS.test(s))) err("ucs_cat_id", "UCS CatID looks like UIClick or AMBForest.");
      else p.ucs_cat_id = s || null;
    }
    if (v.loopable !== undefined) {
      const b = asBool(v.loopable);
      if (b === undefined) err("loopable", "Loopable must be true or false.");
      else p.loopable = b;
    }
    if (v.sort_order !== undefined) {
      const n = asInt(v.sort_order as RawValue);
      if (n === undefined || n < 0 || n > 999) err("sort_order", "Order must be a whole number from 0 to 999.");
      else p.sort_order = n;
    }
    if (v.bpm !== undefined) {
      if (v.bpm === null) p.bpm = null;
      else {
        const n = asInt(v.bpm as RawValue);
        if (n === undefined || n < 20 || n > 400) err("bpm", "BPM must be a whole number from 20 to 400.");
        else p.bpm = n;
      }
    }
    if (v.key !== undefined) {
      if (v.key === null) p.musical_key = null;
      else {
        const s = typeof v.key === "string" ? v.key.trim() : "";
        if (!KEY.test(s)) err("key", 'Key looks like "C", "F# minor", or "Bbm".');
        else p.musical_key = s;
      }
    }
    if (v.tags !== undefined) {
      const list = Array.isArray(v.tags) ? v.tags : typeof v.tags === "string" ? v.tags.split(/[;|]/) : null;
      if (!list || list.some((t) => typeof t !== "string")) err("tags", "Tags must be a list (CSV: separate with ; or |).");
      else {
        const tags = [...new Set(list.map((t) => t.trim().toLowerCase()).filter(Boolean))];
        const bad = tags.find((t) => !TAG.test(t));
        if (tags.length > MAX_TAGS) err("tags", `Up to ${MAX_TAGS} tags.`);
        else if (bad) err("tags", `"${bad}": tags are up to 32 letters, numbers, spaces, - and _.`);
        else p.tags = tags;
      }
    }
    patches.push(p);
  }
  return errors.length ? { ok: false, errors } : { ok: true, patches };
}

/** A starter CSV listing the pack's current files (download from the Files page). */
export function metadataTemplateCsv(files: Pick<PackFile, "originalName" | "displayName" | "folder" | "ucsCatId" | "loopable" | "sortOrder" | "bpm" | "musicalKey" | "tags">[]): string {
  const cell = (v: string | number | boolean | null | undefined) => {
    const s = v === null || v === undefined ? "" : String(v);
    return /[",\n\r]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s;
  };
  const lines = [IMPORT_FIELDS.join(",")];
  for (const f of files) {
    lines.push(
      [f.originalName, f.displayName, f.folder, f.ucsCatId, f.loopable, f.sortOrder, f.bpm, f.musicalKey, (f.tags ?? []).join(";")].map(cell).join(","),
    );
  }
  return lines.join("\r\n") + "\r\n";
}
