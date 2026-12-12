"use client";

import { useState, useTransition } from "react";
import { useRouter } from "next/navigation";
import { deleteSavedSearchAction, removeFromShortlistAction, shortlistNoteAction } from "@/app/studio-actions";

export function ShortlistNote({ creatorId, initial, editable }: { creatorId: string; initial: string; editable: boolean }) {
  const [note, setNote] = useState(initial);
  const [msg, setMsg] = useState<string | null>(null);
  const [pending, start] = useTransition();
  if (!editable) return note ? <p className="text-sm text-ax-silver">{note}</p> : null;
  return (
    <form
      className="flex flex-col gap-1"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const res = await shortlistNoteAction(creatorId, note);
          setMsg(res.ok ? "Saved" : res.error);
        });
      }}
    >
      <label className="sr-only" htmlFor={`note-${creatorId}`}>Note</label>
      <div className="flex gap-2">
        <input
          id={`note-${creatorId}`}
          data-testid="shortlist-note"
          value={note}
          maxLength={280}
          placeholder="Private note (only you see this)"
          onChange={(e) => setNote(e.target.value)}
          className="min-w-0 flex-1 rounded-md border border-ax-border bg-ax-black px-3 py-1.5 text-sm text-ax-white"
        />
        <button type="submit" disabled={pending} data-testid="shortlist-note-save" className="rounded-md border border-ax-border px-3 py-1.5 text-sm font-semibold hover:border-ax-silver disabled:opacity-60">
          Save
        </button>
      </div>
      {msg && <span role="status" className="text-xs text-ax-muted">{msg}</span>}
    </form>
  );
}

function RemoveButton({ label, testId, run }: { label: string; testId: string; run: () => Promise<{ ok: boolean; error?: string }> }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <span className="inline-flex flex-col items-end">
      <button
        type="button"
        data-testid={testId}
        disabled={pending}
        onClick={() =>
          start(async () => {
            const res = await run();
            if (res.ok) router.refresh();
            else setError(res.error ?? "Try again.");
          })
        }
        className="text-sm text-ax-muted hover:text-status-error disabled:opacity-60"
      >
        {label}
      </button>
      {error && <span role="alert" className="text-xs text-status-error">{error}</span>}
    </span>
  );
}

export function RemoveFromShortlist({ creatorId }: { creatorId: string }) {
  return <RemoveButton label="Remove" testId="shortlist-remove" run={async () => { const r = await removeFromShortlistAction(creatorId); return r.ok ? { ok: true } : { ok: false, error: r.error }; }} />;
}

export function DeleteSavedSearch({ id }: { id: string }) {
  return <RemoveButton label="Delete" testId="saved-search-delete" run={async () => { const r = await deleteSavedSearchAction(id); return r.ok ? { ok: true } : { ok: false, error: r.error }; }} />;
}
