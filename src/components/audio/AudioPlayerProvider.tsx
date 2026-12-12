"use client";

import { useEffect, useRef, type ReactNode } from "react";
import { currentSource, useAudioStore } from "./audio-store";
import { NowPlayingBar } from "./NowPlayingBar";
import { sendStat } from "@/lib/analytics/beacon";
import { streamUrl } from "@/lib/audio/stream";

/**
 * Owns the app's only <audio> element and keeps it in sync with the audio
 * store. Mounted once in the root layout so playback survives navigation.
 */
export function AudioPlayerProvider({ children }: { children: ReactNode }) {
  const ref = useRef<HTMLAudioElement>(null);
  const track = useAudioStore((s) => s.track);
  const source = useAudioStore((s) => currentSource(s));
  const isPlaying = useAudioStore((s) => s.isPlaying);
  const resumeAt = useAudioStore((s) => s.resumeAt);
  const sync = useAudioStore((s) => s._sync);
  // Worker preview (normalized MP3/Opus) when processed, else the original file.
  const url = streamUrl(source);

  // Load a new source (new track, or A/B switch).
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    if (!url) {
      el.removeAttribute("src");
      el.load();
      return;
    }
    if (el.getAttribute("src") !== url) {
      el.src = url;
      el.load();
    }
  }, [url]);

  // Play / pause.
  useEffect(() => {
    const el = ref.current;
    if (!el || !url) return;
    if (isPlaying) {
      el.play().catch((err: unknown) => {
        if (err instanceof DOMException && err.name === "AbortError") return; // superseded by a newer load
        sync({ isPlaying: false, error: "Playback was blocked. Press play again." });
      });
    } else {
      el.pause();
    }
  }, [isPlaying, url, sync]);

  // Anonymous play count for the creator's analytics (once per project per page session).
  const statsProjectId = track?.statsProjectId;
  useEffect(() => {
    if (isPlaying && statsProjectId) sendStat("play", statsProjectId);
  }, [isPlaying, statsProjectId]);

  // Seeks and A/B resume points.
  useEffect(() => {
    const el = ref.current;
    if (!el || resumeAt === null) return;
    const apply = () => {
      const max = Number.isFinite(el.duration) && el.duration > 0 ? el.duration - 0.05 : resumeAt;
      el.currentTime = Math.min(resumeAt, max);
      sync({ resumeAt: null });
    };
    if (el.readyState >= 1) apply();
    else {
      el.addEventListener("loadedmetadata", apply, { once: true });
      return () => el.removeEventListener("loadedmetadata", apply);
    }
  }, [resumeAt, url, sync]);

  return (
    <>
      {children}
      <audio
        ref={ref}
        data-testid="audio-engine"
        data-track-id={track?.id ?? ""}
        data-source-id={source?.id ?? ""}
        preload="none"
        onTimeUpdate={(e) => sync({ currentTime: e.currentTarget.currentTime })}
        onLoadedMetadata={(e) => sync({ duration: e.currentTarget.duration })}
        onPlay={() => sync({ isPlaying: true })}
        onPause={(e) => {
          // A source swap fires "pause" before the new play(); only sync a pause
          // that is still in effect (user/OS media controls).
          if (e.currentTarget.paused && !e.currentTarget.ended) sync({ isPlaying: false });
        }}
        onEnded={() => sync({ isPlaying: false, currentTime: 0 })}
        onError={() => {
          if (url) sync({ isPlaying: false, error: "This audio could not be loaded." });
        }}
      />
      <NowPlayingBar />
    </>
  );
}
