"use client";

import { useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import clsx from "clsx";
import {
  confirmPackFilesAction,
  editPackFileAction,
  importPackMetadataAction,
  preparePackFilesAction,
  removePackFileAction,
  setPackPriceAction,
} from "@/app/packs/[slug]/files/actions";
import { uploadToTarget } from "@/lib/upload-client";
import { dollarsToCents, formatUsd } from "@/lib/commerce/fees";
import { formatBytes, loopSeconds } from "@/lib/packaging/format";
import { formatDuration } from "@/lib/validation/audio";
import { inputClass } from "@/components/forms/Field";
import type { PackFile, PayoutStatus } from "@/lib/types";
import { metadataTemplateCsv, MAX_IMPORT_BYTES, type ImportError } from "@/lib/pack-files/metadata-import";

type Mode = "none" | "free" | "paid";

export function PackFilesManager({
  packId,
  packSlug,
  initialPriceCents,
  files,
  storageLimit,
  payout,
  paymentsMode,
  layouts,
}: {
  packId: string;
  packSlug: string;
  initialPriceCents: number | null;
  files: PackFile[];
  storageLimit: number;
  payout: PayoutStatus;
  paymentsMode: "stripe" | "demo" | "off";
  layouts: { target: string; label: string; hint: string }[];
}) {
  const router = useRouter();
  const [mode, setMode] = useState<Mode>(initialPriceCents === null ? "none" : initialPriceCents === 0 ? "free" : "paid");
  const [price, setPrice] = useState(initialPriceCents && initialPriceCents > 0 ? (initialPriceCents / 100).toFixed(2) : "");
  const [priceMsg, setPriceMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [uploading, setUploading] = useState<string | null>(null);
  const [uploadMsg, setUploadMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const [folder, setFolder] = useState("");
  const [importing, setImporting] = useState(false);
  const [importMsg, setImportMsg] = useState<{ ok: boolean; text: string; errors?: ImportError[] } | null>(null);

  async function onMetadata(file: File | undefined) {
    if (!file) return;
    setImportMsg(null);
    if (file.size > MAX_IMPORT_BYTES) return setImportMsg({ ok: false, text: "The file is over 256 KB." });
    setImporting(true);
    try {
      const res = await importPackMetadataAction({ packId, fileName: file.name, text: await file.text() });
      if (res.ok) {
        setImportMsg({ ok: true, text: `Updated ${res.updated} file${res.updated === 1 ? "" : "s"}.` });
        router.refresh();
      } else {
        setImportMsg({ ok: false, text: res.error, errors: "importErrors" in res ? res.importErrors : undefined });
      }
    } catch {
      setImportMsg({ ok: false, text: "Import failed. Check your connection and try again." });
    } finally {
      setImporting(false);
    }
  }

  function downloadTemplate() {
    const url = URL.createObjectURL(new Blob([metadataTemplateCsv(files)], { type: "text/csv" }));
    const a = document.createElement("a");
    a.href = url;
    a.download = `${packSlug}-metadata.csv`;
    a.click();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
  const used = files.reduce((n, f) => n + f.fileSizeBytes, 0);

  async function savePrice(e: React.FormEvent) {
    e.preventDefault();
    setPriceMsg(null);
    const cents = mode === "none" ? null : mode === "free" ? 0 : dollarsToCents(price);
    if (mode === "paid" && (cents === null || cents < 100)) return setPriceMsg({ ok: false, text: "Enter a price of $1 or more." });
    const res = await setPackPriceAction({ packId, priceCents: cents });
    setPriceMsg(res.ok ? { ok: true, text: cents === null ? "Not sold on AUXDROP." : `Saved: ${formatUsd(cents)}.` } : { ok: false, text: res.error });
    if (res.ok) router.refresh();
  }

  async function onFiles(list: FileList | null) {
    if (!list?.length) return;
    const picked = [...list].slice(0, 50);
    setUploadMsg(null);
    setUploading(`Preparing ${picked.length} file${picked.length === 1 ? "" : "s"}…`);
    try {
      const withIds = picked.map((f) => ({ file: f, fileId: crypto.randomUUID() }));
      const prep = await preparePackFilesAction({
        packId,
        files: withIds.map(({ file, fileId }) => ({ fileId, name: file.name, size: file.size, type: file.type || "audio/wav" })),
      });
      if (!prep.ok) return setUploadMsg({ ok: false, text: prep.error });
      let i = 0;
      for (const { file, fileId } of withIds) {
        setUploading(`Uploading ${++i} of ${withIds.length}: ${file.name}`);
        const target = prep.targets.find((t) => t.slot === fileId)!;
        await uploadToTarget(target, file, "audio/wav");
      }
      setUploading("Checking the files…");
      const done = await confirmPackFilesAction({ packId, files: withIds.map(({ file, fileId }) => ({ fileId, name: file.name, folder })) });
      if (!done.ok) return setUploadMsg({ ok: false, text: done.error });
      setUploadMsg({
        ok: done.rejected.length === 0,
        text: `Added ${done.added} file${done.added === 1 ? "" : "s"}.${done.rejected.length ? ` Skipped: ${done.rejected.join("; ")}` : ""}`,
      });
      router.refresh();
    } catch {
      setUploadMsg({ ok: false, text: "Upload failed. Check your connection and try again." });
    } finally {
      setUploading(null);
    }
  }

  const card = "flex flex-col gap-3 rounded-xl border border-ax-border bg-ax-dark p-5";
  const needsPayout = mode === "paid" && !payout.chargesEnabled;

  return (
    <div className="flex flex-col gap-6">
      <section className={card} aria-labelledby="price-h">
        <h2 id="price-h" className="font-display text-lg font-semibold">Price</h2>
        <form onSubmit={savePrice} className="flex flex-col gap-3">
          <div className="flex flex-wrap gap-2" role="radiogroup" aria-label="How this pack is offered on AUXDROP">
            {(
              [
                ["none", "Not sold on AUXDROP"],
                ["free", "Free download"],
                ["paid", "Paid"],
              ] as const
            ).map(([m, label]) => (
              <label key={m} className={clsx("cursor-pointer rounded-full border px-3 py-1.5 text-sm", mode === m ? "border-ax-signal bg-ax-signal/15" : "border-ax-border text-ax-silver hover:border-ax-silver")}>
                <input type="radio" className="sr-only" name="price-mode" checked={mode === m} onChange={() => setMode(m)} data-testid={`price-mode-${m}`} />
                {label}
              </label>
            ))}
          </div>
          {mode === "paid" && (
            <label className="flex max-w-[200px] flex-col gap-1 text-sm">
              <span>Price (USD, $1 to $1,000)</span>
              <input value={price} onChange={(e) => setPrice(e.target.value)} inputMode="decimal" placeholder="12.00" className={clsx(inputClass, "tabular")} data-testid="price-input" />
            </label>
          )}
          {needsPayout && (
            <p className="text-sm text-status-warning" data-testid="payout-needed">
              Buyers can&apos;t check out until you <Link href="/account/selling" className="underline">connect payouts</Link>.
              {paymentsMode === "off" ? " Payments also need to be switched on for the site." : ""}
            </p>
          )}
          <div className="flex items-center gap-3">
            <button type="submit" className="rounded-md bg-ax-signal px-4 py-2 text-sm font-semibold hover:bg-ax-signal/90" data-testid="save-price">
              Save price
            </button>
            {priceMsg && (
              <p role="status" className={clsx("text-sm", priceMsg.ok ? "text-status-success" : "text-status-error")} data-testid="price-msg">
                {priceMsg.text}
              </p>
            )}
          </div>
        </form>
      </section>

      <section className={card} aria-labelledby="files-h">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="files-h" className="font-display text-lg font-semibold">Files</h2>
          <p className="tabular text-xs text-ax-muted">
            {files.length} / 200 files · {formatBytes(used)} of {formatBytes(storageLimit)}
          </p>
        </div>
        <p className="text-sm text-ax-silver">
          WAV only, up to 50 MB each. AUXDROP reads the format and any loop points (smpl chunk) from each file. Set a UCS category
          (e.g. <span className="font-mono">UIClick</span>) to get UCS file names in downloads.
        </p>
        <div className="flex flex-wrap items-end gap-3">
          <label className="flex flex-col gap-1 text-sm">
            <span>Put new files in folder <span className="text-ax-muted">(optional)</span></span>
            <input value={folder} onChange={(e) => setFolder(e.target.value)} maxLength={40} placeholder="Impacts" className={inputClass} />
          </label>
          <label className={clsx("cursor-pointer rounded-md bg-ax-signal px-4 py-2 text-sm font-semibold hover:bg-ax-signal/90", uploading && "pointer-events-none opacity-50")}>
            Add WAV files
            <input type="file" accept=".wav,audio/wav,audio/x-wav" multiple className="sr-only" onChange={(e) => onFiles(e.target.files)} data-testid="pack-file-input" disabled={!!uploading} />
          </label>
        </div>
        {uploading && <p role="status" className="text-sm text-ax-silver">{uploading}</p>}
        {uploadMsg && (
          <p role="status" className={clsx("text-sm", uploadMsg.ok ? "text-status-success" : "text-status-warning")} data-testid="upload-msg">
            {uploadMsg.text}
          </p>
        )}
        {files.length > 0 ? (
          <ul className="flex flex-col divide-y divide-ax-border" data-testid="pack-file-list">
            {files.map((f) => (
              <FileRow key={f.id} f={f} onChanged={() => router.refresh()} />
            ))}
          </ul>
        ) : (
          <p className="text-sm text-ax-muted">No files yet.</p>
        )}
      </section>

      {files.length > 0 && (
        <section className={card} aria-labelledby="meta-h" data-testid="metadata-import">
          <h2 id="meta-h" className="font-display text-lg font-semibold">Bulk metadata</h2>
          <p className="text-sm text-ax-silver">
            Upload a <span className="font-mono">manifest.json</span> or CSV to set names, folders, UCS CatIDs, loop flags, order, BPM, key, and tags for many
            files at once. Rows match files by their uploaded file name; empty cells keep the current value. Every row is checked first: if any row has a
            problem, nothing is saved.
          </p>
          <div className="flex flex-wrap items-center gap-3">
            <label className={clsx("cursor-pointer rounded-md border border-ax-border px-4 py-2 text-sm font-semibold hover:border-ax-silver", importing && "pointer-events-none opacity-50")}>
              {importing ? "Checking…" : "Upload manifest.json or CSV"}
              <input
                type="file"
                accept=".json,.csv,application/json,text/csv"
                className="sr-only"
                data-testid="metadata-input"
                disabled={importing}
                onChange={(e) => {
                  void onMetadata(e.target.files?.[0]);
                  e.target.value = "";
                }}
              />
            </label>
            <button type="button" onClick={downloadTemplate} className="text-sm font-semibold text-ax-signal hover:underline" data-testid="metadata-template">
              Download CSV template
            </button>
          </div>
          {importMsg && (
            <div role="status" data-testid="metadata-msg" className={clsx("text-sm", importMsg.ok ? "text-status-success" : "text-status-warning")}>
              <p>{importMsg.text}</p>
              {importMsg.errors && importMsg.errors.length > 0 && (
                <ul className="mt-2 flex max-h-60 flex-col gap-1 overflow-y-auto text-xs text-ax-silver" data-testid="metadata-errors">
                  {importMsg.errors.slice(0, 100).map((er, i) => (
                    <li key={i}>
                      <span className="tabular text-ax-white">{er.row === 0 ? "File" : `Row ${er.row}`}</span>
                      {er.field ? <span className="text-ax-muted"> · {er.field}</span> : null}: {er.message}
                    </li>
                  ))}
                  {importMsg.errors.length > 100 && <li>…and {importMsg.errors.length - 100} more.</li>}
                </ul>
              )}
            </div>
          )}
        </section>
      )}

      {files.length > 0 && (
        <section className={card} aria-labelledby="dl-h">
          <h2 id="dl-h" className="font-display text-lg font-semibold">What buyers download</h2>
          <p className="text-sm text-ax-silver">
            Check each layout yourself. Only add a &quot;Creator-tested&quot; label (Edit pack) for an engine you&apos;ve actually tested these files in.
          </p>
          <ul className="grid gap-2 sm:grid-cols-2">
            {layouts.map((l) => (
              <li key={l.target}>
                <a href={`/api/packs/${packSlug}/download?target=${l.target}`} className="flex flex-col rounded-lg border border-ax-border px-3 py-2 hover:border-ax-silver" data-testid={`download-${l.target}`}>
                  <span className="text-sm font-semibold">{l.label} (.zip)</span>
                  <span className="text-xs text-ax-muted">{l.hint}</span>
                </a>
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

function FileRow({ f, onChanged }: { f: PackFile; onChanged: () => void }) {
  const [v, setV] = useState({ displayName: f.displayName, folder: f.folder, ucsCatId: f.ucsCatId ?? "", loopable: f.loopable, sortOrder: f.sortOrder });
  const [msg, setMsg] = useState<string | null>(null);
  const dirty = v.displayName !== f.displayName || v.folder !== f.folder || v.ucsCatId !== (f.ucsCatId ?? "") || v.loopable !== f.loopable;
  const loop = f.loopable ? loopSeconds(f.loopStartSample ?? 0, f.loopEndSample, f.sampleRateHz) : null;

  async function save() {
    const res = await editPackFileAction({ fileId: f.id, ...v });
    setMsg(res.ok ? null : res.error);
    if (res.ok) onChanged();
  }
  async function remove() {
    const res = await removePackFileAction(f.id);
    if (res.ok) onChanged();
    else setMsg(res.error);
  }

  return (
    <li className="flex flex-col gap-2 py-3" data-testid="pack-file">
      <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ax-silver">
        <span className="font-mono text-ax-white">{f.originalName}</span>
        <span className="tabular">{formatDuration(f.durationSeconds)}</span>
        <span className="tabular">{(f.sampleRateHz / 1000).toFixed(1)} kHz · {f.bitDepth}-bit · {f.channels === 1 ? "mono" : f.channels === 2 ? "stereo" : `${f.channels} ch`}</span>
        <span className="tabular">{formatBytes(f.fileSizeBytes)}</span>
        {f.loopEndSample !== null && <span className="tabular" data-testid="file-loop">loop points {loop ?? "set"}</span>}
        {f.bpm ? <span className="tabular" data-testid="file-bpm">{f.bpm} BPM</span> : null}
        {f.musicalKey ? <span data-testid="file-key">{f.musicalKey}</span> : null}
        {f.tags?.length ? <span data-testid="file-tags">{f.tags.join(", ")}</span> : null}
      </div>
      <div className="grid gap-2 sm:grid-cols-[minmax(0,1fr)_140px_120px_auto_auto] sm:items-center">
        <input aria-label="Name" value={v.displayName} onChange={(e) => setV({ ...v, displayName: e.target.value })} maxLength={80} className={inputClass} />
        <input aria-label="Folder" value={v.folder} onChange={(e) => setV({ ...v, folder: e.target.value })} maxLength={40} placeholder="Folder" className={inputClass} />
        <input aria-label="UCS CatID" value={v.ucsCatId} onChange={(e) => setV({ ...v, ucsCatId: e.target.value })} maxLength={16} placeholder="UCS CatID" className={clsx(inputClass, "font-mono")} />
        <label className="flex items-center gap-1.5 text-sm">
          <input type="checkbox" checked={v.loopable} onChange={(e) => setV({ ...v, loopable: e.target.checked })} /> Loop
        </label>
        <div className="flex gap-2">
          <button type="button" onClick={save} disabled={!dirty} className="rounded-md border border-ax-border px-3 py-1.5 text-sm font-semibold hover:border-ax-silver disabled:opacity-40">
            Save
          </button>
          <button type="button" onClick={remove} className="rounded-md border border-status-error/40 px-3 py-1.5 text-sm text-status-error hover:border-status-error" aria-label={`Remove ${f.displayName}`}>
            Remove
          </button>
        </div>
      </div>
      {msg && <p role="alert" className="text-xs text-status-error">{msg}</p>}
    </li>
  );
}
