"use client";

import { useState, useTransition } from "react";
import clsx from "clsx";
import { toggleShortlistAction } from "@/app/studio-actions";

/** Studio members only (the page decides when to render it; the server checks again). */
export function ShortlistButton({ username, initial, className }: { username: string; initial: boolean; className?: string }) {
  const [on, setOn] = useState(initial);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();

  return (
    <span className="inline-flex flex-col">
      <button
        type="button"
        data-testid="shortlist-button"
        aria-pressed={on}
        disabled={pending}
        onClick={() =>
          start(async () => {
            setError(null);
            const res = await toggleShortlistAction(username, !on);
            if (res.ok) setOn(!on);
            else setError(res.error);
          })
        }
        className={clsx(
          "rounded-full border px-3.5 py-1.5 text-sm font-semibold transition-colors disabled:opacity-60",
          on ? "border-status-info bg-status-info/15 text-ax-white" : "border-ax-border text-ax-silver hover:border-ax-silver hover:text-ax-white",
          className,
        )}
      >
        {on ? "Shortlisted" : "Shortlist"}
      </button>
      {error && <span role="alert" className="mt-1 text-xs text-status-error">{error}</span>}
    </span>
  );
}
