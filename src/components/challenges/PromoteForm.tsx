"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import clsx from "clsx";
import { preparePromotionAction, promoteEntryAction } from "@/app/challenges/actions";
import { Field, inputClass } from "@/components/forms/Field";
import { fieldErrors as zodFieldErrors } from "@/lib/auth/schemas";
import { CATEGORY_LABELS, PROJECT_CATEGORIES, type ChallengeEntry, type ProjectCategory } from "@/lib/types";
import { normalizeImageType, validateImageFile } from "@/lib/validation/audio";
import { promoteMetadataSchema } from "@/lib/validation/challenge";
import { parseTags } from "@/lib/validation/publish";
import { uploadToTarget } from "@/lib/upload-client";

/**
 * Turns the creator's entry into a portfolio project. The entry's audio is
 * reused as-is (no re-upload); the creator adds cover artwork and details.
 */
export function PromoteForm({
  entry,
  challengeSlug,
  defaultCategory,
  onCancel,
}: {
  entry: ChallengeEntry;
  challengeSlug: string;
  defaultCategory: ProjectCategory;
  onCancel: () => void;
}) {
  const router = useRouter();
  const [title, setTitle] = useState(entry.title);
  const [category, setCategory] = useState<string>(defaultCategory);
  const [description, setDescription] = useState(entry.notes);
  const [tags, setTags] = useState("");
  const [bpm, setBpm] = useState("");
  const [artwork, setArtwork] = useState<File | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [status, setStatus] = useState<string | null>(null);
  const preview = useMemo(() => (artwork ? URL.createObjectURL(artwork) : null), [artwork]);
  useEffect(() => () => void (preview && URL.revokeObjectURL(preview)), [preview]);

  function onArtwork(file: File | undefined) {
    setArtwork(null);
    if (!file) return;
    const v = validateImageFile({ type: normalizeImageType(file.type), size: file.size });
    if (!v.ok) return setErrors((e) => ({ ...e, artwork: v.error }));
    setErrors((e) => ({ ...e, artwork: "" }));
    setArtwork(file);
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    const meta = promoteMetadataSchema.safeParse({
      title,
      description,
      category: category || undefined,
      genres: parseTags(tags),
      bpm: bpm.trim() === "" ? null : Number(bpm),
    });
    const next: Record<string, string> = meta.success ? {} : zodFieldErrors(meta.error);
    if (next.bpm) next.bpm = "BPM must be a whole number from 20 to 400";
    if (next.category) next.category = "Pick a channel";
    if (!artwork) next.artwork = errors.artwork || "Add cover artwork";
    if (Object.keys(next).length || !meta.success || !artwork) return setErrors(next);
    setErrors({});
    setBusy(true);
    try {
      const projectId = crypto.randomUUID();
      const type = normalizeImageType(artwork.type);
      setStatus("Uploading artwork…");
      const prep = await preparePromotionAction(entry.id, { projectId, artwork: { name: artwork.name, type, size: artwork.size } });
      if (!prep.ok) {
        setErrors({ ...(prep.fieldErrors ?? {}), _form: prep.error });
        setStatus(null);
        return;
      }
      await uploadToTarget(prep.target, artwork, type);
      setStatus("Adding to your portfolio…");
      const res = await promoteEntryAction(
        { submissionId: entry.id, projectId, artworkPath: prep.target.path, metadata: meta.data },
        challengeSlug,
      );
      if (!res.ok) {
        setErrors({ ...(res.fieldErrors ?? {}), _form: res.error });
        setStatus(null);
        return;
      }
      router.push(`/projects/${res.slug}`);
      router.refresh();
    } catch (err) {
      console.error(err);
      setErrors({ _form: "Upload failed. Check your connection and try again." });
      setStatus(null);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={onSubmit} noValidate data-testid="promote-form" className="flex flex-col gap-4 border-t border-ax-border pt-4">
      <p className="text-sm text-ax-silver">
        Your entry audio is reused as the project&apos;s main track, and its AI disclosure (<span className="text-ax-white">{entry.aiDisclosure}</span>) carries over.
      </p>
      <div className="grid gap-4 sm:grid-cols-[140px_1fr]">
        <div className="flex flex-col gap-2">
          <div className="grid aspect-square place-items-center overflow-hidden rounded-md border border-dashed border-ax-border bg-ax-black">
            {preview ? (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={preview} alt="Artwork preview" className="h-full w-full object-cover" />
            ) : (
              <span className="px-2 text-center text-xs text-ax-muted">Square artwork</span>
            )}
          </div>
          <Field id="promote-artwork" label="Cover artwork" error={errors.artwork || undefined} hint="JPEG, PNG, WebP · 5 MB">
            <input
              id="promote-artwork"
              type="file"
              accept="image/jpeg,image/png,image/webp"
              aria-invalid={!!errors.artwork}
              onChange={(e) => onArtwork(e.target.files?.[0])}
              className="w-full text-xs text-ax-silver file:mr-2 file:rounded-md file:border-0 file:bg-ax-border file:px-2 file:py-1 file:text-xs file:font-semibold file:text-ax-white"
            />
          </Field>
        </div>
        <div className="flex flex-col gap-3">
          <Field id="promote-title" label="Project title" error={errors.title}>
            <input id="promote-title" value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} className={inputClass} />
          </Field>
          <div className="grid gap-3 sm:grid-cols-[1fr_110px]">
            <Field id="promote-category" label="Channel" error={errors.category}>
              <select id="promote-category" value={category} onChange={(e) => setCategory(e.target.value)} className={inputClass}>
                {PROJECT_CATEGORIES.map((c) => (
                  <option key={c} value={c}>{CATEGORY_LABELS[c]}</option>
                ))}
              </select>
            </Field>
            <Field id="promote-bpm" label="BPM" error={errors.bpm}>
              <input id="promote-bpm" inputMode="numeric" value={bpm} onChange={(e) => setBpm(e.target.value)} className={clsx(inputClass, "tabular")} />
            </Field>
          </div>
          <Field id="promote-tags" label="Tags" hint="Comma-separated, up to 8" error={errors.genres}>
            <input id="promote-tags" value={tags} onChange={(e) => setTags(e.target.value)} className={inputClass} />
          </Field>
        </div>
      </div>
      <Field id="promote-description" label="Description" error={errors.description}>
        <textarea id="promote-description" rows={3} maxLength={2000} value={description} onChange={(e) => setDescription(e.target.value)} className={inputClass} />
      </Field>
      {errors._form && (
        <p role="alert" data-testid="promote-error" className="rounded-md border border-status-error/40 bg-status-error/10 px-3 py-2 text-sm text-status-error">
          {errors._form}
        </p>
      )}
      <div className="flex items-center justify-end gap-3">
        {status && <p className="text-sm text-ax-silver" aria-live="polite">{status}</p>}
        <button type="button" onClick={onCancel} className="rounded-md px-3 py-2 text-sm font-semibold text-ax-silver hover:text-ax-white">
          Cancel
        </button>
        <button type="submit" disabled={busy} className="rounded-md bg-ax-signal px-4 py-2 text-sm font-semibold hover:bg-ax-signal/90 disabled:opacity-60">
          {busy ? "Adding…" : "Add to portfolio"}
        </button>
      </div>
    </form>
  );
}
