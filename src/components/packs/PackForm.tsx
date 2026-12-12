"use client";

import { useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import Image from "next/image";
import clsx from "clsx";
import { deletePackAction, savePackAction } from "@/app/packs/actions";
import { Field, inputClass } from "@/components/forms/Field";
import {
  AI_DISCLOSURES,
  BIT_DEPTHS,
  CATEGORY_LABELS,
  ENGINE_LABELS,
  ENGINE_TARGETS,
  LICENSE_LABELS,
  LICENSE_TYPES,
  MAX_PACK_ITEMS,
  PACK_FILE_FORMATS,
  PROJECT_CATEGORIES,
  SAMPLE_RATES,
  type AiDisclosure,
  type EngineTarget,
  type LicenseType,
  type PackFileFormat,
  type ProjectCategory,
} from "@/lib/types";
import { formatSampleRate } from "@/lib/projects/specs";
import { latestTestDate, packSchema } from "@/lib/validation/pack";
import { fieldErrors as zodFieldErrors } from "@/lib/auth/schemas";
import { skipOptimizer } from "@/lib/image";

export interface PackFormProject {
  id: string;
  title: string;
  category: ProjectCategory;
  coverImageUrl: string;
  stemCount: number;
}

export interface PackFormValues {
  id: string | null;
  title: string;
  summary: string;
  description: string;
  category: ProjectCategory;
  storeUrl: string;
  priceLabel: string;
  licenseType: LicenseType;
  licenseNotes: string;
  aiDisclosure: AiDisclosure;
  fileCount: string;
  fileFormats: PackFileFormat[];
  sampleRateHz: string;
  bitDepth: string;
  loopable: "" | "yes" | "no";
  ucsNamed: boolean;
  itemIds: string[];
  deliverables: { target: EngineTarget; engineVersion: string; includes: string; testedOn: string; attested: boolean }[];
}

export const EMPTY_PACK: PackFormValues = {
  id: null,
  title: "",
  summary: "",
  description: "",
  category: "sfx",
  storeUrl: "",
  priceLabel: "",
  licenseType: "royalty_free_unlimited",
  licenseNotes: "",
  aiDisclosure: "Human-Performed",
  fileCount: "",
  fileFormats: ["wav"],
  sampleRateHz: "48000",
  bitDepth: "24",
  loopable: "",
  ucsNamed: false,
  itemIds: [],
  deliverables: [],
};

/**
 * Create / edit a pack listing. Previews are picked from the creator's own
 * published projects (no new uploads); downloads happen on their own store.
 */
export function PackForm({ projects, initial }: { projects: PackFormProject[]; initial: PackFormValues }) {
  const router = useRouter();
  const [v, setV] = useState<PackFormValues>(initial);
  const [rights, setRights] = useState(initial.id !== null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fe, setFe] = useState<Record<string, string>>({});
  const set = <K extends keyof PackFormValues>(k: K, val: PackFormValues[K]) => setV((x) => ({ ...x, [k]: val }));
  const byId = useMemo(() => new Map(projects.map((p) => [p.id, p])), [projects]);
  const maxDate = latestTestDate().slice(0, 10);

  function toggleItem(id: string) {
    setV((x) => {
      if (x.itemIds.includes(id)) return { ...x, itemIds: x.itemIds.filter((i) => i !== id) };
      if (x.itemIds.length >= MAX_PACK_ITEMS) return x;
      const next = [...x.itemIds, id];
      // First pick sets the category if the creator hasn't chosen one yet.
      return { ...x, itemIds: next, category: x.itemIds.length === 0 && !x.id ? (byId.get(id)?.category ?? x.category) : x.category };
    });
  }
  const move = (id: string, dir: -1 | 1) =>
    setV((x) => {
      const i = x.itemIds.indexOf(id);
      const j = i + dir;
      if (i < 0 || j < 0 || j >= x.itemIds.length) return x;
      const ids = [...x.itemIds];
      [ids[i], ids[j]] = [ids[j]!, ids[i]!];
      return { ...x, itemIds: ids };
    });

  function toggleEngine(t: EngineTarget) {
    setV((x) =>
      x.deliverables.some((d) => d.target === t)
        ? { ...x, deliverables: x.deliverables.filter((d) => d.target !== t) }
        : { ...x, deliverables: [...x.deliverables, { target: t, engineVersion: "", includes: "", testedOn: "", attested: false }] },
    );
  }
  const setDeliverable = (t: EngineTarget, patch: Partial<PackFormValues["deliverables"][number]>) =>
    setV((x) => ({ ...x, deliverables: x.deliverables.map((d) => (d.target === t ? { ...d, ...patch } : d)) }));

  function payload() {
    return {
      title: v.title,
      summary: v.summary,
      description: v.description,
      category: v.category,
      storeUrl: v.storeUrl.trim(),
      priceLabel: v.priceLabel,
      licenseType: v.licenseType,
      licenseNotes: v.licenseNotes,
      rightsConfirmed: rights,
      aiDisclosure: v.aiDisclosure,
      fileCount: v.fileCount ? Number(v.fileCount) : null,
      fileFormats: v.fileFormats,
      sampleRateHz: v.sampleRateHz ? Number(v.sampleRateHz) : null,
      bitDepth: v.bitDepth ? Number(v.bitDepth) : null,
      loopable: v.loopable === "" ? null : v.loopable === "yes",
      ucsNamed: v.ucsNamed,
      itemIds: v.itemIds,
      deliverables: v.deliverables,
    };
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setError(null);
    const pack = payload();
    const parsed = packSchema.safeParse(pack);
    if (!parsed.success) {
      const errs = zodFieldErrors(parsed.error);
      setFe(errs);
      setError(Object.values(errs)[0] ?? "Check the form.");
      return;
    }
    setFe({});
    setBusy(true);
    try {
      const res = await savePackAction({ packId: v.id, pack });
      if (!res.ok) {
        setError(res.error);
        setFe(res.fieldErrors ?? {});
        return;
      }
      router.push(`/packs/${res.slug}`);
      router.refresh();
    } catch {
      setError("Saving failed. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  async function onDelete() {
    if (!v.id || busy) return;
    if (!window.confirm("Delete this pack listing? Your projects stay in your portfolio.")) return;
    setBusy(true);
    const res = await deletePackAction(v.id);
    setBusy(false);
    if (!res.ok) return setError(res.error);
    router.push("/packs");
    router.refresh();
  }

  const section = "flex flex-col gap-4 rounded-xl border border-ax-border bg-ax-dark p-5";
  const err = (k: string) => fe[k];

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-6" data-testid="pack-form">
      <section className={section} aria-labelledby="pk-previews">
        <div>
          <h2 id="pk-previews" className="font-display text-lg font-semibold">Previews</h2>
          <p className="text-sm text-ax-silver">
            Pick 1 to {MAX_PACK_ITEMS} of your published projects. Visitors play them here; the first one&apos;s artwork is the pack cover.
            Projects with stems bring the stem mixer along.
          </p>
        </div>
        {projects.length === 0 ? (
          <p className="rounded-md border border-dashed border-ax-border p-4 text-sm text-ax-silver" data-testid="pack-no-projects">
            Publish a project first: packs are built from projects in your portfolio.{" "}
            <a href="/publish" className="font-semibold text-ax-white underline">Publish a project</a>
          </p>
        ) : (
          <ul className="grid gap-2 sm:grid-cols-2" aria-label="Your projects">
            {projects.map((p) => {
              const idx = v.itemIds.indexOf(p.id);
              const on = idx >= 0;
              return (
                <li key={p.id}>
                  <div className={clsx("flex items-center gap-3 rounded-lg border p-2", on ? "border-ax-signal bg-ax-signal/10" : "border-ax-border")}>
                    <label className="flex min-w-0 flex-1 cursor-pointer items-center gap-3">
                      <input type="checkbox" checked={on} onChange={() => toggleItem(p.id)} className="accent-[#FF3B30]" data-testid="pack-item-toggle" />
                      <span className="relative h-10 w-14 shrink-0 overflow-hidden rounded bg-ax-black">
                        <Image src={p.coverImageUrl} alt="" fill sizes="56px" className="object-cover" unoptimized={skipOptimizer(p.coverImageUrl)} />
                      </span>
                      <span className="min-w-0">
                        <span className="line-clamp-1 text-sm font-semibold">{p.title}</span>
                        <span className="text-xs text-ax-silver">
                          {CATEGORY_LABELS[p.category]}
                          {p.stemCount >= 2 ? ` · ${p.stemCount} stems` : ""}
                        </span>
                      </span>
                    </label>
                    {on && (
                      <span className="flex items-center gap-1">
                        <span className="tabular text-xs text-ax-muted">#{idx + 1}</span>
                        <button type="button" aria-label={`Move ${p.title} up`} onClick={() => move(p.id, -1)} className="rounded px-1 text-ax-silver hover:text-ax-white">↑</button>
                        <button type="button" aria-label={`Move ${p.title} down`} onClick={() => move(p.id, 1)} className="rounded px-1 text-ax-silver hover:text-ax-white">↓</button>
                      </span>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        )}
        {err("itemIds") && <p role="alert" className="text-xs text-status-error">{err("itemIds")}</p>}
      </section>

      <section className={section} aria-labelledby="pk-listing">
        <h2 id="pk-listing" className="font-display text-lg font-semibold">Listing</h2>
        <Field id="pk-title" label="Pack title" error={err("title")}>
          <input id="pk-title" value={v.title} onChange={(e) => set("title", e.target.value)} maxLength={100} className={inputClass} aria-invalid={!!err("title")} data-testid="pack-title" />
        </Field>
        <Field id="pk-summary" label="One-line summary" hint="Shown on cards and in search (200 characters)." error={err("summary")}>
          <input id="pk-summary" value={v.summary} onChange={(e) => set("summary", e.target.value)} maxLength={200} className={inputClass} />
        </Field>
        <Field id="pk-desc" label="Description" error={err("description")}>
          <textarea id="pk-desc" rows={4} value={v.description} onChange={(e) => set("description", e.target.value)} maxLength={4000} className={inputClass} />
        </Field>
        <div className="grid gap-4 sm:grid-cols-2">
          <Field id="pk-cat" label="Category">
            <select id="pk-cat" value={v.category} onChange={(e) => set("category", e.target.value as ProjectCategory)} className={inputClass}>
              {PROJECT_CATEGORIES.map((c) => <option key={c} value={c}>{CATEGORY_LABELS[c]}</option>)}
            </select>
          </Field>
          <Field id="pk-ai" label="AI disclosure">
            <select id="pk-ai" value={v.aiDisclosure} onChange={(e) => set("aiDisclosure", e.target.value as AiDisclosure)} className={inputClass}>
              {AI_DISCLOSURES.map((a) => <option key={a} value={a}>{a}</option>)}
            </select>
          </Field>
        </div>
      </section>

      <section className={section} aria-labelledby="pk-store">
        <div>
          <h2 id="pk-store" className="font-display text-lg font-semibold">Where to get it</h2>
          <p className="text-sm text-ax-silver">Link your own store (itch.io, Gumroad, your site), sell on AUXDROP with hosted files and engine layouts (set that up after saving, under Files &amp; pricing), or both.</p>
        </div>
        <div className="grid gap-4 sm:grid-cols-[minmax(0,1fr)_200px]">
          <Field id="pk-url" label={<>Store link (https) <span className="text-ax-muted">(optional)</span></>} error={err("storeUrl")}>
            <input id="pk-url" type="url" inputMode="url" placeholder="https://yourname.itch.io/pack" value={v.storeUrl} onChange={(e) => set("storeUrl", e.target.value)} maxLength={500} className={inputClass} aria-invalid={!!err("storeUrl")} data-testid="pack-store-url" />
          </Field>
          <Field id="pk-price" label={<>Price label <span className="text-ax-muted">(optional)</span></>} hint="As shown on your store, e.g. $12." error={err("priceLabel")}>
            <input id="pk-price" value={v.priceLabel} onChange={(e) => set("priceLabel", e.target.value)} maxLength={40} className={inputClass} />
          </Field>
        </div>
      </section>

      <section className={section} aria-labelledby="pk-license">
        <h2 id="pk-license" className="font-display text-lg font-semibold">License</h2>
        <fieldset className="flex flex-col gap-2">
          <legend className="sr-only">License type</legend>
          {LICENSE_TYPES.map((t) => (
            <label key={t} className={clsx("flex cursor-pointer gap-3 rounded-md border px-3 py-2", v.licenseType === t ? "border-ax-silver bg-ax-black" : "border-ax-border")}>
              <input type="radio" name="pk-license" checked={v.licenseType === t} onChange={() => set("licenseType", t)} className="mt-1 accent-[#FF3B30]" />
              <span className="flex flex-col">
                <span className="text-sm font-semibold">{LICENSE_LABELS[t].label}</span>
                <span className="text-xs text-ax-silver">{LICENSE_LABELS[t].hint}</span>
              </span>
            </label>
          ))}
        </fieldset>
        <Field id="pk-terms" label={v.licenseType === "custom" ? "Custom terms" : <>Extra terms <span className="text-ax-muted">(optional)</span></>} error={err("licenseNotes")}>
          <textarea id="pk-terms" rows={3} value={v.licenseNotes} onChange={(e) => set("licenseNotes", e.target.value)} maxLength={1000} className={inputClass} aria-invalid={!!err("licenseNotes")} />
        </Field>
      </section>

      <section className={section} aria-labelledby="pk-format">
        <div>
          <h2 id="pk-format" className="font-display text-lg font-semibold">What&apos;s in the download</h2>
          <p className="text-sm text-ax-silver">Plain facts about the files on your store. Shown as described by you.</p>
        </div>
        <fieldset className="flex flex-wrap gap-2">
          <legend className="mb-1.5 text-sm font-medium">Formats</legend>
          {PACK_FILE_FORMATS.map((f) => (
            <label key={f} className={clsx("cursor-pointer rounded-full border px-3 py-1 text-sm", v.fileFormats.includes(f) ? "border-ax-signal bg-ax-signal/15" : "border-ax-border text-ax-silver")}>
              <input
                type="checkbox"
                className="sr-only"
                checked={v.fileFormats.includes(f)}
                onChange={() => set("fileFormats", v.fileFormats.includes(f) ? v.fileFormats.filter((x) => x !== f) : [...v.fileFormats, f])}
              />
              {f.toUpperCase()}
            </label>
          ))}
        </fieldset>
        <div className="grid gap-4 sm:grid-cols-4">
          <Field id="pk-count" label="Files" error={err("fileCount")}>
            <input id="pk-count" type="number" min={1} max={10000} inputMode="numeric" value={v.fileCount} onChange={(e) => set("fileCount", e.target.value)} className={`${inputClass} tabular`} />
          </Field>
          <Field id="pk-sr" label="Sample rate">
            <select id="pk-sr" value={v.sampleRateHz} onChange={(e) => set("sampleRateHz", e.target.value)} className={inputClass}>
              <option value="">Not stated</option>
              {SAMPLE_RATES.map((r) => <option key={r} value={r}>{formatSampleRate(r)}</option>)}
            </select>
          </Field>
          <Field id="pk-bd" label="Bit depth">
            <select id="pk-bd" value={v.bitDepth} onChange={(e) => set("bitDepth", e.target.value)} className={inputClass}>
              <option value="">Not stated</option>
              {BIT_DEPTHS.map((b) => <option key={b} value={b}>{b}-bit</option>)}
            </select>
          </Field>
          <Field id="pk-loop" label="Loopable">
            <select id="pk-loop" value={v.loopable} onChange={(e) => set("loopable", e.target.value as PackFormValues["loopable"])} className={inputClass}>
              <option value="">Not stated</option>
              <option value="yes">Yes</option>
              <option value="no">No</option>
            </select>
          </Field>
        </div>
        <label className="flex items-center gap-2 text-sm">
          <input type="checkbox" checked={v.ucsNamed} onChange={(e) => set("ucsNamed", e.target.checked)} className="accent-[#FF3B30]" />
          Files follow UCS naming
        </label>
      </section>

      <section className={section} aria-labelledby="pk-tested">
        <div>
          <h2 id="pk-tested" className="font-display text-lg font-semibold">Creator-tested in <span className="text-sm font-normal text-ax-muted">(optional)</span></h2>
          <p className="text-sm text-ax-silver">
            Only add an engine or middleware if you loaded these files in it yourself. Each label needs the version and the date you
            tested. AUXDROP shows it as &ldquo;Creator-tested&rdquo;, never as a compatibility guarantee.
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          {ENGINE_TARGETS.map((t) => (
            <button
              key={t}
              type="button"
              onClick={() => toggleEngine(t)}
              aria-pressed={v.deliverables.some((d) => d.target === t)}
              data-testid={`pack-engine-toggle-${t}`}
              className={clsx("rounded-full border px-3 py-1 text-sm", v.deliverables.some((d) => d.target === t) ? "border-status-info bg-status-info/15" : "border-ax-border text-ax-silver")}
            >
              {ENGINE_LABELS[t]}
            </button>
          ))}
        </div>
        {v.deliverables.map((d) => (
          <fieldset key={d.target} className="grid gap-3 rounded-lg border border-ax-border p-3 sm:grid-cols-3" data-testid={`pack-deliverable-${d.target}`}>
            <legend className="px-1 text-sm font-semibold">{ENGINE_LABELS[d.target]}</legend>
            <label className="flex flex-col gap-1 text-sm">
              <span>Version tested</span>
              <input value={d.engineVersion} onChange={(e) => setDeliverable(d.target, { engineVersion: e.target.value })} maxLength={40} placeholder={d.target === "unity" ? "6.0" : d.target === "fmod" ? "2.03" : "5.4"} className={inputClass} data-testid="deliverable-version" />
            </label>
            <label className="flex flex-col gap-1 text-sm">
              <span>Date tested</span>
              <input type="date" max={maxDate} value={d.testedOn} onChange={(e) => setDeliverable(d.target, { testedOn: e.target.value })} className={inputClass} data-testid="deliverable-date" />
            </label>
            <label className="flex flex-col gap-1 text-sm">
              <span>What&apos;s included <span className="text-ax-muted">(optional)</span></span>
              <input value={d.includes} onChange={(e) => setDeliverable(d.target, { includes: e.target.value })} maxLength={200} placeholder="e.g. FMOD bank + events" className={inputClass} />
            </label>
            <label className="flex items-start gap-2 text-sm sm:col-span-3">
              <input type="checkbox" checked={d.attested} onChange={(e) => setDeliverable(d.target, { attested: e.target.checked })} className="mt-1 accent-[#FF3B30]" data-testid="deliverable-attest" />
              I loaded the files from my store download in {ENGINE_LABELS[d.target]} {d.engineVersion || "(version)"} and they worked.
            </label>
          </fieldset>
        ))}
        {Object.entries(fe).filter(([k]) => k.startsWith("deliverables")).slice(0, 1).map(([k, m]) => (
          <p key={k} role="alert" className="text-xs text-status-error">{m}</p>
        ))}
      </section>

      <label className="flex items-start gap-2 rounded-xl border border-ax-border bg-ax-dark p-4 text-sm">
        <input type="checkbox" checked={rights} onChange={(e) => setRights(e.target.checked)} className="mt-1 accent-[#FF3B30]" data-testid="pack-rights" />
        <span>
          I own, or have the right to license, every sound in this pack, and the store link delivers what this listing describes.
          {err("rightsConfirmed") && <span className="mt-1 block text-xs text-status-error">{err("rightsConfirmed")}</span>}
        </span>
      </label>

      {error && (
        <p role="alert" data-testid="pack-error" className="rounded-md border border-status-error/40 bg-status-error/10 px-3 py-2 text-sm text-status-error">
          {error}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-3">
        <button type="submit" disabled={busy || projects.length === 0} data-testid="pack-submit" className="rounded-full bg-ax-signal px-6 py-2.5 text-sm font-semibold hover:bg-ax-signal/90 disabled:opacity-60">
          {busy ? "Saving…" : v.id ? "Save pack" : "List pack"}
        </button>
        {v.id && (
          <button type="button" onClick={onDelete} disabled={busy} data-testid="pack-delete" className="rounded-full border border-status-error/50 px-4 py-2 text-sm font-semibold text-status-error hover:bg-status-error/10">
            Delete listing
          </button>
        )}
      </div>
    </form>
  );
}
