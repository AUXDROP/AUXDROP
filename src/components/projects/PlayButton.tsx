"use client";

import clsx from "clsx";
import type { PlayableTrack } from "@/lib/types";
import { useAudioStore } from "@/components/audio/audio-store";
import { PauseIcon, PlayIcon } from "@/components/audio/icons";

export function PlayButton({ track, className }: { track: PlayableTrack; className?: string }) {
  const active = useAudioStore((s) => s.track?.id === track.id);
  const playing = useAudioStore((s) => s.track?.id === track.id && s.isPlaying);
  const toggle = useAudioStore((s) => s.toggle);

  return (
    <button
      type="button"
      onClick={() => toggle(track)}
      aria-label={`${playing ? "Pause" : "Play"} ${track.title}`}
      aria-pressed={playing}
      data-testid="play-button"
      data-state={playing ? "playing" : active ? "paused" : "idle"}
      className={clsx(
        "grid h-12 w-12 place-items-center rounded-full bg-ax-signal text-ax-white shadow-lg transition-transform hover:scale-105",
        className,
      )}
    >
      {playing ? <PauseIcon /> : <PlayIcon />}
    </button>
  );
}
