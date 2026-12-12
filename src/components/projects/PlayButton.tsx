"use client";

import clsx from "clsx";
import type { PlayableTrack } from "@/lib/types";
import { useAudioStore } from "@/components/audio/audio-store";
import { PauseIcon, PlayIcon } from "@/components/audio/icons";
import { preloadPreview } from "@/lib/audio/preload";
import { streamUrl } from "@/lib/audio/stream";

export function PlayButton({
  track,
  className,
  variant = "solid",
}: {
  track: PlayableTrack;
  className?: string;
  /** "overlay" is the quieter glass button that sits on card artwork. */
  variant?: "solid" | "overlay";
}) {
  const active = useAudioStore((s) => s.track?.id === track.id);
  const playing = useAudioStore((s) => s.track?.id === track.id && s.isPlaying);
  const toggle = useAudioStore((s) => s.toggle);

  return (
    <button
      type="button"
      onClick={() => toggle(track)}
      onPointerEnter={() => preloadPreview(streamUrl(track.sources[0]) ?? undefined)}
      onFocus={() => preloadPreview(streamUrl(track.sources[0]) ?? undefined)}
      aria-label={`${playing ? "Pause" : "Play"} ${track.title}`}
      aria-pressed={playing}
      data-testid="play-button"
      data-state={playing ? "playing" : active ? "paused" : "idle"}
      className={clsx(
        "grid place-items-center rounded-full text-ax-white shadow-lg transition hover:scale-105",
        variant === "solid"
          ? "h-12 w-12 bg-ax-signal"
          : clsx("h-10 w-10 border backdrop-blur", active ? "border-ax-signal bg-ax-signal" : "border-white/50 bg-ax-black/60 hover:border-ax-signal hover:bg-ax-signal"),
        className,
      )}
    >
      {playing ? <PauseIcon className={variant === "overlay" ? "h-4 w-4" : undefined} /> : <PlayIcon className={variant === "overlay" ? "h-4 w-4" : undefined} />}
    </button>
  );
}
