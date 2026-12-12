"use client";

import clsx from "clsx";
import type { PlayableTrack } from "@/lib/types";
import { useAudioStore } from "@/components/audio/audio-store";
import { PauseIcon, PlayIcon } from "@/components/audio/icons";
import { formatDuration } from "@/lib/validation/audio";
import { hasComparison } from "@/lib/projects/explore";
import { Waveform } from "@/components/audio/Waveform";

const LETTER: Record<string, string> = { comparison_a: "A", comparison_b: "B" };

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

  return (
    <div className="flex flex-col gap-3 rounded-xl border border-ax-border bg-ax-dark p-4" data-testid="project-player">
      <Waveform
        peaks={active?.peaks}
        seed={track.id}
        progress={progress / 100}
        onSeek={(f) => {
          if (isCurrent && duration) seek(f * duration);
        }}
      />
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
