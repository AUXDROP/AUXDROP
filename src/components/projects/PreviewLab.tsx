"use client";

import clsx from "clsx";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import type { AudioSource } from "@/lib/types";
import { useAudioStore } from "@/components/audio/audio-store";
import { PauseIcon, PlayIcon } from "@/components/audio/icons";
import { Waveform } from "@/components/audio/Waveform";
import { acquireAudioContext, disposeEngine, releaseAudioContext, suspendIdle } from "@/lib/audio/web-audio";
import { loopPosition, loopRegion, seamOffset, type LoopRegion } from "@/lib/audio/loop";
import { dbToGain, nextVariation, rateToSemitones, NO_VARIATION, type Variation } from "@/lib/audio/variation";
import { BED_PRESETS, renderBed, type BedPreset } from "@/lib/audio/beds";
import { formatDuration } from "@/lib/validation/audio";
import { sendStat } from "@/lib/analytics/beacon";

/** A creator-provided ambience bed (one of their own published ambience projects). */
export interface LabBed {
  id: string;
  label: string;
  url: string;
}

/** Files this short get the one-shot trigger and variation controls. */
export const ONE_SHOT_MAX_SECONDS = 30;

interface Voice {
  src: AudioBufferSourceNode;
  nodes: AudioNode[];
}

interface Engine {
  ctx: AudioContext;
  master: GainNode;
  previewBus: GainNode;
  bedBus: GainNode;
  buffer: Promise<AudioBuffer> | null;
  main: (Voice & { offset: number; startedAt: number; rate: number; region: LoopRegion; looping: boolean; length: number }) | null;
  hits: Set<Voice>;
  bed: AudioBufferSourceNode | null;
  bedKey: string | null;
  beds: Map<string, Promise<AudioBuffer>>;
}

/** Equal-power balance: 0 = preview only, 1 = bed only. */
export function balanceGains(balance: number): { preview: number; bed: number } {
  const b = Math.max(0, Math.min(1, balance));
  return { preview: Math.cos((b * Math.PI) / 2), bed: Math.sin((b * Math.PI) / 2) };
}

function stopVoice(v: Voice) {
  v.src.onended = null;
  try {
    v.src.stop();
  } catch {
    /* not started / ended */
  }
  for (const n of v.nodes) n.disconnect();
}

/**
 * "Test it like a game" (Technical Architecture doc, section 4): seamless loop
 * mode with the file's own loop points and a jump to the seam, one-shot
 * triggers through a variation engine (random pitch, level, and pan), and a
 * background bed under the preview with a balance slider.
 *
 * Uses the app's single AudioContext (acquireAudioContext) and claims playback
 * in the audio store like the stem mixer, so only one engine ever plays; it
 * disposes everything on unmount.
 */
export function PreviewLab({
  projectId,
  source,
  defaultLoop,
  beds = [],
  statsProjectId,
}: {
  projectId: string;
  source: AudioSource;
  defaultLoop: boolean;
  beds?: LabBed[];
  statsProjectId?: string;
}) {
  const owner = `lab:${projectId}`;
  const [loopOn, setLoopOn] = useState(defaultLoop);
  const [pitchOn, setPitchOn] = useState(true);
  const [panOn, setPanOn] = useState(false);
  const [bedKey, setBedKey] = useState<string>("off");
  const [balance, setBalance] = useState(0.3);
  const [running, setRunning] = useState(false);
  const [mainPlaying, setMainPlaying] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [position, setPosition] = useState(0);
  const [length, setLength] = useState(source.durationSeconds);
  const [region, setRegion] = useState<LoopRegion>(() => loopRegion(source.loop, source.durationSeconds));
  const [lastHit, setLastHit] = useState<Variation | null>(null);
  const engine = useRef<Engine | null>(null);
  const raf = useRef<number | null>(null);
  const mounted = useRef(true);
  const stemOwner = useAudioStore((s) => s.stemOwner);
  const oneShot = source.durationSeconds <= ONE_SHOT_MAX_SECONDS;
  const settings = useRef({ loopOn, pitchOn, panOn, bedKey, balance });
  settings.current = { loopOn, pitchOn, panOn, bedKey, balance };

  const bedOptions = useMemo(
    () => [
      ...BED_PRESETS.map((b) => ({ key: `preset:${b.id}`, label: `${b.label} (test bed)` })),
      ...beds.map((b) => ({ key: `url:${b.id}`, label: b.label })),
    ],
    [beds],
  );

  const allNodes = (e: Engine): AudioNode[] => [
    ...(e.main ? [e.main.src, ...e.main.nodes] : []),
    ...[...e.hits].flatMap((h) => [h.src, ...h.nodes]),
    ...(e.bed ? [e.bed] : []),
    e.previewBus,
    e.bedBus,
    e.master,
  ];

  const cancelTick = () => {
    if (raf.current !== null) cancelAnimationFrame(raf.current);
    raf.current = null;
  };

  const teardown = useCallback(() => {
    cancelTick();
    const e = engine.current;
    engine.current = null;
    if (e) disposeEngine({ ctx: e.ctx, nodes: allNodes(e) });
  }, []);

  const ensureEngine = useCallback((): Engine => {
    if (engine.current) return engine.current;
    const ctx = acquireAudioContext(owner, () => {
      teardown();
      if (!mounted.current) return;
      setRunning(false);
      setMainPlaying(false);
    });
    const master = ctx.createGain();
    master.connect(ctx.destination);
    const g = balanceGains(settings.current.balance);
    const previewBus = ctx.createGain();
    previewBus.gain.value = g.preview;
    previewBus.connect(master);
    const bedBus = ctx.createGain();
    bedBus.gain.value = g.bed;
    bedBus.connect(master);
    engine.current = { ctx, master, previewBus, bedBus, buffer: null, main: null, hits: new Set(), bed: null, bedKey: null, beds: new Map() };
    return engine.current;
  }, [owner, teardown]);

  const mainBuffer = useCallback(
    (e: Engine) => {
      if (!e.buffer) {
        e.buffer = fetch(source.url)
          .then((r) => {
            if (!r.ok) throw new Error(`HTTP ${r.status}`);
            return r.arrayBuffer();
          })
          .then((b) => e.ctx.decodeAudioData(b));
        e.buffer.catch(() => {
          if (engine.current === e) e.buffer = null;
        });
      }
      return e.buffer;
    },
    [source.url],
  );

  const bedBuffer = useCallback(
    (e: Engine, key: string): Promise<AudioBuffer> => {
      let p = e.beds.get(key);
      if (!p) {
        if (key.startsWith("preset:")) {
          const [l, r] = renderBed(key.slice(7) as BedPreset, e.ctx.sampleRate);
          const buf = e.ctx.createBuffer(2, l.length, e.ctx.sampleRate);
          buf.copyToChannel(l, 0);
          buf.copyToChannel(r, 1);
          p = Promise.resolve(buf);
        } else {
          const bed = beds.find((b) => `url:${b.id}` === key);
          p = bed
            ? fetch(bed.url)
                .then((res) => {
                  if (!res.ok) throw new Error(`HTTP ${res.status}`);
                  return res.arrayBuffer();
                })
                .then((b) => e.ctx.decodeAudioData(b))
            : Promise.reject(new Error("unknown bed"));
          p.catch(() => e.beds.delete(key));
        }
        e.beds.set(key, p);
      }
      return p;
    },
    [beds],
  );

  const stopBed = (e: Engine) => {
    if (!e.bed) return;
    stopVoice({ src: e.bed, nodes: [] });
    e.bed = null;
    e.bedKey = null;
  };

  /** Starts (or swaps) the bed to match the current choice. */
  const syncBed = useCallback(
    async (e: Engine) => {
      const key = settings.current.bedKey;
      if (key === "off") return stopBed(e);
      if (e.bed && e.bedKey === key) return;
      const buf = await bedBuffer(e, key);
      if (engine.current !== e || settings.current.bedKey !== key) return;
      stopBed(e);
      const src = e.ctx.createBufferSource();
      src.buffer = buf;
      src.loop = true;
      src.connect(e.bedBus);
      src.start();
      e.bed = src;
      e.bedKey = key;
    },
    [bedBuffer],
  );

  const stopMain = (e: Engine) => {
    if (!e.main) return;
    stopVoice(e.main);
    e.main = null;
  };

  const stopAll = useCallback(() => {
    cancelTick();
    const e = engine.current;
    if (e) {
      stopMain(e);
      for (const h of e.hits) stopVoice(h);
      e.hits.clear();
      stopBed(e);
      suspendIdle(e.ctx);
    }
    setRunning(false);
    setMainPlaying(false);
    useAudioStore.getState().releaseStems(owner);
  }, [owner]);

  /** Common start: claim playback, resume, decode, start the bed. */
  const prepare = useCallback(async (): Promise<{ e: Engine; buf: AudioBuffer } | null> => {
    setError(null);
    setLoading(true);
    try {
      const e = ensureEngine();
      useAudioStore.getState().claimStems(owner);
      if (e.ctx.state === "suspended") await e.ctx.resume();
      const buf = await mainBuffer(e);
      if (!mounted.current || engine.current !== e) return null;
      setLength(buf.duration);
      setRegion(loopRegion(source.loop, buf.duration));
      await syncBed(e);
      if (!mounted.current || engine.current !== e) return null;
      setRunning(true);
      sendStat("play", statsProjectId);
      return { e, buf };
    } catch {
      if (mounted.current) setError("This preview couldn't be loaded. Try again.");
      stopAll();
      return null;
    } finally {
      if (mounted.current) setLoading(false);
    }
  }, [ensureEngine, owner, mainBuffer, source.loop, syncBed, statsProjectId, stopAll]);

  /** Routes a voice through its own gain (variation level) and optional panner into the preview bus. */
  const voice = (e: Engine, buf: AudioBuffer, v: Variation): Voice => {
    const src = e.ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = v.rate;
    const gain = e.ctx.createGain();
    gain.gain.value = dbToGain(v.gainDb);
    const nodes: AudioNode[] = [gain];
    if (v.pan !== 0 && typeof e.ctx.createStereoPanner === "function") {
      const pan = e.ctx.createStereoPanner();
      pan.pan.value = v.pan;
      src.connect(gain).connect(pan).connect(e.previewBus);
      nodes.push(pan);
    } else {
      src.connect(gain).connect(e.previewBus);
    }
    return { src, nodes };
  };

  const tick = useCallback(() => {
    const e = engine.current;
    const m = e?.main;
    if (!e || !m) return;
    const elapsed = e.ctx.currentTime - m.startedAt;
    setPosition(m.looping ? loopPosition(m.offset, elapsed, m.region, m.rate) : Math.min(m.length, m.offset + elapsed * m.rate));
    raf.current = requestAnimationFrame(tick);
  }, []);

  const playMain = useCallback(
    async (offset: number | "seam") => {
      const ready = await prepare();
      if (!ready) return;
      const { e, buf } = ready;
      stopMain(e);
      cancelTick();
      const reg = loopRegion(source.loop, buf.duration);
      const looping = offset === "seam" ? true : settings.current.loopOn;
      if (offset === "seam") setLoopOn(true);
      const from = offset === "seam" ? seamOffset(reg) : Math.min(Math.max(0, offset), Math.max(0, buf.duration - 0.01));
      // Looping previews stay at the creator's pitch so the seam is what you hear.
      const v = looping ? NO_VARIATION : nextVariation({ pitch: settings.current.pitchOn && oneShot, pan: settings.current.panOn && oneShot });
      const vc = voice(e, buf, v);
      vc.src.loop = looping;
      vc.src.loopStart = reg.start;
      vc.src.loopEnd = reg.end;
      const at = e.ctx.currentTime + 0.02;
      vc.src.start(at, from);
      vc.src.onended = () => {
        if (engine.current?.main?.src !== vc.src) return;
        stopMain(e);
        cancelTick();
        if (!mounted.current) return;
        setMainPlaying(false);
        setPosition(0);
        if (!e.bed && e.hits.size === 0) stopAll();
      };
      e.main = { ...vc, offset: from, startedAt: at, rate: v.rate, region: reg, looping, length: buf.duration };
      setMainPlaying(true);
      raf.current = requestAnimationFrame(tick);
    },
    [prepare, source.loop, oneShot, tick, stopAll],
  );

  const pauseMain = useCallback(() => {
    const e = engine.current;
    if (!e) return;
    stopMain(e);
    cancelTick();
    setMainPlaying(false);
    if (!e.bed && e.hits.size === 0) stopAll();
  }, [stopAll]);

  /** One-shot trigger through the variation engine; overlapping triggers are allowed, like a game. */
  const trigger = useCallback(async () => {
    const ready = await prepare();
    if (!ready) return;
    const { e, buf } = ready;
    const v = nextVariation({ pitch: settings.current.pitchOn, pan: settings.current.panOn });
    const vc = voice(e, buf, v);
    vc.src.onended = () => {
      stopVoice(vc);
      e.hits.delete(vc);
      if (engine.current === e && !e.main && !e.bed && e.hits.size === 0 && mounted.current) stopAll();
    };
    e.hits.add(vc);
    vc.src.start();
    setLastHit(v);
  }, [prepare, stopAll]);

  // Balance slider.
  useEffect(() => {
    const e = engine.current;
    if (!e) return;
    const g = balanceGains(balance);
    e.previewBus.gain.setTargetAtTime(g.preview, e.ctx.currentTime, 0.02);
    e.bedBus.gain.setTargetAtTime(g.bed, e.ctx.currentTime, 0.02);
  }, [balance]);

  // Bed choice while running.
  useEffect(() => {
    const e = engine.current;
    if (!e || !running) return;
    void syncBed(e).catch(() => mounted.current && setError("That bed couldn't be loaded."));
  }, [bedKey, running, syncBed]);

  // Loop toggle while the main voice plays.
  useEffect(() => {
    const m = engine.current?.main;
    if (!m) return;
    m.src.loop = loopOn;
    m.looping = loopOn;
  }, [loopOn]);

  // Another engine (single track, stem mixer, scene preview) took over: stop.
  useEffect(() => {
    if (running && stemOwner !== owner) stopAll();
  }, [stemOwner, running, owner, stopAll]);

  // "T" fires a trigger while the lab is running.
  useEffect(() => {
    if (!running || !oneShot) return;
    const onKey = (ev: KeyboardEvent) => {
      const t = ev.target as HTMLElement | null;
      if (ev.metaKey || ev.ctrlKey || ev.altKey || (t && /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName))) return;
      if (ev.key === "t" || ev.key === "T") {
        ev.preventDefault();
        void trigger();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [running, oneShot, trigger]);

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

  const regionFractions = length > 0 ? { start: region.start / length, end: region.end / length } : null;
  const toggleCls = (on: boolean) =>
    clsx(
      "rounded-full border px-3 py-1.5 text-xs font-semibold transition-colors",
      on ? "border-ax-electric bg-ax-electric/15 text-ax-white" : "border-ax-border text-ax-silver hover:text-ax-white",
    );

  return (
    <section aria-labelledby="lab-h" className="flex flex-col gap-4 rounded-xl border border-ax-border bg-ax-dark p-4" data-testid="preview-lab" data-state={running ? "running" : "stopped"}>
      <div className="flex flex-wrap items-start justify-between gap-3">
        <div>
          <h2 id="lab-h" className="font-display text-lg font-semibold">Test it like a game</h2>
          <p className="mt-0.5 max-w-xl text-sm text-ax-silver">
            Check the loop seam, fire it the way an engine would, and hear it under a background bed.
          </p>
        </div>
        {running && (
          <button type="button" onClick={stopAll} data-testid="lab-stop" className="rounded-full border border-ax-border px-4 py-1.5 text-sm font-semibold hover:border-ax-silver">
            Stop all
          </button>
        )}
      </div>

      <Waveform
        peaks={source.peaks}
        seed={source.id}
        progress={length > 0 && mainPlaying ? position / length : 0}
        loop={loopOn ? regionFractions : null}
        onSeek={(f) => void playMain(f * length)}
        testId="lab-waveform"
      />

      <div className="flex flex-wrap items-center gap-2">
        <button
          type="button"
          onClick={() => (mainPlaying ? pauseMain() : void playMain(0))}
          disabled={loading}
          aria-label={mainPlaying ? "Pause preview" : loopOn ? "Play seamless loop" : "Play preview"}
          data-testid="lab-play"
          data-state={mainPlaying ? "playing" : "idle"}
          className="inline-flex items-center gap-2 rounded-full bg-ax-signal px-4 py-2 text-sm font-semibold hover:bg-ax-signal/90 disabled:opacity-60"
        >
          {mainPlaying ? <PauseIcon className="h-4 w-4" /> : <PlayIcon className="h-4 w-4" />}
          {loading ? "Loading…" : mainPlaying ? "Pause" : loopOn ? "Play loop" : "Play"}
        </button>
        <button
          type="button"
          onClick={() => void playMain("seam")}
          disabled={loading}
          data-testid="lab-seam"
          className="rounded-full border border-ax-border px-4 py-2 text-sm font-semibold hover:border-ax-silver disabled:opacity-60"
        >
          Hear the seam
        </button>
        {oneShot && (
          <button
            type="button"
            onClick={() => void trigger()}
            disabled={loading}
            data-testid="lab-trigger"
            className="inline-flex items-center gap-2 rounded-full border border-ax-border px-4 py-2 text-sm font-semibold hover:border-ax-silver disabled:opacity-60"
          >
            Trigger <kbd className="rounded border border-ax-border px-1.5 text-xs text-ax-silver">T</kbd>
          </button>
        )}
        <span className="tabular ml-auto text-xs text-ax-silver">
          {formatDuration(mainPlaying ? position : 0)} / {formatDuration(length)}
        </span>
      </div>

      <div className="flex flex-wrap items-center gap-2" role="group" aria-label="Playback options">
        <button type="button" aria-pressed={loopOn} onClick={() => setLoopOn((v) => !v)} className={toggleCls(loopOn)} data-testid="lab-loop">
          Seamless loop
        </button>
        {oneShot && (
          <>
            <button type="button" aria-pressed={pitchOn} onClick={() => setPitchOn((v) => !v)} className={toggleCls(pitchOn)} data-testid="lab-pitch">
              Randomize pitch (±10%)
            </button>
            <button type="button" aria-pressed={panOn} onClick={() => setPanOn((v) => !v)} className={toggleCls(panOn)} data-testid="lab-pan">
              Stereo pan
            </button>
          </>
        )}
      </div>
      <p className="text-xs text-ax-muted" data-testid="lab-loop-info">
        {region.from === "file" ? (
          <>
            Loop points from the file: <span className="tabular text-ax-silver">{region.start.toFixed(3)} s</span> to{" "}
            <span className="tabular text-ax-silver">{region.end.toFixed(3)} s</span>.
          </>
        ) : (
          <>No loop points in the file, so the whole file loops.</>
        )}
        {oneShot && " Each trigger varies speed 0.9 to 1.1 and level ±1.5 dB when Randomize pitch is on."}
      </p>
      {lastHit && (
        <p className="tabular text-xs text-ax-silver" data-testid="lab-last-hit" aria-live="polite">
          Last trigger: speed {lastHit.rate.toFixed(3)} ({rateToSemitones(lastHit.rate) >= 0 ? "+" : ""}
          {rateToSemitones(lastHit.rate).toFixed(2)} st), {lastHit.gainDb >= 0 ? "+" : ""}
          {lastHit.gainDb.toFixed(1)} dB
          {lastHit.pan !== 0 && `, pan ${lastHit.pan < 0 ? "L" : "R"} ${Math.abs(lastHit.pan).toFixed(2)}`}
        </p>
      )}

      <div className="grid gap-3 sm:grid-cols-[minmax(0,1fr)_220px]">
        <label className="flex flex-col gap-1 text-sm">
          <span className="text-ax-silver">Background bed</span>
          <select
            value={bedKey}
            onChange={(e) => setBedKey(e.target.value)}
            data-testid="lab-bed"
            className="rounded-md border border-ax-border bg-ax-black px-3 py-2 text-sm"
          >
            <option value="off">Off</option>
            {bedOptions.map((b) => (
              <option key={b.key} value={b.key}>
                {b.label}
              </option>
            ))}
          </select>
        </label>
        <label className="flex flex-col gap-1 text-sm">
          <span className="flex justify-between text-ax-silver">
            <span>Preview</span>
            <span>Bed</span>
          </span>
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={balance}
            onChange={(e) => setBalance(Number(e.target.value))}
            aria-label="Balance between preview and bed"
            data-testid="lab-balance"
            className="mt-2 accent-[#FF3B30]"
          />
        </label>
      </div>
      {bedKey.startsWith("preset:") && (
        <p className="text-xs text-ax-muted">Test beds are synthesized in your browser to stand in for a game scene.</p>
      )}
      {error && (
        <p role="alert" className="text-sm text-status-error">
          {error}
        </p>
      )}
    </section>
  );
}
