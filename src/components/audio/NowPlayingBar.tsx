"use client";

import Image from "next/image";
import Link from "next/link";
import clsx from "clsx";
import { useEffect, useState } from "react";
import { HireButton } from "@/components/commissions/HireButton";
import { formatDuration } from "@/lib/validation/audio";
import { hasComparison } from "@/lib/projects/explore";
import { useAudioStore } from "./audio-store";
import { PauseIcon, PlayIcon } from "./icons";

const COMPARISON_LETTER: Record<string, string> = { comparison_a: "A", comparison_b: "B" };

/** Persistent bottom player: play/pause, scrubber, time, and A/B switch. */
export function NowPlayingBar() {
  const track = useAudioStore((s) => s.track);
  const sourceId = useAudioStore((s) => s.sourceId);
  const isPlaying = useAudioStore((s) => s.isPlaying);
  const currentTime = useAudioStore((s) => s.currentTime);
  const storeDuration = useAudioStore((s) => s.duration);
  const error = useAudioStore((s) => s.error);
  const { toggle, seek, selectSource } = useAudioStore.getState();
  const [drawerOpen, setDrawerOpen] = useState(false);
  const hire = track?.hire && !track.hire.isSelf ? track.hire : null;
  const hireKey = hire ? `${track!.id}:${hire.packSlug ?? hire.projectSlug ?? ""}` : "";
  // A new track closes the drawer.
  useEffect(() => setDrawerOpen(false), [hireKey]);

  if (!track) return null;

  const source = track.sources.find((s) => s.id === sourceId);
  const duration = Number.isFinite(storeDuration) && storeDuration > 0 ? storeDuration : (source?.durationSeconds ?? 0);
  const progress = duration > 0 ? Math.min(100, (currentTime / duration) * 100) : 0;
  const ab = hasComparison(track.sources);

  return (
    <section
      aria-label="Now playing"
      data-testid="now-playing"
      className="fixed inset-x-0 bottom-16 z-50 lg:bottom-0 lg:left-60 border-t border-ax-border bg-ax-dark/95 backdrop-blur"
    >
      {hire && drawerOpen && (
        <div
          id="hire-drawer"
          role="region"
          aria-label={`Hire ${hire.displayName}`}
          data-testid="hire-drawer"
          className="absolute inset-x-0 bottom-full border-t border-ax-border bg-ax-dark/95 backdrop-blur"
        >
          <div className="mx-auto flex max-w-[1600px] flex-wrap items-center gap-x-4 gap-y-2 px-4 py-3 sm:px-6">
            <div className="min-w-0 flex-1">
              <p className="text-sm">
                <Link href={`/u/${hire.username}`} className="font-semibold hover:underline">{hire.displayName}</Link>{" "}
                <span className="text-ax-silver">@{hire.username}</span>
                <span className="ml-2 rounded-full border border-status-success/40 bg-status-success/10 px-2 py-0.5 text-xs font-semibold text-status-success">
                  {hire.packSlug ? "Takes custom work" : "Open to work"}
                </span>
                {hire.hourlyRateUsd ? (
                  <span className="ml-2 text-xs text-ax-silver" data-testid="hire-drawer-rate">
                    Rate: <span className="tabular font-semibold text-ax-white">${hire.hourlyRateUsd}/hr</span>
                  </span>
                ) : null}
              </p>
              <p className="mt-0.5 truncate text-xs text-ax-silver">
                Want something like {hire.packTitle ? `the ${hire.packTitle} pack` : `“${hire.projectTitle ?? track.title}”`}? Send a brief; they reply with a quote.
              </p>
            </div>
            <HireButton
              key={hireKey}
              username={hire.username}
              displayName={hire.displayName}
              signedIn={hire.signedIn}
              isSelf={hire.isSelf}
              packSlug={hire.packSlug ?? null}
              packTitle={hire.packTitle ?? null}
              projectTitle={hire.packSlug ? null : (hire.projectTitle ?? null)}
              projectSlug={hire.packSlug ? null : (hire.projectSlug ?? null)}
            />
          </div>
        </div>
      )}
      <div className="mx-auto flex max-w-[1600px] items-center gap-3 px-4 py-2.5 sm:gap-4 sm:px-6">
        <Image
          src={track.coverImageUrl}
          alt=""
          width={40}
          height={40}
          className="h-10 w-10 shrink-0 rounded"
          unoptimized={track.coverImageUrl.endsWith(".svg") || track.coverImageUrl.startsWith("/api/")}
        />
        <div className="min-w-0 sm:w-56">
          <p className="truncate text-sm font-semibold text-ax-white" data-testid="now-playing-title">
            {track.title}
          </p>
          <p className="truncate text-xs text-ax-silver">
            {error ? <span className="text-status-error">{error}</span> : track.creatorName}
          </p>
        </div>

        <button
          type="button"
          onClick={() => toggle(track)}
          aria-label={isPlaying ? "Pause" : "Play"}
          className="grid h-9 w-9 shrink-0 place-items-center rounded-full bg-ax-white text-ax-black hover:scale-105"
        >
          {isPlaying ? <PauseIcon className="h-4 w-4" /> : <PlayIcon className="h-4 w-4" />}
        </button>

        <div className="hidden flex-1 items-center gap-3 sm:flex">
          <span className="tabular w-10 text-right text-xs text-ax-silver">{formatDuration(currentTime)}</span>
          <input
            type="range"
            min={0}
            max={duration || 0}
            step={0.1}
            value={Math.min(currentTime, duration || 0)}
            onChange={(e) => seek(Number(e.target.value))}
            aria-label="Seek"
            className="ax-range flex-1"
            style={{ ["--progress" as string]: `${progress}%` }}
          />
          <span className="tabular w-10 text-xs text-ax-silver">{formatDuration(duration)}</span>
        </div>

        {hire && (
          <button
            type="button"
            onClick={() => setDrawerOpen((o) => !o)}
            aria-expanded={drawerOpen}
            aria-controls="hire-drawer"
            data-testid="hire-drawer-toggle"
            className={clsx(
              "ml-auto shrink-0 rounded-full border px-3 py-1.5 text-xs font-semibold sm:ml-0",
              drawerOpen ? "border-ax-electric bg-ax-electric/15 text-ax-white" : "border-ax-border text-ax-silver hover:text-ax-white",
            )}
          >
            Hire<span className="hidden md:inline"> {hire.displayName}</span>
          </button>
        )}

        {ab && (
          <div role="group" aria-label="A/B comparison" className={clsx("flex shrink-0 rounded-md border border-ax-border p-0.5", hire ? "" : "ml-auto sm:ml-0")}>
            {track.sources
              .filter((s) => s.variant !== "primary")
              .map((s) => {
                const active = s.id === sourceId;
                return (
                  <button
                    key={s.id}
                    type="button"
                    onClick={() => selectSource(s.id)}
                    aria-pressed={active}
                    title={s.label}
                    data-testid={`ab-${COMPARISON_LETTER[s.variant]}`}
                    className={clsx(
                      "rounded px-2.5 py-1 text-xs font-semibold",
                      active ? "bg-ax-electric text-ax-white" : "text-ax-silver hover:text-ax-white",
                    )}
                  >
                    {COMPARISON_LETTER[s.variant]}
                    <span className="hidden lg:inline"> · {s.label}</span>
                  </button>
                );
              })}
          </div>
        )}
      </div>
    </section>
  );
}
