"use client";

import { useMemo, useRef, useState } from "react";
import Link from "next/link";
import clsx from "clsx";
import { inputClass } from "@/components/forms/Field";
import { LICENSE_LABELS, LICENSE_TYPES, type LicenseType } from "@/lib/types";
import { PACKAGE_LABELS, PACKAGE_TARGETS, type PackageTarget } from "@/lib/packaging/layouts";
import { formatBytes, loopSeconds } from "@/lib/packaging/format";
import { formatDuration } from "@/lib/validation/audio";
import { STANDARD_FEE_BPS, PRO_FEE_BPS } from "@/lib/commerce/fees";
import {
  buildPackagerZip,
  expandDrop,
  IMPORT_SHEET,
  MAX_PACKAGER_FILES,
  probeSource,
  validatePackager,
  type PackagerMeta,
  type PackagerRow,
  type Skipped,
} from "@/lib/packager/packager";

/** Above this, Chrome/Edge stream the zip straight to disk instead of building it in memory. */
const STREAM_TO_DISK_BYTES = 400 * 1024 * 1024;

type SaveFilePicker = (opts: { suggestedName: string; types: { description: string; accept: Record<string, string[]> }[] }) => Promise<{
  createWritable: () => Promise<WritableStream<Uint8Array>>;
}>;

const keep = (bps: number) => `${100 - bps / 100}%`;

export function EnginePackager({ siteUrl }: { siteUrl: string }) {
  const blobs = useRef(new Map<string, Blob>());
  const [rows, setRows] = useState<PackagerRow[]>([]);
  const [skipped, setSkipped] = useState<Skipped[]>([]);
  const [meta, setMeta] = useState<PackagerMeta>({ title: "", creator: "", licenseType: "royalty_free_unlimited", licenseNotes: "" });
  const [targets, setTargets] = useState<PackageTarget[]>(["wav", "unity", "unreal"]);
  const [busy, setBusy] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  const [showIssues, setShowIssues] = useState(false);
  const [done, setDone] = useState<{ fileName: string; count: number } | null>(null);
  const [error, setError] = useState<string | null>(null);

  const issues = useMemo(() => validatePackager(meta, rows, targets), [meta, rows, targets]);
  const issueFor = (id: string, field: string) => (showIssues ? issues.find((i) => i.id === id && i.field === field)?.message : undefined);
  const totalBytes = rows.reduce((n, r) => n + r.fileSizeBytes, 0);

  async function addFiles(list: { file: File; name: string; relativePath?: string }[]) {
    if (!list.length) return;
    setError(null);
    setDone(null);
    setBusy(`Reading ${list.length} file${list.length === 1 ? "" : "s"} on this device…`);
    try {
      const { sources, skipped: skip } = await expandDrop(list);
      const added: PackagerRow[] = [];
      const room = MAX_PACKAGER_FILES - rows.length;
      for (const [i, src] of sources.entries()) {
        if (added.length >= room) {
          skip.push({ name: src.name, reason: `Over the ${MAX_PACKAGER_FILES}-file limit.` });
          continue;
        }
        const res = await probeSource(src, rows.length + i);
        if ("error" in res) skip.push({ name: src.dir ? `${src.dir}/${src.name}` : src.name, reason: res.error });
        else {
          blobs.current.set(src.id, src.blob);
          added.push(res.row);
        }
      }
      setRows((r) => [...r, ...added]);
      setSkipped((s) => [...s, ...skip]);
      if (!meta.title && added.length) {
        const fromZip = list.find((f) => /\.zip$/i.test(f.name))?.name.replace(/\.zip$/i, "");
        const fromFolder = list[0]?.relativePath?.split("/")[0];
        const guess = (fromZip || fromFolder || "").replace(/[_-]+/g, " ").trim().slice(0, 80);
        if (guess.length >= 2) setMeta((m) => ({ ...m, title: guess }));
      }
    } catch {
      setError("Couldn't read those files.");
    } finally {
      setBusy(null);
    }
  }

  const fromInput = (files: FileList | null) =>
    addFiles([...(files ?? [])].map((file) => ({ file, name: file.name, relativePath: file.webkitRelativePath || undefined })));

  function update(id: string, patch: Partial<PackagerRow>) {
    setRows((rs) => rs.map((r) => (r.id === id ? { ...r, ...patch } : r)));
  }
  function remove(id: string) {
    blobs.current.delete(id);
    setRows((rs) => rs.filter((r) => r.id !== id));
  }
  function setAllFolders(folder: string) {
    setRows((rs) => rs.map((r) => ({ ...r, folder })));
  }

  async function download() {
    setShowIssues(true);
    setError(null);
    if (issues.length) return;
    const read = async (id: string) => new Uint8Array(await blobs.current.get(id)!.arrayBuffer());
    const zip = buildPackagerZip(meta, rows, targets, siteUrl, read);
    const picker = (window as unknown as { showSaveFilePicker?: SaveFilePicker }).showSaveFilePicker;
    setBusy("Building your zip on this device…");
    try {
      if (picker && zip.estimatedBytes > STREAM_TO_DISK_BYTES) {
        let handle;
        try {
          handle = await picker({ suggestedName: zip.fileName, types: [{ description: "Zip archive", accept: { "application/zip": [".zip"] } }] });
        } catch {
          return; // cancelled
        }
        await zip.stream.pipeTo(await handle.createWritable());
      } else {
        const blob = await new Response(zip.stream, { headers: { "Content-Type": "application/zip" } }).blob();
        const url = URL.createObjectURL(blob);
        const a = document.createElement("a");
        a.href = url;
        a.download = zip.fileName;
        a.rel = "noopener";
        document.body.appendChild(a);
        a.click();
        a.remove();
        setTimeout(() => URL.revokeObjectURL(url), 60_000);
      }
      setDone({ fileName: zip.fileName, count: rows.length });
    } catch (err) {
      setError(err instanceof Error && /memory|allocation|Array buffer/i.test(err.message) ? "Your browser ran out of memory. Pick fewer layouts and download them one at a time." : "Couldn't build the zip. Try again, or pick fewer layouts.");
    } finally {
      setBusy(null);
    }
  }

  const packIssue = (field: string) => issueFor("", field);

  return (
    <div className="flex flex-col gap-6" data-testid="engine-packager">
      {/* 1. Drop zone */}
      <section aria-labelledby="drop-h" className="flex flex-col gap-3">
        <h2 id="drop-h" className="font-display text-lg font-semibold">
          <span className="tabular text-ax-muted">1</span> Add your WAVs
        </h2>
        <div
          onDragOver={(e) => {
            e.preventDefault();
            setDragging(true);
          }}
          onDragLeave={() => setDragging(false)}
          onDrop={(e) => {
            e.preventDefault();
            setDragging(false);
            void addFiles([...e.dataTransfer.files].map((file) => ({ file, name: file.name })));
          }}
          className={clsx(
            "flex flex-col items-center gap-3 rounded-xl border border-dashed px-4 py-8 text-center transition-colors",
            dragging ? "border-ax-signal bg-ax-signal/5" : "border-ax-border bg-ax-dark",
          )}
          data-testid="packager-dropzone"
        >
          <p className="text-sm text-ax-white">Drop WAV files or a .zip of WAVs here</p>
          <p className="text-xs text-ax-muted">
            Everything is processed in your browser. Your files aren&apos;t uploaded or stored anywhere.
          </p>
          <div className="flex flex-wrap justify-center gap-2">
            <label className="cursor-pointer rounded-md bg-ax-signal px-4 py-2 text-sm font-semibold hover:bg-ax-signal/90">
              Choose files
              <input type="file" multiple accept=".wav,.zip,audio/wav,audio/x-wav,application/zip" className="sr-only" onChange={(e) => { void fromInput(e.target.files); e.target.value = ""; }} data-testid="packager-input" disabled={!!busy} />
            </label>
            <label className="cursor-pointer rounded-md border border-ax-border px-4 py-2 text-sm hover:border-ax-silver">
              Choose a folder
              <input
                type="file"
                className="sr-only"
                onChange={(e) => { void fromInput(e.target.files); e.target.value = ""; }}
                disabled={!!busy}
                {...({ webkitdirectory: "", directory: "" } as Record<string, string>)}
              />
            </label>
          </div>
          <p className="tabular text-xs text-ax-muted">Up to {MAX_PACKAGER_FILES} WAVs, 50 MB each (the same limits as AUXDROP packs).</p>
        </div>
        {busy && <p role="status" className="text-sm text-ax-silver">{busy}</p>}
        {packIssue("files") && <p role="alert" className="text-sm text-status-error">{packIssue("files")}</p>}
        {skipped.length > 0 && (
          <details className="rounded-md border border-ax-border bg-ax-dark px-3 py-2 text-sm" data-testid="packager-skipped">
            <summary className="cursor-pointer text-status-warning">
              {skipped.length} file{skipped.length === 1 ? "" : "s"} skipped
            </summary>
            <ul className="mt-2 flex flex-col gap-1 text-xs text-ax-silver">
              {skipped.map((s, i) => (
                <li key={i}>
                  <span className="font-mono">{s.name}</span>: {s.reason}
                </li>
              ))}
            </ul>
            <button type="button" onClick={() => setSkipped([])} className="mt-2 text-xs underline">Clear</button>
          </details>
        )}
      </section>

      {/* 2. Names and folders */}
      {rows.length > 0 && (
        <section aria-labelledby="files-h" className="flex flex-col gap-3">
          <div className="flex flex-wrap items-baseline justify-between gap-2">
            <h2 id="files-h" className="font-display text-lg font-semibold">
              <span className="tabular text-ax-muted">2</span> Names, folders, and UCS
            </h2>
            <p className="tabular text-xs text-ax-muted" data-testid="packager-count">
              {rows.length} file{rows.length === 1 ? "" : "s"} · {formatBytes(totalBytes)}
            </p>
          </div>
          <p className="text-sm text-ax-silver">
            Add a UCS CatID (e.g. <span className="font-mono">UIClick</span>, <span className="font-mono">AMBForest</span>) to get{" "}
            <span className="font-mono">CatID_FXName_Creator_Pack.wav</span> names. Loop points come from each file&apos;s{" "}
            <span className="font-mono">smpl</span> chunk; files without one loop end to end when marked Loop.
          </p>
          <div className="flex flex-wrap items-end gap-2">
            <label className="flex flex-col gap-1 text-xs text-ax-silver">
              Put every file in folder
              <input className={clsx(inputClass, "w-48")} placeholder="e.g. UI" maxLength={40} id="all-folder" onKeyDown={(e) => { if (e.key === "Enter") { e.preventDefault(); setAllFolders(e.currentTarget.value.trim()); } }} />
            </label>
            <button type="button" className="rounded-md border border-ax-border px-3 py-2 text-xs hover:border-ax-silver" onClick={() => setAllFolders((document.getElementById("all-folder") as HTMLInputElement | null)?.value.trim() ?? "")}>
              Apply
            </button>
            <button type="button" className="ml-auto rounded-md px-3 py-2 text-xs text-ax-muted hover:text-ax-white" onClick={() => { blobs.current.clear(); setRows([]); setDone(null); }}>
              Remove all
            </button>
          </div>
          <ul className="flex flex-col divide-y divide-ax-border rounded-xl border border-ax-border bg-ax-dark" data-testid="packager-files">
            {rows.map((r) => {
              const loop = r.loopable ? loopSeconds(r.loopStartSample ?? 0, r.loopEndSample ?? Math.round(r.durationSeconds * r.sampleRateHz), r.sampleRateHz) : null;
              const errs = ["displayName", "folder", "ucsCatId", "bpm", "key", "tags"].map((f) => issueFor(r.id, f)).filter(Boolean);
              return (
                <li key={r.id} className="flex flex-col gap-2 p-3" data-testid="packager-file">
                  <div className="flex flex-wrap items-baseline justify-between gap-2">
                    <span className="truncate font-mono text-xs text-ax-silver" title={r.sourceName}>{r.sourceName}</span>
                    <span className="tabular text-xs text-ax-muted">
                      {formatDuration(r.durationSeconds)} · {(r.sampleRateHz / 1000).toFixed(1)} kHz · {r.bitDepth}-bit · {r.channels === 1 ? "mono" : r.channels === 2 ? "stereo" : `${r.channels} ch`}
                      {r.loopStartSample !== null && " · smpl loop"}
                    </span>
                  </div>
                  <div className="grid gap-2 sm:grid-cols-[2fr_1fr_1fr_auto_auto]">
                    <input aria-label={`Name for ${r.sourceName}`} className={inputClass} value={r.displayName} maxLength={80} onChange={(e) => update(r.id, { displayName: e.target.value })} aria-invalid={!!issueFor(r.id, "displayName")} data-testid="packager-name" />
                    <input aria-label={`Folder for ${r.sourceName}`} className={inputClass} value={r.folder} placeholder="Folder" maxLength={40} onChange={(e) => update(r.id, { folder: e.target.value })} aria-invalid={!!issueFor(r.id, "folder")} data-testid="packager-folder" />
                    <input aria-label={`UCS CatID for ${r.sourceName}`} className={clsx(inputClass, "font-mono")} value={r.ucsCatId ?? ""} placeholder="UCS CatID" maxLength={16} onChange={(e) => update(r.id, { ucsCatId: e.target.value.trim() || null })} aria-invalid={!!issueFor(r.id, "ucsCatId")} data-testid="packager-ucs" />
                    <label className="flex items-center gap-1.5 text-xs text-ax-silver" title={loop ?? undefined}>
                      <input type="checkbox" checked={r.loopable} onChange={(e) => update(r.id, { loopable: e.target.checked })} data-testid="packager-loop" />
                      Loop
                    </label>
                    <button type="button" onClick={() => remove(r.id)} className="justify-self-start rounded-md px-2 text-xs text-ax-muted hover:text-status-error" aria-label={`Remove ${r.sourceName}`}>
                      Remove
                    </button>
                  </div>
                  <details className="text-xs text-ax-silver">
                    <summary className="cursor-pointer text-ax-muted">BPM, key, tags{loop ? ` · loop ${loop}` : ""}</summary>
                    <div className="mt-2 grid gap-2 sm:grid-cols-[100px_120px_1fr]">
                      <input aria-label={`BPM for ${r.sourceName}`} inputMode="numeric" className={clsx(inputClass, "tabular")} placeholder="BPM" value={r.bpm ?? ""} onChange={(e) => update(r.id, { bpm: e.target.value.trim() ? Number(e.target.value) : null })} />
                      <input aria-label={`Key for ${r.sourceName}`} className={inputClass} placeholder="Key (F# minor)" value={r.musicalKey ?? ""} maxLength={12} onChange={(e) => update(r.id, { musicalKey: e.target.value.trim() || null })} />
                      <input aria-label={`Tags for ${r.sourceName}`} className={inputClass} placeholder="Tags, separated by ;" defaultValue={(r.tags ?? []).join("; ")} onBlur={(e) => update(r.id, { tags: e.target.value.split(/[;|,]/).map((t) => t.trim().toLowerCase()).filter(Boolean) })} />
                    </div>
                  </details>
                  {errs.length > 0 && (
                    <p role="alert" className="text-xs text-status-error">{errs.join(" ")}</p>
                  )}
                </li>
              );
            })}
          </ul>
        </section>
      )}

      {/* 3. Pack details + layouts */}
      <section aria-labelledby="pack-h" className="flex flex-col gap-3">
        <h2 id="pack-h" className="font-display text-lg font-semibold">
          <span className="tabular text-ax-muted">{rows.length ? 3 : 2}</span> Pack details and layouts
        </h2>
        <div className="grid gap-3 sm:grid-cols-2">
          <label className="flex flex-col gap-1 text-sm">
            Pack name
            <input className={inputClass} value={meta.title} maxLength={80} onChange={(e) => setMeta({ ...meta, title: e.target.value })} aria-invalid={!!packIssue("title")} data-testid="packager-title" />
            {packIssue("title") && <span role="alert" className="text-xs text-status-error">{packIssue("title")}</span>}
          </label>
          <label className="flex flex-col gap-1 text-sm">
            Your name or studio
            <input className={inputClass} value={meta.creator} maxLength={60} onChange={(e) => setMeta({ ...meta, creator: e.target.value })} aria-invalid={!!packIssue("creator")} data-testid="packager-creator" />
            {packIssue("creator") ? <span role="alert" className="text-xs text-status-error">{packIssue("creator")}</span> : <span className="text-xs text-ax-muted">Used as the UCS CreatorID and in LICENSE.txt.</span>}
          </label>
          <label className="flex flex-col gap-1 text-sm">
            License
            <select className={inputClass} value={meta.licenseType} onChange={(e) => setMeta({ ...meta, licenseType: e.target.value as LicenseType })} data-testid="packager-license">
              {LICENSE_TYPES.map((t) => (
                <option key={t} value={t}>{LICENSE_LABELS[t].label}</option>
              ))}
            </select>
          </label>
          <label className="flex flex-col gap-1 text-sm">
            License notes <span className="text-xs text-ax-muted">{meta.licenseType === "custom" ? "(required)" : "(optional)"}</span>
            <input className={inputClass} value={meta.licenseNotes} maxLength={2000} onChange={(e) => setMeta({ ...meta, licenseNotes: e.target.value })} aria-invalid={!!packIssue("license")} />
            {packIssue("license") && <span role="alert" className="text-xs text-status-error">{packIssue("license")}</span>}
          </label>
        </div>
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-2 text-sm">Layouts in the zip</legend>
          <div className="grid gap-2 sm:grid-cols-2 lg:grid-cols-3">
            {PACKAGE_TARGETS.map((t) => {
              const on = targets.includes(t);
              return (
                <label key={t} className={clsx("flex cursor-pointer items-start gap-2 rounded-lg border p-3 text-sm", on ? "border-ax-signal bg-ax-signal/5" : "border-ax-border bg-ax-dark")}>
                  <input type="checkbox" className="mt-0.5" checked={on} onChange={(e) => setTargets((ts) => (e.target.checked ? [...ts, t] : ts.filter((x) => x !== t)))} data-testid={`packager-target-${t}`} />
                  <span className="flex flex-col">
                    <span className="font-medium">{PACKAGE_LABELS[t].label}</span>
                    <span className="text-xs text-ax-muted">{PACKAGE_LABELS[t].hint}</span>
                  </span>
                </label>
              );
            })}
          </div>
          {packIssue("targets") && <p role="alert" className="text-xs text-status-error">{packIssue("targets")}</p>}
        </fieldset>
      </section>

      {/* 4. Download */}
      <section aria-labelledby="dl-h" className="flex flex-col gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <button type="button" onClick={download} disabled={!!busy} className="rounded-md bg-ax-signal px-5 py-2.5 text-sm font-semibold hover:bg-ax-signal/90 disabled:opacity-60" data-testid="packager-download" id="dl-h">
            Download zip
          </button>
          <p className="text-xs text-ax-muted">Free, no account, no watermark.</p>
        </div>
        {showIssues && issues.length > 0 && (
          <p role="alert" className="text-sm text-status-error" data-testid="packager-issues">
            Fix {issues.length === 1 ? "the highlighted field" : `${issues.length} highlighted fields`} first.
          </p>
        )}
        {error && <p role="alert" className="text-sm text-status-error">{error}</p>}
      </section>

      {done && (
        <section className="flex flex-col gap-3 rounded-xl border border-ax-signal/40 bg-ax-dark p-5" data-testid="packager-done" aria-live="polite">
          <h2 className="font-display text-lg font-semibold">
            <span className="font-mono text-sm text-ax-silver">{done.fileName}</span> is downloading.
          </h2>
          <p className="text-sm text-ax-silver">
            Want to sell it? List this pack on AUXDROP and keep {keep(STANDARD_FEE_BPS)} of every sale ({keep(PRO_FEE_BPS)} with Creator Pro), or give it
            away free. Buyers get these same layouts generated from your WAVs, and studios can hire you from the pack page.
          </p>
          <ol className="list-decimal pl-5 text-sm text-ax-silver">
            <li>Publish one or two of these sounds as projects (they become the pack&apos;s previews).</li>
            <li>List the pack, then open <strong>Files &amp; pricing</strong> and upload the WAVs from the zip.</li>
            <li>Import <span className="font-mono">{IMPORT_SHEET}</span> from the zip to keep every name, folder, UCS CatID, and loop setting.</li>
          </ol>
          <div className="flex flex-wrap gap-2">
            <Link href="/packs/new" className="rounded-md bg-ax-signal px-4 py-2 text-sm font-semibold hover:bg-ax-signal/90" data-testid="packager-publish">
              Publish on AUXDROP
            </Link>
            <Link href="/publish" className="rounded-md border border-ax-border px-4 py-2 text-sm hover:border-ax-silver">
              Publish a preview project first
            </Link>
          </div>
        </section>
      )}
    </div>
  );
}
