"use client";

import { useId, useRef, useState } from "react";
import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import clsx from "clsx";
import { requestCommissionAction } from "@/app/commission-actions";
import { authUrl } from "@/lib/auth/redirect";
import { inputClass } from "@/components/forms/Field";

/**
 * Scout Desk: "Hire for custom audio". Sends a commission request (brief,
 * budget, deadline). The creator quotes back; payment happens on AUXDROP or
 * directly, as the creator chooses. No email addresses reach the browser.
 */
export function HireButton({
  username,
  displayName,
  packSlug = null,
  packTitle = null,
  projectTitle = null,
  projectSlug = null,
  signedIn,
  isSelf = false,
  className,
}: {
  username: string;
  displayName: string;
  packSlug?: string | null;
  packTitle?: string | null;
  /** Pre-fills the request with the project being previewed (player hire drawer). */
  projectTitle?: string | null;
  projectSlug?: string | null;
  signedIn: boolean;
  isSelf?: boolean;
  className?: string;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const uid = useId();
  const pathname = usePathname();
  const router = useRouter();
  const [v, setV] = useState({
    title: packTitle ? `Custom sounds like ${packTitle}` : projectTitle ? `Custom audio like ${projectTitle}` : "",
    brief: projectSlug ? `I heard "${projectTitle ?? projectSlug}" (/projects/${projectSlug}) and want something in this direction.\n\n` : "",
    studioName: "",
    projectUrl: "",
    budgetMin: "",
    budgetMax: "",
    deadline: "",
  });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [fe, setFe] = useState<Record<string, string>>({});

  if (isSelf) return null;
  const btn = clsx("inline-flex items-center justify-center gap-1.5 rounded-lg bg-ax-electric px-4 py-2 text-sm font-semibold hover:bg-ax-electric/90", className);
  if (!signedIn) {
    return (
      <Link href={authUrl(pathname || `/u/${username}`)} className={btn} data-testid="hire-signin">
        Hire for custom audio
      </Link>
    );
  }

  const set = (k: keyof typeof v) => (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setV((x) => ({ ...x, [k]: e.target.value }));

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    setBusy(true);
    setError(null);
    setFe({});
    try {
      const res = await requestCommissionAction({ creatorUsername: username, packSlug, ...v });
      if (res.ok) {
        dialog.current?.close();
        router.push(`/account/commissions/${res.id}`);
        return;
      }
      setError(res.error);
      setFe(res.fieldErrors ?? {});
    } catch {
      setError("Couldn't send your request. Check your connection and try again.");
    } finally {
      setBusy(false);
    }
  }

  const err = (k: string) => fe[k] && <span className="text-xs text-status-error">{fe[k]}</span>;

  return (
    <>
      <button type="button" onClick={() => dialog.current?.showModal()} className={btn} data-testid="hire-button">
        Hire for custom audio
      </button>
      <dialog
        ref={dialog}
        aria-labelledby={`${uid}-t`}
        data-testid="hire-dialog"
        onClick={(e) => e.target === dialog.current && dialog.current?.close()}
        className="m-auto w-[min(94vw,560px)] rounded-lg border border-ax-border bg-ax-dark p-0 text-ax-white backdrop:bg-black/70"
      >
        <form onSubmit={onSubmit} noValidate className="flex flex-col gap-3 p-5">
          <div>
            <h2 id={`${uid}-t`} className="font-display text-lg font-semibold">Hire {displayName}</h2>
            <p className="mt-0.5 text-sm text-ax-silver">
              Describe the work. {displayName} replies with a quote; you pay on AUXDROP or directly, as they choose.
            </p>
          </div>
          <label className="flex flex-col gap-1 text-sm">
            <span>Title</span>
            <input value={v.title} onChange={set("title")} maxLength={120} className={inputClass} data-testid="hire-title" aria-invalid={!!fe.title} />
            {err("title")}
          </label>
          <label className="flex flex-col gap-1 text-sm">
            <span>Brief</span>
            <textarea value={v.brief} onChange={set("brief")} rows={5} maxLength={6000} className={inputClass} data-testid="hire-brief"
              placeholder="Game, style, number of sounds, formats, engine or middleware, references…" aria-invalid={!!fe.brief} />
            {err("brief")}
          </label>
          <div className="grid gap-3 sm:grid-cols-2">
            <label className="flex flex-col gap-1 text-sm">
              <span>Studio or game <span className="text-ax-muted">(optional)</span></span>
              <input value={v.studioName} onChange={set("studioName")} maxLength={80} className={inputClass} />
            </label>
            <label className="flex flex-col gap-1 text-sm">
              <span>Project link <span className="text-ax-muted">(optional, https)</span></span>
              <input value={v.projectUrl} onChange={set("projectUrl")} inputMode="url" maxLength={500} className={inputClass} />
              {err("projectUrl")}
            </label>
            <label className="flex flex-col gap-1 text-sm">
              <span>Budget from, USD <span className="text-ax-muted">(optional)</span></span>
              <input value={v.budgetMin} onChange={set("budgetMin")} inputMode="decimal" className={clsx(inputClass, "tabular")} data-testid="hire-budget-min" />
              {err("budgetMin")}
            </label>
            <label className="flex flex-col gap-1 text-sm">
              <span>Budget to, USD <span className="text-ax-muted">(optional)</span></span>
              <input value={v.budgetMax} onChange={set("budgetMax")} inputMode="decimal" className={clsx(inputClass, "tabular")} />
              {err("budgetMax")}
            </label>
            <label className="flex flex-col gap-1 text-sm">
              <span>Needed by <span className="text-ax-muted">(optional)</span></span>
              <input type="date" value={v.deadline} onChange={set("deadline")} className={inputClass} />
            </label>
          </div>
          {error && <p role="alert" className="text-sm text-status-error" data-testid="hire-error">{error}</p>}
          <div className="flex justify-end gap-2 pt-1">
            <button type="button" onClick={() => dialog.current?.close()} className="rounded-md border border-ax-border px-4 py-2 text-sm font-semibold hover:border-ax-silver">
              Cancel
            </button>
            <button type="submit" disabled={busy} className="rounded-md bg-ax-signal px-4 py-2 text-sm font-semibold hover:bg-ax-signal/90 disabled:opacity-50" data-testid="hire-send">
              {busy ? "Sending…" : "Send request"}
            </button>
          </div>
        </form>
      </dialog>
    </>
  );
}
