"use client";

import clsx from "clsx";
import type { PlayableTrack } from "@/lib/types";
import { useAudioStore } from "@/components/audio/audio-store";
import { PauseIcon, PlayIcon } from "@/components/audio/icons";
import { formatDuration } from "@/lib/validation/audio";
import { hasComparison } from "@/lib/projects/explore";

const LETTER: Record<string, string> = { comparison_a: "A", comparison_b: "B" };

/** Decorative waveform shape, stable per track (not decoded from the audio). */
function waveBars(seed: string, n = 120): number[] {
  let h = 2166136261;
  for (const ch of seed) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    h = Math.imul(h ^ (h >>> 13), 1274126177);
    const noise = ((h >>> 0) % 1000) / 1000;
    const env = 0.45 + 0.35 * Math.sin((i / n) * Math.PI * 3.1) ** 2 + 0.2 * Math.sin((i / n) * Math.PI);
    out.push(Math.max(0.12, Math.min(1, env * (0.55 + 0.45 * noise))));
  }
  return out;
}

/**
 * Prominent player for the project page. Drives the app's single audio
 * engine (no extra <audio>), with an A/B toggle when two versions exist.
 */
export function ProjectPlayer({ track }: { track: PlayableTrack }) {
  const isCurrent = useAudioStore((s) => s.track?.id === track.id);
  const playing = useAudioStore((s) => s.track?.id === track.id && s.isPlaying);
  const sourceId = useAudioStore((s) => (s.track?.id === track.id ? s.sourceId : null));
  const currentTime = useAudioStore((s) => (s.track?.id === track.id ? s.currentTime : 0));
  const storeDuration = useAudioStore((s) => (s.track?.id === track.id ? s.duration : 0));
  const { toggle, play, selectSource, seek } = useAudioStore.getState();
  const ab = hasComparison(track.sources);
  const active = track.sources.find((s) => s.id === sourceId) ?? track.sources[0];
  const duration = Number.isFinite(storeDuration) && storeDuration > 0 ? storeDuration : (active?.durationSeconds ?? 0);
  const progress = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;

  const bars = waveBars(track.id);

  return (
    <div className="flex flex-col gap-3 rounded-xl border border-ax-border bg-ax-dark p-4" data-testid="project-player">
      <div
        aria-hidden
        className="flex h-16 cursor-pointer items-center gap-[2px]"
        onClick={(e) => {
          if (!isCurrent || !duration) return;
          const r = e.currentTarget.getBoundingClientRect();
          seek(((e.clientX - r.left) / r.width) * duration);
        }}
      >
        {bars.map((b, i) => (
          <span
            key={i}
            className={clsx("flex-1 rounded-full", (i / bars.length) * 100 < progress ? "bg-ax-electric" : "bg-ax-signal/70")}
            style={{ height: `${Math.round(b * 100)}%` }}
          />
        ))}
      </div>
      <div className="flex items-center gap-4">
        <button
          type="button"
          onClick={() => toggle(track)}
          aria-label={`${playing ? "Pause" : "Play"} ${track.title}`}
          aria-pressed={playing}
          data-testid="detail-play"
          data-state={playing ? "playing" : isCurrent ? "paused" : "idle"}
          className="grid h-14 w-14 shrink-0 place-items-center rounded-full bg-ax-signal text-ax-white shadow-lg transition-transform hover:scale-105"
        >
          {playing ? <PauseIcon /> : <PlayIcon />}
        </button>
        <div className="flex min-w-0 flex-1 flex-col gap-2">
          <div className="flex items-baseline justify-between gap-3">
            <p className="truncate text-sm font-semibold">{active?.label ?? "Main Mix"}</p>
            <p className="tabular shrink-0 text-xs text-ax-silver">
              {formatDuration(currentTime)} / {formatDuration(duration)}
            </p>
          </div>
          <input
            type="range"
            min={0}
            max={duration || 0}
            step={0.1}
            value={Math.min(currentTime, duration || 0)}
            onChange={(e) => seek(Number(e.target.value))}
            disabled={!isCurrent}
            aria-label={`Seek in ${track.title}`}
            className="ax-range w-full disabled:cursor-default"
            style={{ ["--progress" as string]: `${progress}%` }}
          />
        </div>
      </div>
      {ab && (
        <div role="group" aria-label="A/B comparison" className="grid grid-cols-2 gap-2">
          {track.sources
            .filter((s) => s.variant !== "primary")
            .map((s) => {
              const on = isCurrent ? s.id === sourceId : false;
              return (
                <button
                  key={s.id}
                  type="button"
                  aria-pressed={on}
                  data-testid={`detail-ab-${LETTER[s.variant]}`}
                  onClick={() => (isCurrent ? selectSource(s.id) : play(track, s.id))}
                  className={clsx(
                    "flex items-center justify-between gap-2 rounded-md border px-3 py-2 text-left text-sm",
                    on ? "border-ax-electric bg-ax-electric/15 text-ax-white" : "border-ax-border text-ax-silver hover:text-ax-white",
                  )}
                >
                  <span>
                    <span className="font-display mr-2 font-bold">{LETTER[s.variant]}</span>
                    {s.label}
                  </span>
                  <span className="tabular text-xs">{formatDuration(s.durationSeconds)}</span>
                </button>
              );
            })}
        </div>
      )}
    </div>
  );
}
