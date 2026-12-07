"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import { deleteChallengeAction, prepareChallengeCoverAction, saveChallengeAction } from "@/app/admin/actions";
import { Field, inputClass } from "@/components/forms/Field";
import { fieldErrors as zodFieldErrors } from "@/lib/auth/schemas";
import type { AdminChallenge } from "@/lib/moderation/service";
import { CATEGORY_LABELS, PROJECT_CATEGORIES } from "@/lib/types";
import { normalizeImageType, validateImageFile } from "@/lib/validation/audio";
import { challengeSchema } from "@/lib/validation/moderation";
import { uploadToTarget } from "@/lib/upload-client";

export const DEFAULT_RULES =
  "Free entry. One entry per creator. MP3, WAV, or FLAC up to 25 MB and 10 minutes. Disclose any AI use. Only submit audio you made or have the rights to share.";

/** ISO → value for <input type="datetime-local"> in the browser's time zone. */
export function toLocalInput(iso: string): string {
  const d = new Date(iso);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

/** datetime-local value (browser time zone) → ISO, or "" when empty/invalid. */
export function fromLocalInput(value: string): string {
  if (!value) return "";
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? "" : d.toISOString();
}

/** Create or edit a challenge (admin only; the server re-checks). */
export function ChallengeForm({ challenge }: { challenge: AdminChallenge | null }) {
  const router = useRouter();
  const [title, setTitle] = useState(challenge?.title ?? "");
  const [slug, setSlug] = useState(challenge?.slug ?? "");
  const [category, setCategory] = useState<string>(challenge?.category ?? "beat_production");
  const [prompt, setPrompt] = useState(challenge?.prompt ?? "");
  const [rules, setRules] = useState(challenge?.rules ?? DEFAULT_RULES);
  // Filled after mount so the server (UTC) and browser time zones never disagree during hydration.
  const [startsAt, setStartsAt] = useState("");
  const [endsAt, setEndsAt] = useState("");
  const [tz, setTz] = useState("");
  const [promotion, setPromotion] = useState(challenge?.allowPortfolioPromotion ?? true);
  const [cover, setCover] = useState<File | null>(null);
  const [removeCover, setRemoveCover] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const preview = useMemo(() => (cover ? URL.createObjectURL(cover) : null), [cover]);
  useEffect(() => () => void (preview && URL.revokeObjectURL(preview)), [preview]);

  useEffect(() => {
    const now = Date.now();
    setStartsAt(toLocalInput(challenge?.startsAt ?? new Date(now).toISOString()));
    setEndsAt(toLocalInput(challenge?.endsAt ?? new Date(now + 14 * 86400_000).toISOString()));
    setTz(Intl.DateTimeFormat().resolvedOptions().timeZone);
  }, [challenge]);

  function onCover(file: File | undefined) {
    setCover(null);
    if (!file) return;
    const v = validateImageFile({ type: normalizeImageType(file.type), size: file.size });
    if (!v.ok) return setErrors((e) => ({ ...e, cover: v.error }));
    setErrors((e) => ({ ...e, cover: "" }));
    setRemoveCover(false);
    setCover(file);
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    const parsed = challengeSchema.safeParse({
      title,
      slug,
      prompt,
      rules,
      category,
      startsAt: fromLocalInput(startsAt),
      endsAt: fromLocalInput(endsAt),
      allowPortfolioPromotion: promotion,
    });
    if (!parsed.success) return setErrors(zodFieldErrors(parsed.error));
    setErrors({});
    setBusy(true);
    try {
      let coverPath: string | null | undefined = removeCover ? null : undefined;
      if (cover) {
        const type = normalizeImageType(cover.type);
        const prep = await prepareChallengeCoverAction({ artwork: { name: cover.name, type, size: cover.size } });
        if (!prep.ok) return setErrors({ ...(prep.fieldErrors ?? {}), _form: prep.error });
        await uploadToTarget(prep.target, cover, type);
        coverPath = prep.target.path;
      }
      const res = await saveChallengeAction({ id: challenge?.id ?? null, challenge: parsed.data, coverPath });
      if (!res.ok) return setErrors({ ...(res.fieldErrors ?? {}), _form: res.error });
      router.push("/admin/challenges");
      router.refresh();
    } catch (err) {
      console.error(err);
      setErrors({ _form: "Saving failed. Check your connection and try again." });
    } finally {
      setBusy(false);
    }
  }

  async function onDelete() {
    if (!challenge) return;
    if (!confirmDelete) return setConfirmDelete(true);
    setBusy(true);
    const res = await deleteChallengeAction(challenge.id);
    setBusy(false);
    if (!res.ok) return setErrors({ _form: res.error });
    router.push("/admin/challenges");
    router.refresh();
  }

  const existingCover = challenge?.coverImageUrl && !removeCover && !cover ? challenge.coverImageUrl : null;

  return (
    <form onSubmit={onSubmit} noValidate data-testid="challenge-form" className="flex flex-col gap-4">
      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="ch-title" label="Title" error={errors.title}>
          <input id="ch-title" value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} className={inputClass} />
        </Field>
        <Field id="ch-slug" label="URL" hint={`/challenges/${slug || "made-from-the-title"}`} error={errors.slug}>
          <input id="ch-slug" value={slug} maxLength={80} placeholder="Leave empty to use the title" onChange={(e) => setSlug(e.target.value)} className={inputClass} />
        </Field>
      </div>

      <Field id="ch-category" label="Channel (where portfolio entries land)" error={errors.category}>
        <select id="ch-category" value={category} onChange={(e) => setCategory(e.target.value)} className={inputClass}>
          {PROJECT_CATEGORIES.map((c) => (
            <option key={c} value={c}>{CATEGORY_LABELS[c]}</option>
          ))}
        </select>
      </Field>

      <Field id="ch-prompt" label="Prompt" error={errors.prompt}>
        <textarea id="ch-prompt" rows={3} maxLength={2000} value={prompt} onChange={(e) => setPrompt(e.target.value)} className={inputClass} />
      </Field>
      <Field id="ch-rules" label="Rules" error={errors.rules}>
        <textarea id="ch-rules" rows={3} maxLength={4000} value={rules} onChange={(e) => setRules(e.target.value)} className={inputClass} />
      </Field>

      <div className="grid gap-4 sm:grid-cols-2">
        <Field id="ch-starts" label="Opens" hint={tz ? `Your time zone: ${tz}` : undefined} error={errors.startsAt}>
          <input id="ch-starts" type="datetime-local" value={startsAt} onChange={(e) => setStartsAt(e.target.value)} className={`${inputClass} tabular`} />
        </Field>
        <Field id="ch-ends" label="Closes" error={errors.endsAt}>
          <input id="ch-ends" type="datetime-local" value={endsAt} onChange={(e) => setEndsAt(e.target.value)} className={`${inputClass} tabular`} />
        </Field>
      </div>

      <label className="flex items-center gap-2 text-sm">
        <input type="checkbox" checked={promotion} onChange={(e) => setPromotion(e.target.checked)} className="accent-[#FF3B30]" />
        Entries can be added to portfolios
      </label>

      <div className="flex flex-wrap items-start gap-4">
        <div className="grid h-28 w-44 place-items-center overflow-hidden rounded-md border border-dashed border-ax-border bg-ax-black">
          {preview || existingCover ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={preview ?? existingCover!} alt="Cover preview" className="h-full w-full object-cover" />
          ) : (
            <span className="px-2 text-center text-xs text-ax-muted">No cover</span>
          )}
        </div>
        <div className="flex flex-col gap-2">
          <Field id="ch-cover" label="Cover image (optional)" error={errors.cover || undefined} hint="JPEG, PNG, WebP · 5 MB">
            <input
              id="ch-cover"
              type="file"
              accept="image/jpeg,image/png,image/webp"
              onChange={(e) => onCover(e.target.files?.[0])}
              className="w-full text-xs text-ax-silver file:mr-2 file:rounded-md file:border-0 file:bg-ax-border file:px-2 file:py-1 file:text-xs file:font-semibold file:text-ax-white"
            />
          </Field>
          {challenge?.coverImagePath && !cover && (
            <label className="flex items-center gap-2 text-xs text-ax-silver">
              <input type="checkbox" checked={removeCover} onChange={(e) => setRemoveCover(e.target.checked)} />
              Remove the current cover
            </label>
          )}
        </div>
      </div>

      {errors._form && (
        <p role="alert" data-testid="challenge-form-error" className="rounded-md border border-status-error/40 bg-status-error/10 px-3 py-2 text-sm text-status-error">
          {errors._form}
        </p>
      )}

      <div className="flex flex-wrap items-center gap-2">
        <button type="submit" disabled={busy} data-testid="save-challenge" className="rounded-md bg-ax-signal px-5 py-2 text-sm font-semibold hover:bg-ax-signal/90 disabled:opacity-60">
          {busy ? "Saving…" : challenge ? "Save changes" : "Create challenge"}
        </button>
        {challenge && challenge.entryCount === 0 && (
          <button type="button" disabled={busy} onClick={onDelete} data-testid="delete-challenge"
            className="ml-auto rounded-md border border-status-error/50 px-4 py-2 text-sm font-semibold text-status-error hover:bg-status-error/10">
            {confirmDelete ? "Tap again to delete" : "Delete challenge"}
          </button>
        )}
        {challenge && challenge.entryCount > 0 && (
          <p className="ml-auto text-xs text-ax-muted">Has {challenge.entryCount} entries, so it can&apos;t be deleted. Change the dates to close it.</p>
        )}
      </div>
    </form>
  );
}
