"use client";

import { useState } from "react";
import { useRouter } from "next/navigation";
import { prepareEntryAction, submitEntryAction } from "@/app/challenges/actions";
import { Field, inputClass } from "@/components/forms/Field";
import { AiDisclosureField } from "@/components/forms/AiDisclosureField";
import { fieldErrors as zodFieldErrors } from "@/lib/auth/schemas";
import type { AiDisclosure } from "@/lib/types";
import { formatDuration, normalizeAudioType, validateAudioFile } from "@/lib/validation/audio";
import { entryMetadataSchema } from "@/lib/validation/challenge";
import { measureDuration, uploadToTarget } from "@/lib/upload-client";

interface Pick {
  file: File;
  type: string;
  durationSeconds: number;
}

/** Enter a challenge: one audio file + title, notes, AI disclosure. Same upload guardrails as /publish. */
export function EnterChallengeForm({ challengeId, challengeSlug }: { challengeId: string; challengeSlug: string }) {
  const router = useRouter();
  const [pick, setPick] = useState<Pick | null>(null);
  const [title, setTitle] = useState("");
  const [notes, setNotes] = useState("");
  const [label, setLabel] = useState("");
  const [ai, setAi] = useState<AiDisclosure | "">("");
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onFile(file: File | undefined) {
    setPick(null);
    setErrors((e) => ({ ...e, audio: "" }));
    if (!file) return;
    const type = normalizeAudioType(file.name, file.type);
    const pre = validateAudioFile({ name: file.name, type, size: file.size });
    if (!pre.ok) return setErrors((e) => ({ ...e, audio: pre.error }));
    let durationSeconds: number;
    try {
      durationSeconds = await measureDuration(file);
    } catch {
      return setErrors((e) => ({ ...e, audio: "Couldn't read this file's duration. Try re-exporting it." }));
    }
    const full = validateAudioFile({ name: file.name, type, size: file.size, durationSeconds });
    if (!full.ok) return setErrors((e) => ({ ...e, audio: full.error }));
    setPick({ file, type, durationSeconds });
    if (!title) setTitle(file.name.replace(/\.[^.]+$/, "").replace(/[-_]+/g, " ").slice(0, 120));
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    const meta = entryMetadataSchema.safeParse({ title, notes, audioLabel: label, aiDisclosure: ai || undefined });
    const next: Record<string, string> = meta.success ? {} : zodFieldErrors(meta.error);
    if (next.aiDisclosure) next.aiDisclosure = "Choose an AI disclosure";
    if (!pick) next.audio = errors.audio || "Add your audio file";
    if (Object.keys(next).length || !meta.success || !pick) {
      setErrors(next);
      return;
    }
    setErrors({});
    setBusy(true);
    try {
      setStatus("Preparing upload…");
      const prep = await prepareEntryAction({
        challengeId,
        audio: { name: pick.file.name, type: pick.type, size: pick.file.size, durationSeconds: pick.durationSeconds },
      });
      if (!prep.ok) {
        setErrors({ ...(prep.fieldErrors ?? {}), _form: prep.error });
        setStatus(null);
        return;
      }
      setStatus("Uploading…");
      await uploadToTarget(prep.target, pick.file, pick.type);
      setStatus("Checking your file…");
      const res = await submitEntryAction({ challengeId, audioPath: prep.target.path, metadata: meta.data }, challengeSlug);
      if (!res.ok) {
        setErrors({ ...(res.fieldErrors ?? {}), _form: res.error });
        setStatus(null);
        return;
      }
      setStatus("Entered!");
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
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-4" data-testid="enter-form">
      <Field id="entry-audio" label="Your entry audio" error={errors.audio || undefined} hint="MP3, WAV, or FLAC · up to 25 MB · 10 min max">
        <input
          id="entry-audio"
          type="file"
          accept=".mp3,.wav,.flac,audio/mpeg,audio/wav,audio/x-wav,audio/flac"
          aria-invalid={!!errors.audio}
          onChange={(e) => onFile(e.target.files?.[0])}
          className="text-sm text-ax-silver file:mr-3 file:rounded-md file:border-0 file:bg-ax-border file:px-3 file:py-1.5 file:text-sm file:font-semibold file:text-ax-white"
        />
      </Field>
      {pick && (
        <p className="-mt-2 text-xs text-ax-silver" data-testid="entry-picked">
          {pick.file.name} · <span className="tabular">{formatDuration(pick.durationSeconds)}</span>
        </p>
      )}
      <Field id="entry-title" label="Entry title" error={errors.title}>
        <input id="entry-title" value={title} maxLength={120} onChange={(e) => setTitle(e.target.value)} aria-invalid={!!errors.title} className={inputClass} />
      </Field>
      <Field id="entry-label" label="Version label (optional)" error={errors.audioLabel} hint='Shown on the player, e.g. "Final Mix"'>
        <input id="entry-label" value={label} maxLength={40} onChange={(e) => setLabel(e.target.value)} className={inputClass} />
      </Field>
      <Field id="entry-notes" label="Notes (optional)" error={errors.notes} hint="How you approached the prompt, gear, techniques">
        <textarea id="entry-notes" rows={3} maxLength={2000} value={notes} onChange={(e) => setNotes(e.target.value)} className={inputClass} />
      </Field>
      <AiDisclosureField value={ai} onChange={setAi} error={errors.aiDisclosure} name="entry-ai" />
      {errors._form && (
        <p role="alert" data-testid="entry-error" className="rounded-md border border-status-error/40 bg-status-error/10 px-3 py-2 text-sm text-status-error">
          {errors._form}
        </p>
      )}
      <div className="flex items-center justify-end gap-4">
        {status && <p className="text-sm text-ax-silver" aria-live="polite">{status}</p>}
        <button type="submit" disabled={busy} className="rounded-md bg-ax-signal px-5 py-2.5 text-sm font-semibold text-ax-white hover:bg-ax-signal/90 disabled:opacity-60">
          {busy ? "Submitting…" : "Submit entry"}
        </button>
      </div>
    </form>
  );
}
