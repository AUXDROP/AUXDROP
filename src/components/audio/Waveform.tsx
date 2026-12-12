"use client";

import clsx from "clsx";
import { useMemo } from "react";
import { resamplePeaks } from "@/lib/audio/peaks";

/** Placeholder shape for uploads that predate stored peaks (stable per id, clearly not real data). */
function placeholderBars(seed: string, n: number): number[] {
  let h = 2166136261;
  for (const ch of seed) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return Array.from({ length: n }, () => {
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    return 25 + (((h >>> 0) % 1000) / 1000) * 15;
  });
}

/**
 * Waveform from precomputed peaks (audio_media.waveform_peaks): drawn without
 * fetching or decoding the audio. Without peaks it shows a flat placeholder.
 */
export function Waveform({
  peaks,
  seed,
  progress,
  loop,
  bars = 160,
  onSeek,
  className,
  testId = "waveform",
}: {
  peaks: number[] | null | undefined;
  seed: string;
  /** 0..1 */
  progress: number;
  /** Loop region as fractions of the file, shaded behind the bars. */
  loop?: { start: number; end: number } | null;
  bars?: number;
  onSeek?: (fraction: number) => void;
  className?: string;
  testId?: string;
}) {
  const shape = useMemo(() => (peaks && peaks.length ? resamplePeaks(peaks, bars) : placeholderBars(seed, bars)), [peaks, seed, bars]);
  const real = !!peaks?.length;
  return (
    <div
      aria-hidden
      data-testid={testId}
      data-peaks={real ? "stored" : "placeholder"}
      className={clsx("relative flex h-16 items-center gap-[2px]", onSeek && "cursor-pointer", className)}
      onClick={(e) => {
        if (!onSeek) return;
        const r = e.currentTarget.getBoundingClientRect();
        onSeek(Math.max(0, Math.min(1, (e.clientX - r.left) / r.width)));
      }}
    >
      {loop && (
        <span
          className="pointer-events-none absolute inset-y-0 rounded border-x border-ax-electric/70 bg-ax-electric/10"
          style={{ left: `${loop.start * 100}%`, width: `${Math.max(0, loop.end - loop.start) * 100}%` }}
          data-testid={`${testId}-loop`}
        />
      )}
      {shape.map((b, i) => (
        <span
          key={i}
          className={clsx(
            "relative flex-1 rounded-full",
            (i + 0.5) / shape.length <= progress ? "bg-ax-electric" : real ? "bg-ax-signal/75" : "bg-ax-muted/50",
          )}
          style={{ height: `${Math.max(4, b)}%` }}
        />
      ))}
    </div>
  );
}
