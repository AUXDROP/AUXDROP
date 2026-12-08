"use client";

import { useState } from "react";
import clsx from "clsx";

/** Follow toggle for the sample showcase. Follows aren't stored yet, so this only changes on screen. */
export function FollowButton({ variant = "solid", className }: { variant?: "solid" | "pill"; className?: string }) {
  const [on, setOn] = useState(false);
  return (
    <button
      type="button"
      aria-pressed={on}
      onClick={() => setOn((v) => !v)}
      data-testid="follow-button"
      className={clsx(
        "shrink-0 text-sm font-semibold transition-colors",
        variant === "solid"
          ? on
            ? "rounded-lg border border-ax-border bg-ax-dark px-4 py-2 text-ax-white"
            : "rounded-lg bg-ax-signal px-4 py-2 text-ax-white hover:bg-ax-signal/90"
          : on
            ? "rounded-full border border-ax-border px-3.5 py-1.5 text-xs text-ax-silver"
            : "rounded-full bg-ax-dark px-3.5 py-1.5 text-xs text-ax-white hover:bg-ax-border",
        className,
      )}
    >
      {on ? "Following" : variant === "solid" ? "+ Follow" : "Follow"}
    </button>
  );
}
