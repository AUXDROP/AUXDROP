"use client";

import { useEffect, useState } from "react";
import { formatCountdown } from "@/lib/challenges/status";

/**
 * Live countdown with tabular numerals. Renders the server's value first
 * (serverNow) so hydration matches, then ticks every second.
 */
export function Countdown({ target, serverNow, label, boxes = false }: { target: string; serverNow: number; label: string; boxes?: boolean }) {
  const targetMs = Date.parse(target);
  const [now, setNow] = useState(serverNow);
  useEffect(() => {
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const done = now >= targetMs;
  const text = done ? "00h 00m 00s" : formatCountdown(targetMs, now);
  if (boxes) {
    const parts = text.split(" ");
    return (
      <p className="flex items-center gap-3" data-testid="countdown">
        <span className="text-xs font-semibold uppercase tracking-wider text-ax-silver">{label}:</span>
        <time dateTime={target} className="tabular font-display flex items-center gap-1.5 text-sm font-bold text-ax-white" data-testid="countdown-value">
          {parts.map((part, i) => (
            <span key={i} className="contents">
              {i > 0 && " "}
              <span className="rounded-md border border-ax-border bg-ax-black/70 px-2 py-1">{part}</span>
            </span>
          ))}
        </time>
      </p>
    );
  }
  return (
    <p className="flex flex-col gap-0.5" data-testid="countdown">
      <span className="text-xs uppercase tracking-wide text-ax-muted">{label}</span>
      <time dateTime={target} className="tabular font-display text-2xl font-bold text-ax-white" data-testid="countdown-value">
        {text}
      </time>
    </p>
  );
}
