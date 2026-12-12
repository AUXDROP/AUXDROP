"use client";

import clsx from "clsx";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { StemSource } from "@/lib/types";
import { useAudioStore } from "@/components/audio/audio-store";
import { PauseIcon, PlayIcon } from "@/components/audio/icons";
import { effectiveGains, playheadPosition, type StemChannel } from "@/lib/audio/stem-mix";
import { formatDuration } from "@/lib/validation/audio";
import { sendStat } from "@/lib/analytics/beacon";
import { acquireAudioContext, disposeEngine, releaseAudioContext, suspendIdle } from "@/lib/audio/web-audio";

type Status = "idle" | "loading" | "ready" | "error";

interface Engine {
  ctx: AudioContext;
  master: GainNode;
  gains: GainNode[];
  buffers: AudioBuffer[];
  sources: AudioBufferSourceNode[];
  /** ctx.currentTime at which position 0 played (valid while playing). */
  startedAt: number;
}

const allNodes = (e: Engine): AudioNode[] => [...e.sources, ...e.gains, e.master];

/** Fades gain changes over ~20 ms so solo/mute/intensity moves don't click. */
const RAMP = 0.02;

/**
 * Interactive stem mixer (Stage 2). Loads a project's stems only when someone
 * opens it, decodes them into one AudioContext, and starts every layer on the
 * same clock so they stay sample-aligned. Solo, mute, level per stem, a
 * seamless loop, and an intensity slider that brings layers in by order.
 *
 * One active engine: playing here claims playback in the audio store (which
 * pauses the single-track player), and starting a single track makes this
 * mixer stop.
 */
export function StemMixer({
  ownerId,
  title,
  stems,
  defaultLoop = true,
  specs = [],
  statsProjectId,
}: {
  ownerId: string;
  title: string;
  stems: StemSource[];
  defaultLoop?: boolean;
  /** Creator-declared spec chips (loop, format, channels, tools) shown with the mixer. */
  specs?: string[];
  /** Project id for the anonymous audition count (Creator Pro analytics). */
  statsProjectId?: string;
}) {
  const ordered = useMemo(() => [...stems].sort((a, b) => a.sortOrder - b.sortOrder), [stems]);
  const [status, setStatus] = useState<Status>("idle");
  const [error, setError] = useState<string | null>(null);
  const [playing, setPlaying] = useState(false);
  const [position, setPosition] = useState(0);
  const [duration, setDuration] = useState(Math.min(...ordered.map((s) => s.durationSeconds)));
  const [loop, setLoop] = useState(defaultLoop);
  const [intensity, setIntensity] = useState(1);
  const [channels, setChannels] = useState<StemChannel[]>(() =>
    ordered.map((s) => ({ level: s.defaultGain ?? 1, muted: false, soloed: false })),
  );
  const engine = useRef<Engine | null>(null);
  const raf = useRef<number | null>(null);
  const mounted = useRef(true);
  const engineKey = `mixer:${ownerId}`;
  const loopRef = useRef(loop);
  loopRef.current = loop;

  const gains = useMemo(() => effectiveGains(channels, intensity), [channels, intensity]);
  const gainsRef = useRef(gains);
  gainsRef.current = gains;

  const stemOwner = useAudioStore((s) => s.stemOwner);
  const { claimStems, releaseStems } = useAudioStore.getState();

  // ---- engine helpers ------------------------------------------------------

  const stopSources = useCallback(() => {
    const e = engine.current;
    if (!e) return;
    for (const src of e.sources) {
      src.onended = null;
      try {
        src.stop();
      } catch {
        /* already stopped */
      }
      src.disconnect();
    }
    e.sources = [];
    if (raf.current !== null) cancelAnimationFrame(raf.current);
    raf.current = null;
  }, []);

  const currentPosition = useCallback(() => {
    const e = engine.current;
    if (!e || e.sources.length === 0) return position;
    return playheadPosition(e.ctx.currentTime - e.startedAt, e.buffers[0] ? Math.min(...e.buffers.map((b) => b.duration)) : 0, loopRef.current);
  }, [position]);

  const pause = useCallback(
    (release = true) => {
      const pos = currentPosition();
      stopSources();
      setPlaying(false);
      setPosition(pos);
      if (release) releaseStems(ownerId);
      suspendIdle(engine.current?.ctx);
    },
    [currentPosition, stopSources, releaseStems, ownerId],
  );

  const start = useCallback(
    async (offset: number) => {
      const e = engine.current;
      if (!e) return;
      stopSources();
      if (e.ctx.state === "suspended") await e.ctx.resume();
      const len = Math.min(...e.buffers.map((b) => b.duration));
      const at = e.ctx.currentTime + 0.05; // same start time for every layer
      const from = Math.min(Math.max(0, offset), Math.max(0, len - 0.01));
      e.sources = e.buffers.map((buf, i) => {
        const src = e.ctx.createBufferSource();
        src.buffer = buf;
        src.loop = loopRef.current;
        src.loopStart = 0;
        src.loopEnd = len;
        src.connect(e.gains[i]!);
        src.start(at, from);
        return src;
      });
      e.sources[0]!.onended = () => {
        if (loopRef.current) return;
        stopSources();
        setPlaying(false);
        setPosition(0);
        releaseStems(ownerId);
        suspendIdle(engine.current?.ctx);
      };
      e.startedAt = at - from;
      claimStems(ownerId);
      setPlaying(true);
      sendStat("audition", statsProjectId);
      const tick = () => {
        const cur = engine.current;
        if (!cur) return;
        setPosition(playheadPosition(cur.ctx.currentTime - cur.startedAt, len, loopRef.current));
        raf.current = requestAnimationFrame(tick);
      };
      raf.current = requestAnimationFrame(tick);
    },
    [stopSources, claimStems, releaseStems, ownerId, statsProjectId],
  );

  const load = useCallback(async () => {
    setStatus("loading");
    setError(null);
    let ctx: AudioContext | null = null;
    try {
      // One live AudioContext app-wide: another mixer or scene preview is disposed
      // here, and this one is disposed if another takes over later.
      const live = acquireAudioContext(engineKey, () => {
        if (raf.current !== null) cancelAnimationFrame(raf.current);
        raf.current = null;
        disposeEngine(engine.current ? { ctx: engine.current.ctx, nodes: allNodes(engine.current) } : null);
        engine.current = null;
        if (!mounted.current) return;
        setPlaying(false);
        setStatus("idle");
        releaseStems(ownerId);
      });
      ctx = live;
      const master = live.createGain();
      master.connect(live.destination);
      const buffers = await Promise.all(
        ordered.map(async (s) => {
          const res = await fetch(s.url);
          if (!res.ok) throw new Error(`HTTP ${res.status}`);
          return live.decodeAudioData(await res.arrayBuffer());
        }),
      );
      const gainNodes = buffers.map((_, i) => {
        const g = live.createGain();
        g.gain.value = gainsRef.current[i] ?? 1;
        g.connect(master);
        return g;
      });
      if (!mounted.current) {
        // Unmounted (route change) while decoding: free everything now.
        disposeEngine({ ctx: live, nodes: [master, ...gainNodes] });
        releaseAudioContext(engineKey);
        return;
      }
      engine.current = { ctx: live, master, gains: gainNodes, buffers, sources: [], startedAt: 0 };
      setDuration(Math.min(...buffers.map((b) => b.duration)));
      setStatus("ready");
      await start(0);
    } catch {
      if (ctx && !engine.current) {
        disposeEngine({ ctx, nodes: [] });
        releaseAudioContext(engineKey);
      }
      if (!mounted.current) return;
      setStatus("error");
      setError("The stems couldn't be loaded. Try again.");
    }
  }, [ordered, start, engineKey, ownerId, releaseStems]);

  // ---- effects -------------------------------------------------------------

  // Apply gains whenever solo / mute / level / intensity change.
  useEffect(() => {
    const e = engine.current;
    if (!e) return;
    gains.forEach((g, i) => e.gains[i]?.gain.setTargetAtTime(g, e.ctx.currentTime, RAMP));
  }, [gains]);

  // Loop on/off while playing.
  useEffect(() => {
    engine.current?.sources.forEach((s) => (s.loop = loop));
  }, [loop]);

  // Another engine took over (a single track started, or another mixer): stop.
  useEffect(() => {
    if (playing && stemOwner !== ownerId) pause(false);
  }, [stemOwner, playing, ownerId, pause]);

  // Unmount (route change): stop sources, disconnect every node, close the context.
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      if (raf.current !== null) cancelAnimationFrame(raf.current);
      const e = engine.current;
      disposeEngine(e ? { ctx: e.ctx, nodes: allNodes(e) } : null);
      engine.current = null;
      releaseAudioContext(engineKey);
      useAudioStore.getState().releaseStems(ownerId);
    };
  }, [ownerId, engineKey]);

  // ---- UI --------------------------------------------------------------------

  const update = (i: number, patch: Partial<StemChannel>) =>
    setChannels((cs) => cs.map((c, j) => (j === i ? { ...c, ...patch } : c)));

  const onPlay = () => {
    if (status === "idle" || status === "error") return void load();
    if (status !== "ready") return;
    if (playing) pause();
    else void start(position >= duration - 0.01 ? 0 : position);
  };

  const progress = duration > 0 ? Math.min(100, (position / duration) * 100) : 0;
  const state = status === "loading" ? "loading" : playing ? "playing" : status === "ready" ? "paused" : "idle";

  return (
    <section
      aria-labelledby="stem-mixer-h"
      data-testid="stem-mixer"
      data-state={state}
      className="flex flex-col gap-4 rounded-xl border border-ax-border bg-ax-dark p-4"
    >
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 id="stem-mixer-h" className="font-display text-lg font-semibold">
            Stem mixer
          </h2>
          <p className="text-xs text-ax-silver">
            {ordered.length} layers. Solo, mute, and blend them, or raise the intensity like a game would.
          </p>
        </div>
        <button
          type="button"
          onClick={onPlay}
          disabled={status === "loading"}
          aria-label={`${playing ? "Pause" : "Play"} stems of ${title}`}
          aria-pressed={playing}
          data-testid="stem-play"
          className="grid h-12 w-12 shrink-0 place-items-center rounded-full bg-ax-electric text-ax-white shadow-lg transition-transform hover:scale-105 disabled:opacity-60"
        >
          {status === "loading" ? (
            <span className="h-4 w-4 animate-spin rounded-full border-2 border-ax-white/40 border-t-ax-white" aria-hidden />
          ) : playing ? (
            <PauseIcon />
          ) : (
            <PlayIcon />
          )}
        </button>
      </div>

      {specs.length > 0 && (
        <ul className="flex flex-wrap gap-1.5" aria-label="Specs, as described by the creator" data-testid="stem-specs">
          {specs.map((c) => (
            <li key={c} className="tabular rounded border border-ax-border px-1.5 py-0.5 text-[11px] text-ax-silver">
              {c}
            </li>
          ))}
        </ul>
      )}

      {status === "idle" && (
        <p className="text-xs text-ax-muted">Stems load when you press play ({ordered.length} files).</p>
      )}
      {error && (
        <p role="alert" className="text-sm text-status-error">
          {error}
        </p>
      )}

      <div className="flex items-center gap-3">
        <input
          type="range"
          min={0}
          max={duration || 0}
          step={0.01}
          value={Math.min(position, duration || 0)}
          disabled={status !== "ready"}
          onChange={(e) => {
            const v = Number(e.target.value);
            if (playing) void start(v);
            else setPosition(v);
          }}
          aria-label={`Seek in stems of ${title}`}
          className="ax-range w-full disabled:cursor-default"
          style={{ ["--progress" as string]: `${progress}%` }}
        />
        <span className="tabular shrink-0 text-xs text-ax-silver" data-testid="stem-time">
          {formatDuration(position)} / {formatDuration(duration)}
        </span>
      </div>

      <div className="grid gap-3 sm:grid-cols-[auto_1fr] sm:items-center">
        <label className="flex items-center gap-2 text-sm">
          <input
            type="checkbox"
            checked={loop}
            onChange={(e) => setLoop(e.target.checked)}
            data-testid="stem-loop"
            className="h-4 w-4 accent-ax-signal"
          />
          Loop seamlessly
        </label>
        <label className="flex items-center gap-3 text-sm">
          <span className="shrink-0">Intensity</span>
          <input
            type="range"
            min={0}
            max={100}
            step={1}
            value={Math.round(intensity * 100)}
            onChange={(e) => setIntensity(Number(e.target.value) / 100)}
            data-testid="stem-intensity"
            aria-label="Intensity"
            className="ax-range w-full"
            style={{ ["--progress" as string]: `${Math.round(intensity * 100)}%` }}
          />
          <span className="tabular w-10 shrink-0 text-right text-xs text-ax-silver">{Math.round(intensity * 100)}%</span>
        </label>
      </div>

      <ul className="flex flex-col gap-2" aria-label="Stems">
        {ordered.map((s, i) => {
          const c = channels[i]!;
          const audible = (gains[i] ?? 0) > 0;
          return (
            <li
              key={s.id}
              data-testid="stem-row"
              data-gain={gains[i]}
              className={clsx(
                "grid grid-cols-[minmax(0,1fr)_auto] items-center gap-x-3 gap-y-1.5 rounded-lg border px-3 py-2 sm:grid-cols-[10rem_auto_minmax(0,1fr)]",
                audible ? "border-ax-border" : "border-ax-border/50 opacity-60",
              )}
            >
              <span className="flex min-w-0 items-center gap-2 text-sm">
                <span aria-hidden className={clsx("h-2 w-2 shrink-0 rounded-full", audible ? "bg-ax-signal" : "bg-ax-muted")} />
                <span className="truncate font-medium">{s.label}</span>
              </span>
              <span className="flex gap-1.5">
                <button
                  type="button"
                  aria-pressed={c.soloed}
                  aria-label={`Solo ${s.label}`}
                  onClick={() => update(i, { soloed: !c.soloed })}
                  className={clsx(
                    "h-7 w-7 rounded text-xs font-bold",
                    c.soloed ? "bg-status-warning text-ax-black" : "border border-ax-border text-ax-silver hover:text-ax-white",
                  )}
                >
                  S
                </button>
                <button
                  type="button"
                  aria-pressed={c.muted}
                  aria-label={`Mute ${s.label}`}
                  onClick={() => update(i, { muted: !c.muted })}
                  className={clsx(
                    "h-7 w-7 rounded text-xs font-bold",
                    c.muted ? "bg-ax-signal text-ax-white" : "border border-ax-border text-ax-silver hover:text-ax-white",
                  )}
                >
                  M
                </button>
              </span>
              <input
                type="range"
                min={0}
                max={100}
                step={1}
                value={Math.round(c.level * 100)}
                onChange={(e) => update(i, { level: Number(e.target.value) / 100 })}
                aria-label={`${s.label} level`}
                className="ax-range col-span-2 w-full sm:col-span-1"
                style={{ ["--progress" as string]: `${Math.round(c.level * 100)}%` }}
              />
            </li>
          );
        })}
      </ul>
    </section>
  );
}
