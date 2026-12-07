"use client";

import { useEffect, useState } from "react";
import { formatCountdown } from "@/lib/challenges/status";

/**
 * Live countdown with tabular numerals. Renders the server's value first
 * (serverNow) so hydration matches, then ticks every second.
 */
export function Countdown({ target, serverNow, label }: { target: string; serverNow: number; label: string }) {
  const targetMs = Date.parse(target);
  const [now, setNow] = useState(serverNow);
  useEffect(() => {
    setNow(Date.now());
    const t = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(t);
  }, []);
  const done = now >= targetMs;
  return (
    <p className="flex flex-col gap-0.5" data-testid="countdown">
      <span className="text-xs uppercase tracking-wide text-ax-muted">{label}</span>
      <time dateTime={target} className="tabular font-display text-2xl font-bold text-ax-white" data-testid="countdown-value">
        {done ? "00h 00m 00s" : formatCountdown(targetMs, now)}
      </time>
    </p>
  );
}
