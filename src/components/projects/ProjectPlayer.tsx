"use client";

import clsx from "clsx";
import type { PlayableTrack } from "@/lib/types";
import { useAudioStore } from "@/components/audio/audio-store";
import { PauseIcon, PlayIcon } from "@/components/audio/icons";
import { formatDuration } from "@/lib/validation/audio";
import { hasComparison } from "@/lib/projects/explore";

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
  const { toggle, play, selectSource } = useAudioStore.getState();
  const ab = hasComparison(track.sources);
  const active = track.sources.find((s) => s.id === sourceId) ?? track.sources[0];

  return (
    <div className="flex flex-col gap-3 rounded-lg border border-ax-border bg-ax-dark p-4" data-testid="project-player">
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
        <div className="min-w-0">
          <p className="truncate text-sm font-semibold">{active?.label ?? "Main Mix"}</p>
          <p className="tabular text-xs text-ax-silver">
            {formatDuration(currentTime)} / {formatDuration(active?.durationSeconds ?? 0)}
          </p>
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
