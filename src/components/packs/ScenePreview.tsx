"use client";

import clsx from "clsx";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useAudioStore } from "@/components/audio/audio-store";
import { acquireAudioContext, disposeEngine, releaseAudioContext, suspendIdle } from "@/lib/audio/web-audio";
import { CATEGORY_LABELS, type ProjectCategory } from "@/lib/types";
import { dbToGain, nextVariation } from "@/lib/audio/variation";
import { preloadPreview } from "@/lib/audio/preload";

export interface SceneItem {
  id: string;
  title: string;
  url: string;
  category: ProjectCategory;
  loopable: boolean | null;
}

const BED_CATEGORIES: ProjectCategory[] = ["ambience", "game_music", "adaptive_music"];

/** Items that make sense as a looping bed (loopable, or ambience/music). */
export function bedCandidates(items: SceneItem[]): SceneItem[] {
  return items.filter((i) => i.loopable === true || (i.loopable !== false && BED_CATEGORIES.includes(i.category)));
}

interface Engine {
  ctx: AudioContext;
  master: GainNode;
  bedGain: GainNode;
  bed: AudioBufferSourceNode | null;
  /** One-shots currently sounding, with their variation nodes (disconnected when they end). */
  hits: Set<AudioBufferSourceNode>;
  hitNodes: Map<AudioBufferSourceNode, AudioNode[]>;
  buffers: Map<string, Promise<AudioBuffer>>;
}

/**
 * "Try it in a scene": loop one preview as a bed and fire the others over it
 * (buttons or keys 1-9), the way a game layers ambience, music, and one-shots.
 * Uses the app's single Web Audio context and claims playback like the stem
 * mixer, so only one engine ever plays.
 */
export function ScenePreview({ packId, items, coverUrl }: { packId: string; items: SceneItem[]; coverUrl: string }) {
  const owner = `scene:${packId}`;
  const beds = useMemo(() => bedCandidates(items), [items]);
  const [bedId, setBedId] = useState<string>(beds[0]?.id ?? "");
  const pads = useMemo(() => items.filter((i) => i.id !== bedId).slice(0, 9), [items, bedId]);
  const [bedLevel, setBedLevel] = useState(0.6);
  const [running, setRunning] = useState(false);
  const [loading, setLoading] = useState(false);
  const [lastHit, setLastHit] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [vary, setVary] = useState(true);
  const [pan, setPan] = useState(false);
  const varyRef = useRef({ vary, pan });
  varyRef.current = { vary, pan };
  const engine = useRef<Engine | null>(null);
  const mounted = useRef(true);
  const stemOwner = useAudioStore((s) => s.stemOwner);

  const teardown = useCallback(() => {
    const e = engine.current;
    engine.current = null;
    if (!e) return;
    disposeEngine({ ctx: e.ctx, nodes: [...(e.bed ? [e.bed] : []), ...e.hits, ...[...e.hitNodes.values()].flat(), e.bedGain, e.master] });
  }, []);

  const ensureEngine = useCallback((): Engine => {
    if (engine.current) return engine.current;
    const ctx = acquireAudioContext(owner, () => {
      teardown();
      if (mounted.current) setRunning(false);
    });
    const master = ctx.createGain();
    master.connect(ctx.destination);
    const bedGain = ctx.createGain();
    bedGain.gain.value = bedLevel;
    bedGain.connect(master);
    engine.current = { ctx, master, bedGain, bed: null, hits: new Set(), hitNodes: new Map(), buffers: new Map() };
    return engine.current;
  }, [owner, teardown, bedLevel]);

  const buffer = useCallback((e: Engine, item: SceneItem) => {
    let p = e.buffers.get(item.id);
    if (!p) {
      p = fetch(item.url)
        .then((r) => {
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          return r.arrayBuffer();
        })
        .then((b) => e.ctx.decodeAudioData(b));
      p.catch(() => e.buffers.delete(item.id));
      e.buffers.set(item.id, p);
    }
    return p;
  }, []);

  const stopBed = (e: Engine) => {
    if (!e.bed) return;
    e.bed.onended = null;
    try {
      e.bed.stop();
    } catch {
      /* not started */
    }
    e.bed.disconnect();
    e.bed = null;
  };

  const stop = useCallback(() => {
    const e = engine.current;
    if (e) {
      stopBed(e);
      for (const h of e.hits) {
        try {
          h.stop();
        } catch {
          /* ended */
        }
        h.disconnect();
        e.hitNodes.get(h)?.forEach((n) => n.disconnect());
      }
      e.hits.clear();
      e.hitNodes.clear();
      suspendIdle(e.ctx);
    }
    setRunning(false);
    useAudioStore.getState().releaseStems(owner);
  }, [owner]);

  const start = useCallback(async () => {
    setError(null);
    setLoading(true);
    try {
      const e = ensureEngine();
      useAudioStore.getState().claimStems(owner);
      if (e.ctx.state === "suspended") await e.ctx.resume();
      stopBed(e);
      const bedItem = items.find((i) => i.id === bedId);
      if (bedItem) {
        const buf = await buffer(e, bedItem);
        if (!mounted.current || engine.current !== e) return;
        const src = e.ctx.createBufferSource();
        src.buffer = buf;
        src.loop = true;
        src.connect(e.bedGain);
        src.start();
        e.bed = src;
      }
      // Warm the pads so the first hit is instant.
      pads.forEach((p) => void buffer(e, p).catch(() => {}));
      if (mounted.current) setRunning(true);
    } catch {
      if (mounted.current) setError("The previews couldn't be loaded. Try again.");
      stop();
    } finally {
      if (mounted.current) setLoading(false);
    }
  }, [ensureEngine, owner, items, bedId, buffer, pads, stop]);

  const hit = useCallback(
    async (item: SceneItem) => {
      const e = ensureEngine();
      if (useAudioStore.getState().stemOwner !== owner) useAudioStore.getState().claimStems(owner);
      if (e.ctx.state === "suspended") await e.ctx.resume();
      try {
        const buf = await buffer(e, item);
        if (engine.current !== e) return;
        // Variation engine: each hit gets its own speed, level, and (optionally) stereo position.
        const v = nextVariation({ pitch: varyRef.current.vary, pan: varyRef.current.pan });
        const src = e.ctx.createBufferSource();
        src.buffer = buf;
        src.playbackRate.value = v.rate;
        const gain = e.ctx.createGain();
        gain.gain.value = dbToGain(v.gainDb);
        const nodes: AudioNode[] = [gain];
        if (v.pan !== 0 && typeof e.ctx.createStereoPanner === "function") {
          const p = e.ctx.createStereoPanner();
          p.pan.value = v.pan;
          src.connect(gain).connect(p).connect(e.master);
          nodes.push(p);
        } else {
          src.connect(gain).connect(e.master);
        }
        src.onended = () => {
          src.disconnect();
          nodes.forEach((n) => n.disconnect());
          e.hits.delete(src);
          e.hitNodes.delete(src);
        };
        e.hits.add(src);
        e.hitNodes.set(src, nodes);
        src.start();
        setLastHit(item.id);
        if (!e.bed) setRunning(true);
      } catch {
        setError("That sound couldn't be loaded.");
      }
    },
    [ensureEngine, owner, buffer],
  );

  // Bed level follows the slider.
  useEffect(() => {
    const e = engine.current;
    e?.bedGain.gain.setTargetAtTime(bedLevel, e.ctx.currentTime, 0.02);
  }, [bedLevel]);

  // Another engine (single track or a stem mixer) took over: stop.
  useEffect(() => {
    if (running && stemOwner !== owner) stop();
  }, [stemOwner, running, owner, stop]);

  // Keys 1-9 fire pads while the scene runs.
  useEffect(() => {
    if (!running) return;
    const onKey = (ev: KeyboardEvent) => {
      const t = ev.target as HTMLElement | null;
      if (ev.metaKey || ev.ctrlKey || ev.altKey || (t && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      const n = Number(ev.key);
      if (n >= 1 && n <= pads.length) {
        ev.preventDefault();
        void hit(pads[n - 1]!);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [running, pads, hit]);

  // Unmount / route change: stop, disconnect, close the context.
  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      teardown();
      releaseAudioContext(owner);
      useAudioStore.getState().releaseStems(owner);
    };
  }, [owner, teardown]);

  if (items.length < 2) return null;

  return (
    <section aria-labelledby="scene-h" className="overflow-hidden rounded-xl border border-ax-border bg-ax-surface" data-testid="scene-preview">
      <div className="relative">
        <div aria-hidden className="absolute inset-0 bg-cover bg-center opacity-25 blur-md" style={{ backgroundImage: `url(${coverUrl})` }} />
        <div className="relative flex flex-col gap-4 p-5">
          <div className="flex flex-wrap items-start justify-between gap-3">
            <div>
              <h2 id="scene-h" className="font-display text-lg font-semibold">Try it in a scene</h2>
              <p className="mt-0.5 max-w-xl text-sm text-ax-silver">
                Loop one preview as the bed and fire the others over it, the way a game layers ambience, music, and one-shots.
                Keys 1 to {Math.min(9, pads.length)} trigger the pads.
              </p>
            </div>
            <button
              type="button"
              onClick={() => (running ? stop() : void start())}
              disabled={loading}
              data-testid="scene-toggle"
              data-state={running ? "running" : "stopped"}
              className={clsx(
                "rounded-full px-5 py-2 text-sm font-semibold disabled:opacity-60",
                running ? "border border-ax-border bg-ax-black hover:border-ax-silver" : "bg-ax-signal hover:bg-ax-signal/90",
              )}
            >
              {loading ? "Loading…" : running ? "Stop scene" : "Start scene"}
            </button>
          </div>

          <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_200px]">
            <label className="flex flex-col gap-1 text-sm">
              <span className="text-ax-silver">Bed (loops)</span>
              <select
                value={bedId}
                onChange={(e) => {
                  setBedId(e.target.value);
                  if (running) stop();
                }}
                data-testid="scene-bed"
                className="rounded-md border border-ax-border bg-ax-black px-3 py-2 text-sm"
              >
                <option value="">No bed</option>
                {items.map((i) => (
                  <option key={i.id} value={i.id}>
                    {i.title} ({CATEGORY_LABELS[i.category]})
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-sm">
              <span className="text-ax-silver">
                Bed level <span className="tabular text-ax-white">{Math.round(bedLevel * 100)}%</span>
              </span>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={bedLevel}
                onChange={(e) => setBedLevel(Number(e.target.value))}
                aria-label="Bed level"
                className="mt-2 accent-[#FF3B30]"
              />
            </label>
          </div>

          <div className="flex flex-wrap gap-2" role="group" aria-label="Pad options">
            <button
              type="button"
              aria-pressed={vary}
              onClick={() => setVary((x) => !x)}
              data-testid="scene-vary"
              className={clsx(
                "rounded-full border px-3 py-1.5 text-xs font-semibold",
                vary ? "border-ax-electric bg-ax-electric/15 text-ax-white" : "border-ax-border text-ax-silver hover:text-ax-white",
              )}
            >
              Randomize pitch (±10%)
            </button>
            <button
              type="button"
              aria-pressed={pan}
              onClick={() => setPan((x) => !x)}
              data-testid="scene-pan"
              className={clsx(
                "rounded-full border px-3 py-1.5 text-xs font-semibold",
                pan ? "border-ax-electric bg-ax-electric/15 text-ax-white" : "border-ax-border text-ax-silver hover:text-ax-white",
              )}
            >
              Stereo pan
            </button>
          </div>

          <ul className="grid grid-cols-2 gap-2 sm:grid-cols-3" aria-label="Sound pads">
            {pads.map((p, i) => (
              <li key={p.id}>
                <button
                  type="button"
                  onClick={() => void hit(p)}
                  onPointerEnter={() => {
                    // Speculative preload: decode this pad before the click when the scene is live.
                    const e = engine.current;
                    if (e) void buffer(e, p).catch(() => {});
                    else preloadPreview(p.url);
                  }}
                  onFocus={() => preloadPreview(p.url)}
                  data-testid="scene-pad"
                  className={clsx(
                    "flex w-full items-center gap-2 rounded-lg border px-3 py-3 text-left text-sm font-semibold transition-colors",
                    lastHit === p.id ? "border-ax-signal bg-ax-signal/15" : "border-ax-border bg-ax-black/70 hover:border-ax-silver",
                  )}
                >
                  <kbd className="tabular rounded border border-ax-border px-1.5 text-xs text-ax-silver">{i + 1}</kbd>
                  <span className="line-clamp-1">{p.title}</span>
                </button>
              </li>
            ))}
          </ul>
          {error && (
            <p role="alert" className="text-sm text-status-error">
              {error}
            </p>
          )}
        </div>
      </div>
    </section>
  );
}
