"use client";

import { useState } from "react";
import clsx from "clsx";
import { compactNumber } from "@/lib/seed/showcase";

/** Like toggle for sample projects. Likes aren't stored yet, so this only changes on screen. */
export function LikeButton({ count }: { count: number }) {
  const [on, setOn] = useState(false);
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={() => setOn((v) => !v)}
      className={clsx(
        "tabular flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-sm font-semibold transition-colors",
        on ? "border-ax-signal/60 text-ax-signal" : "border-ax-border text-ax-white hover:border-ax-silver",
      )}
    >
      <svg viewBox="0 0 16 16" className="h-4 w-4" fill={on ? "currentColor" : "none"} stroke="currentColor" strokeWidth="1.6" aria-hidden>
        <path d="M8 13.5S2 10 2 6a3 3 0 015.5-1.7h1A3 3 0 0114 6c0 4-6 7.5-6 7.5z" strokeLinejoin="round" />
      </svg>
      {compactNumber(count + (on ? 1 : 0))}
    </button>
  );
}
