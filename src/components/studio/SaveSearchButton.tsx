"use client";

import { useState, useTransition } from "react";
import Link from "next/link";
import { saveSearchAction } from "@/app/studio-actions";

/** "Save this search" on /creators and /packs, for AUXDROP Studio members. */
export function SaveSearchButton({ scope, query, defaultName }: { scope: "creators" | "packs"; query: string; defaultName: string }) {
  const [open, setOpen] = useState(false);
  const [name, setName] = useState(defaultName);
  const [state, setState] = useState<{ ok: boolean; message: string } | null>(null);
  const [pending, start] = useTransition();

  if (state?.ok) {
    return (
      <p role="status" className="text-sm text-ax-silver" data-testid="save-search-done">
        Saved. <Link href="/account/studio" className="font-semibold text-ax-white underline">Your saved searches</Link>
      </p>
    );
  }
  if (!open) {
    return (
      <button
        type="button"
        data-testid="save-search"
        onClick={() => setOpen(true)}
        className="shrink-0 rounded-full border border-ax-border px-3 py-1.5 text-sm font-medium text-ax-silver hover:border-ax-silver hover:text-ax-white"
      >
        Save this search
      </button>
    );
  }
  return (
    <form
      className="flex flex-wrap items-center gap-2"
      onSubmit={(e) => {
        e.preventDefault();
        start(async () => {
          const res = await saveSearchAction(scope, query, name);
          setState(res.ok ? { ok: true, message: "" } : { ok: false, message: res.error });
        });
      }}
    >
      <label className="sr-only" htmlFor={`save-search-name-${scope}`}>Name</label>
      <input
        id={`save-search-name-${scope}`}
        data-testid="save-search-name"
        value={name}
        maxLength={80}
        onChange={(e) => setName(e.target.value)}
        className="w-56 rounded-md border border-ax-border bg-ax-black px-3 py-1.5 text-sm text-ax-white"
      />
      <button type="submit" disabled={pending} data-testid="save-search-submit" className="rounded-full bg-ax-signal px-3 py-1.5 text-sm font-semibold disabled:opacity-60">
        Save
      </button>
      {state && !state.ok && <span role="alert" className="text-xs text-status-error">{state.message}</span>}
    </form>
  );
}
