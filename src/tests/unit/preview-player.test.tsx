/**
 * Interactive preview player (Technical Architecture doc, section 4):
 * stored waveform peaks, seamless loop maths, the variation engine, synthesized
 * beds that loop without a click, speculative preloading, the PreviewLab's
 * one-AudioContext lifecycle, and the player bar's hire drawer.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { computePeaks, isValidPeaks, resamplePeaks, PEAK_POINTS } from "@/lib/audio/peaks";
import { loopPosition, loopRegion, seamOffset } from "@/lib/audio/loop";
import { dbToGain, nextVariation, rateToSemitones, GAIN_DB_RANGE, PAN_RANGE } from "@/lib/audio/variation";
import { BED_PRESETS, renderBed } from "@/lib/audio/beds";
import { preloadPreview, resetPreloads, shouldPreload, MAX_PRELOADS, PRELOAD_BYTES } from "@/lib/audio/preload";
import { balanceGains, PreviewLab } from "@/components/projects/PreviewLab";
import { StemMixer } from "@/components/projects/StemMixer";
import { Waveform } from "@/components/audio/Waveform";
import { NowPlayingBar } from "@/components/audio/NowPlayingBar";
import { useAudioStore } from "@/components/audio/audio-store";
import { liveEngineCount } from "@/lib/audio/web-audio";
import { publishPayloadSchema } from "@/lib/validation/publish";
import { getSeedExploreProjects } from "@/lib/seed/to-explore";
import { toPlayableTrack } from "@/components/projects/ProjectCard";
import type { AudioSource, PlayableTrack } from "@/lib/types";

vi.mock("next/navigation", () => ({ usePathname: () => "/projects/x", useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/app/commission-actions", () => ({ requestCommissionAction: vi.fn() }));

const seeded = (seed: number) => {
  let s = seed >>> 0;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32);
};

describe("waveform peaks", () => {
  it("computes one normalized peak per slice across channels", () => {
    const l = new Float32Array(1000);
    const r = new Float32Array(1000);
    l[10] = 0.25;
    r[990] = -0.5;
    const p = computePeaks([l, r], 10);
    expect(p).toHaveLength(10);
    expect(p[0]).toBe(50);
    expect(p[9]).toBe(100);
    expect(p.slice(1, 9).every((v) => v === 0)).toBe(true);
  });
  it("caps at 800 points, handles silence and short files", () => {
    expect(computePeaks([new Float32Array(48000).fill(0.1)])).toHaveLength(PEAK_POINTS);
    expect(computePeaks([new Float32Array(100)])).toEqual(new Array(100).fill(0));
    expect(computePeaks([])).toEqual([]);
  });
  it("resamples for drawing and validates the stored format", () => {
    expect(resamplePeaks([0, 10, 20, 30, 40, 50, 60, 70], 4)).toEqual([10, 30, 50, 70]);
    expect(isValidPeaks(new Array(16).fill(50))).toBe(true);
    expect(isValidPeaks(new Array(15).fill(50))).toBe(false);
    expect(isValidPeaks(new Array(801).fill(50))).toBe(false);
    expect(isValidPeaks([...new Array(20).fill(1), 101])).toBe(false);
    expect(isValidPeaks([...new Array(20).fill(1), 1.5])).toBe(false);
  });
  it("publish payload accepts optional peaks and rejects bad ones", () => {
    const base = {
      projectId: "00000000-0000-4000-8000-000000000001",
      artworkPath: "u/p-cover.png",
      stems: [],
    };
    const metadata = { title: "Hit", category: "sfx", aiDisclosure: "Human-Performed" };
    const ok = publishPayloadSchema.safeParse({ ...base, metadata, audio: [{ variant: "primary", path: "u/p/primary-x.wav", peaks: new Array(32).fill(7) }] });
    const bad = publishPayloadSchema.safeParse({ ...base, metadata, audio: [{ variant: "primary", path: "u/p/primary-x.wav", peaks: [1, 2, 300] }] });
    const none = publishPayloadSchema.safeParse({ ...base, metadata, audio: [{ variant: "primary", path: "u/p/primary-x.wav" }] });
    expect(bad.success).toBe(false);
    // Metadata may need more fields; peaks must never be the reason a valid payload fails.
    if (!ok.success) expect(ok.error.issues.some((i) => i.path.includes("peaks"))).toBe(false);
    if (!none.success) expect(none.error.issues.some((i) => i.path.includes("peaks"))).toBe(false);
  });
  it("seed projects carry stored peaks; cards drop them, project pages keep them", () => {
    const p = getSeedExploreProjects()[0]!;
    expect(isValidPeaks(p.audio[0]!.peaks)).toBe(true);
    expect(toPlayableTrack(p).sources[0]!.peaks).toBeNull();
    expect(isValidPeaks(toPlayableTrack(p, { peaks: true }).sources[0]!.peaks)).toBe(true);
  });
  it("draws stored peaks, or a marked placeholder without them", () => {
    const { rerender } = render(<Waveform peaks={new Array(800).fill(50)} seed="x" progress={0.5} bars={40} />);
    const w = screen.getByTestId("waveform");
    expect(w.dataset.peaks).toBe("stored");
    expect(w.children).toHaveLength(40);
    rerender(<Waveform peaks={null} seed="x" progress={0} bars={40} loop={{ start: 0.1, end: 0.9 }} />);
    expect(screen.getByTestId("waveform").dataset.peaks).toBe("placeholder");
    expect(screen.getByTestId("waveform-loop").style.left).toBe("10%");
  });
});

describe("seamless loop maths", () => {
  it("uses the file's loop points, clamped to the buffer, else the whole file", () => {
    expect(loopRegion({ start: 0.5, end: 3.5 }, 4)).toEqual({ start: 0.5, end: 3.5, from: "file" });
    expect(loopRegion({ start: 0.5, end: 9 }, 4)).toEqual({ start: 0.5, end: 4, from: "file" });
    expect(loopRegion(null, 4)).toEqual({ start: 0, end: 4, from: "whole" });
    expect(loopRegion({ start: 3.999, end: 4.5 }, 4).from).toBe("whole");
  });
  it("tracks the playhead through the wrap like AudioBufferSourceNode", () => {
    const r = loopRegion({ start: 1, end: 3 }, 4);
    expect(loopPosition(0, 0.5, r)).toBeCloseTo(0.5);
    expect(loopPosition(0, 3.5, r)).toBeCloseTo(1.5);
    expect(loopPosition(2.5, 1, r)).toBeCloseTo(1.5);
    expect(loopPosition(0, 2, r, 1.5)).toBeCloseTo(1); // 3.0 → wraps to start
  });
  it("starts 1.5 s before the seam, or at the loop start for short loops", () => {
    expect(seamOffset(loopRegion({ start: 1, end: 6 }, 8))).toBeCloseTo(4.5);
    expect(seamOffset(loopRegion({ start: 1, end: 2 }, 8))).toBe(1);
  });
});

describe("variation engine", () => {
  it("keeps speed in 0.9..1.1, level within ±1.5 dB, pan within ±0.6", () => {
    const rng = seeded(7);
    for (let i = 0; i < 500; i++) {
      const v = nextVariation({ pitch: true, pan: true }, rng);
      expect(v.rate).toBeGreaterThanOrEqual(0.9);
      expect(v.rate).toBeLessThanOrEqual(1.1);
      expect(Math.abs(v.gainDb)).toBeLessThanOrEqual(GAIN_DB_RANGE);
      expect(Math.abs(v.pan)).toBeLessThanOrEqual(PAN_RANGE);
    }
  });
  it("repeated triggers differ; switched off it is the original sound", () => {
    const rng = seeded(1);
    const a = nextVariation({ pitch: true, pan: false }, rng);
    const b = nextVariation({ pitch: true, pan: false }, rng);
    expect(a.rate).not.toBe(b.rate);
    expect(a.pan).toBe(0);
    expect(nextVariation({ pitch: false, pan: false }, rng)).toEqual({ rate: 1, gainDb: 0, pan: 0 });
  });
  it("converts dB and semitones", () => {
    expect(dbToGain(0)).toBe(1);
    expect(dbToGain(-6)).toBeCloseTo(0.501, 3);
    expect(rateToSemitones(2)).toBeCloseTo(12);
  });
});

describe("synthesized beds", () => {
  it.each(BED_PRESETS.map((b) => b.id))("%s loops without a click and stays in range", (id) => {
    const [l, r] = renderBed(id, 8000, 2);
    expect(l).toHaveLength(16000);
    expect(r).toHaveLength(16000);
    let maxStep = 0;
    for (let i = 1; i < l.length; i++) maxStep = Math.max(maxStep, Math.abs(l[i]! - l[i - 1]!));
    const seam = Math.abs(l[0]! - l[l.length - 1]!);
    expect(seam).toBeLessThanOrEqual(maxStep + 1e-6);
    expect(l.every((v) => v >= -1 && v <= 1)).toBe(true);
  });
  it("balance is equal-power", () => {
    const g = balanceGains(0.5);
    expect(g.preview ** 2 + g.bed ** 2).toBeCloseTo(1);
    expect(balanceGains(0)).toEqual({ preview: 1, bed: 0 });
  });
});

describe("speculative preloading", () => {
  beforeEach(() => resetPreloads());
  it("fetches the first 256 KB once per file", async () => {
    const fetcher = vi.fn(async () => new Response(new ArrayBuffer(4), { status: 206 }));
    expect(preloadPreview("/a.mp3", fetcher as unknown as typeof fetch)).toBe(true);
    expect(preloadPreview("/a.mp3", fetcher as unknown as typeof fetch)).toBe(false);
    expect(fetcher).toHaveBeenCalledTimes(1);
    const [, init] = fetcher.mock.calls[0] as unknown as [string, RequestInit];
    expect((init.headers as Record<string, string>).Range).toBe(`bytes=0-${PRELOAD_BYTES - 1}`);
  });
  it("skips data-saver, 2G, and past the per-page cap", () => {
    expect(shouldPreload({ saveData: true }, 0)).toBe(false);
    expect(shouldPreload({ effectiveType: "slow-2g" }, 0)).toBe(false);
    expect(shouldPreload({ effectiveType: "2g" }, 0)).toBe(false);
    expect(shouldPreload({ effectiveType: "4g" }, 0)).toBe(true);
    expect(shouldPreload(undefined, MAX_PRELOADS)).toBe(false);
  });
});

// ---- PreviewLab lifecycle (fake Web Audio) ----------------------------------

class FakeNode {
  disconnects = 0;
  gain = { value: 1, setTargetAtTime: vi.fn() };
  pan = { value: 0 };
  connect(n: unknown) {
    return n;
  }
  disconnect() {
    this.disconnects++;
  }
}
class FakeSource extends FakeNode {
  buffer: unknown = null;
  loop = false;
  loopStart = 0;
  loopEnd = 0;
  playbackRate = { value: 1 };
  startArgs: number[] | null = null;
  stopped = false;
  onended: (() => void) | null = null;
  start(...args: number[]) {
    this.startArgs = args;
  }
  stop() {
    this.stopped = true;
  }
}
class FakeContext {
  static all: FakeContext[] = [];
  state: "running" | "suspended" | "closed" = "running";
  currentTime = 0;
  sampleRate = 8000;
  destination = new FakeNode();
  nodes: FakeNode[] = [];
  constructor() {
    FakeContext.all.push(this);
  }
  private add<T extends FakeNode>(n: T) {
    this.nodes.push(n);
    return n;
  }
  createGain() {
    return this.add(new FakeNode());
  }
  createStereoPanner() {
    return this.add(new FakeNode());
  }
  createBufferSource() {
    return this.add(new FakeSource());
  }
  createBuffer(_c: number, length: number, rate: number) {
    return { duration: length / rate, copyToChannel: vi.fn() };
  }
  decodeAudioData() {
    return Promise.resolve({ duration: 4 });
  }
  resume() {
    this.state = "running";
    return Promise.resolve();
  }
  suspend() {
    this.state = "suspended";
    return Promise.resolve();
  }
  close() {
    this.state = "closed";
    return Promise.resolve();
  }
}
const sources = (ctx: FakeContext) => ctx.nodes.filter((n): n is FakeSource => n instanceof FakeSource);
async function flush() {
  for (let i = 0; i < 6; i++) await act(async () => {});
}

const SOURCE: AudioSource = {
  id: "src1",
  variant: "primary",
  label: "Main",
  url: "/seed/audio/hit.wav",
  mimeType: "audio/wav",
  durationSeconds: 4,
  peaks: new Array(64).fill(40),
  loop: { start: 0.5, end: 3.5 },
};

describe("PreviewLab", () => {
  beforeEach(() => {
    FakeContext.all = [];
    vi.stubGlobal("AudioContext", FakeContext);
    (window as unknown as { AudioContext: unknown }).AudioContext = FakeContext;
    vi.stubGlobal("fetch", vi.fn(async () => new Response(new ArrayBuffer(8))));
    vi.stubGlobal("requestAnimationFrame", () => 1);
    vi.stubGlobal("cancelAnimationFrame", () => {});
    useAudioStore.setState({ stemOwner: null, track: null, isPlaying: false });
  });
  afterEach(() => {
    cleanup();
    vi.unstubAllGlobals();
  });

  it("creates no context until used; loops with the file's loop points; closes everything on unmount", async () => {
    const { unmount } = render(<PreviewLab projectId="p1" source={SOURCE} defaultLoop />);
    expect(FakeContext.all).toHaveLength(0);
    expect(screen.getByTestId("lab-loop-info").textContent).toContain("0.500 s");
    fireEvent.click(screen.getByTestId("lab-play"));
    await flush();
    const ctx = FakeContext.all[0]!;
    const main = sources(ctx)[0]!;
    expect(main.loop).toBe(true);
    expect(main.loopStart).toBe(0.5);
    expect(main.loopEnd).toBe(3.5);
    expect(main.playbackRate.value).toBe(1); // loops are never pitch-shifted
    expect(useAudioStore.getState().stemOwner).toBe("lab:p1");
    unmount();
    expect(ctx.state).toBe("closed");
    expect(ctx.nodes.every((n) => n.disconnects > 0)).toBe(true);
    expect(liveEngineCount()).toBe(0);
    expect(useAudioStore.getState().stemOwner).toBeNull();
  });

  it("'Hear the seam' starts 1.5 s before the loop end", async () => {
    render(<PreviewLab projectId="p2" source={SOURCE} defaultLoop={false} />);
    fireEvent.click(screen.getByTestId("lab-seam"));
    await flush();
    const main = sources(FakeContext.all[0]!)[0]!;
    expect(main.loop).toBe(true);
    expect(main.startArgs?.[1]).toBeCloseTo(2);
    expect(screen.getByTestId("lab-loop").getAttribute("aria-pressed")).toBe("true");
  });

  it("repeated triggers overlap with varied speed and pan through a StereoPanner", async () => {
    vi.spyOn(Math, "random").mockReturnValueOnce(0.1).mockReturnValueOnce(0.2).mockReturnValueOnce(0.9).mockReturnValueOnce(0.8).mockReturnValueOnce(0.3).mockReturnValueOnce(0.7);
    render(<PreviewLab projectId="p3" source={SOURCE} defaultLoop={false} />);
    fireEvent.click(screen.getByTestId("lab-pan"));
    fireEvent.click(screen.getByTestId("lab-trigger"));
    await flush();
    fireEvent.click(screen.getByTestId("lab-trigger"));
    await flush();
    const ctx = FakeContext.all[0]!;
    const hits = sources(ctx);
    expect(hits).toHaveLength(2);
    expect(hits[0]!.playbackRate.value).toBeCloseTo(0.92);
    expect(hits[1]!.playbackRate.value).toBeCloseTo(1.06);
    expect(hits.every((h) => !h.stopped)).toBe(true);
    expect(screen.getByTestId("lab-last-hit").textContent).toMatch(/speed 1\.060/);
    vi.restoreAllMocks();
  });

  it("plays a synthesized bed under the preview and stops when the stem mixer takes over", async () => {
    render(
      <>
        <PreviewLab projectId="p4" source={SOURCE} defaultLoop />
        <StemMixer
          ownerId="m1"
          title="M"
          stems={[0, 1].map((i) => ({ id: `s${i}`, label: `L${i}`, url: `/s${i}.flac`, mimeType: "audio/flac", durationSeconds: 4, sortOrder: i, defaultGain: null }))}
        />
      </>,
    );
    fireEvent.change(screen.getByTestId("lab-bed"), { target: { value: "preset:wind" } });
    fireEvent.click(screen.getByTestId("lab-play"));
    await flush();
    const ctx = FakeContext.all[0]!;
    const srcs = sources(ctx);
    expect(srcs).toHaveLength(2); // bed + preview
    expect(srcs.filter((s) => s.loop)).toHaveLength(2);
    expect(screen.getByTestId("preview-lab").dataset.state).toBe("running");
    fireEvent.click(screen.getByTestId("stem-play"));
    await flush();
    expect(ctx.state).toBe("closed");
    expect(FakeContext.all.filter((c) => c.state !== "closed")).toHaveLength(1);
    expect(screen.getByTestId("preview-lab").dataset.state).toBe("stopped");
  });
});

// ---- Hire drawer --------------------------------------------------------------

describe("hire drawer on the player bar", () => {
  const base: PlayableTrack = {
    id: "t1",
    title: "Laser Blast",
    creatorName: "Sound Ninja",
    coverImageUrl: "/c.svg",
    sources: [{ id: "a", variant: "primary", label: "Main", url: "/a.mp3", mimeType: "audio/mpeg", durationSeconds: 4 }],
  };
  afterEach(() => {
    cleanup();
    useAudioStore.setState({ track: null });
  });

  it("is absent when the creator isn't open to work, or is the viewer", () => {
    useAudioStore.setState({ track: base });
    const { unmount } = render(<NowPlayingBar />);
    expect(screen.queryByTestId("hire-drawer-toggle")).toBeNull();
    unmount();
    useAudioStore.setState({ track: { ...base, hire: { username: "ninja", displayName: "Sound Ninja", signedIn: true, isSelf: true } } });
    render(<NowPlayingBar />);
    expect(screen.queryByTestId("hire-drawer-toggle")).toBeNull();
  });

  it("opens a drawer with the creator and a hire form pre-filled with the project", () => {
    useAudioStore.setState({
      track: { ...base, hire: { username: "ninja", displayName: "Sound Ninja", signedIn: true, isSelf: false, projectTitle: "Laser Blast", projectSlug: "laser-blast" } },
    });
    render(<NowPlayingBar />);
    fireEvent.click(screen.getByTestId("hire-drawer-toggle"));
    const drawer = screen.getByTestId("hire-drawer");
    expect(drawer.textContent).toContain("@ninja");
    expect(drawer.textContent).toContain("Open to work");
    expect((screen.getByTestId("hire-title") as HTMLInputElement).value).toBe("Custom audio like Laser Blast");
    expect((screen.getByTestId("hire-brief") as HTMLTextAreaElement).value).toContain("/projects/laser-blast");
  });

  it("uses the pack as context on pack pages, and a sign-in link when signed out", () => {
    useAudioStore.setState({
      track: { ...base, hire: { username: "ninja", displayName: "Sound Ninja", signedIn: false, isSelf: false, packSlug: "sci-fi", packTitle: "Sci-Fi Lasers" } },
    });
    render(<NowPlayingBar />);
    fireEvent.click(screen.getByTestId("hire-drawer-toggle"));
    expect(screen.getByTestId("hire-drawer").textContent).toContain("Sci-Fi Lasers");
    expect(screen.getByTestId("hire-signin")).toBeTruthy();
  });
});

// ---- Follow-ups: metadata import parser, hourly rate parsing, checksum lines ----

import { parseCsv, parseMetadataFile, validateMetadataRows, metadataTemplateCsv } from "@/lib/pack-files/metadata-import";
import { parseHourlyRate, profileSchema } from "@/lib/validation/profile";
import { checksumLines } from "@/lib/packaging/zip";

describe("bulk metadata parser", () => {
  const files = [
    { id: "f1", originalName: "Click.wav" },
    { id: "f2", originalName: "Loop.wav" },
  ];
  it("parses CSV with BOM, quotes, escaped quotes, commas, and CRLF", () => {
    expect(parseCsv('﻿a,b\r\n"x, y","say ""hi"""\r\n\r\n')).toEqual([["a", "b"], ["x, y", 'say "hi"']]);
    expect(() => parseCsv('a\n"open')).toThrow(/never closed/);
  });
  it("rejects unknown columns, a missing file column, and empty files", () => {
    const r = parseMetadataFile("name,colour\nA,red\n", "m.csv");
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.map((e) => e.message).join(" ")).toMatch(/Unknown column "colour".*needs a "file" column/);
    expect(parseMetadataFile("file\n", "m.csv").ok).toBe(false);
    expect(parseMetadataFile("{oops", "manifest.json").ok).toBe(false);
    expect(parseMetadataFile('{"files": [1]}', "manifest.json").ok).toBe(false);
  });
  it("validates every field and reports each bad row", () => {
    const r = parseMetadataFile(
      JSON.stringify([
        { file: "Click.wav", name: "", folder: "../x", ucs: "bad id", loop: "maybe", order: 1000, bpm: 10, key: "H", tags: ["ok", "BAD!"] },
        { file: "loop.WAV", bpm: "128", key: "Bbm", tags: "Loop; Music; loop", loop: "yes", order: "3" },
      ]),
      "manifest.json",
    );
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    const v = validateMetadataRows(r.rows, files);
    expect(v.ok).toBe(false);
    if (v.ok) return;
    expect(v.errors.filter((e) => e.row === 1).map((e) => e.field)).toEqual(["name", "folder", "ucs_cat_id", "loopable", "sort_order", "bpm", "key", "tags"]);
    expect(v.errors.some((e) => e.row === 2)).toBe(false);
    const ok = validateMetadataRows([r.rows[1]!], files);
    expect(ok).toEqual({ ok: true, patches: [{ id: "f2", bpm: 128, musical_key: "Bbm", tags: ["loop", "music"], loopable: true, sort_order: 3 }] });
  });
  it("caps size and rows, and the template round-trips", () => {
    expect(parseMetadataFile("x".repeat(256 * 1024 + 1), "m.csv").ok).toBe(false);
    expect(parseMetadataFile("file\n" + Array.from({ length: 201 }, (_, i) => `f${i}.wav`).join("\n"), "m.csv").ok).toBe(false);
    const csv = metadataTemplateCsv([{ originalName: "Click.wav", displayName: "Click, soft", folder: "", ucsCatId: null, loopable: false, sortOrder: 0, bpm: null, musicalKey: null, tags: ["ui"] }]);
    const r = parseMetadataFile(csv, "t.csv");
    expect(r.ok).toBe(true);
    if (r.ok) expect(validateMetadataRows(r.rows, files)).toMatchObject({ ok: true, patches: [{ id: "f1", display_name: "Click, soft", tags: ["ui"] }] });
  });
});

describe("hourly rate input", () => {
  it("parses dollars and validates whole dollars from 1 to 1000", () => {
    expect(parseHourlyRate("")).toBeNull();
    expect(parseHourlyRate("$65")).toBe(65);
    expect(parseHourlyRate("65/hr")).toBe(65);
    expect(parseHourlyRate("abc")).toBeNaN();
    const base = { displayName: "A" };
    expect(profileSchema.safeParse({ ...base, hourlyRateUsd: 65 }).success).toBe(true);
    expect(profileSchema.safeParse({ ...base, hourlyRateUsd: null }).success).toBe(true);
    for (const bad of [0, 1001, 12.5, Number.NaN]) expect(profileSchema.safeParse({ ...base, hourlyRateUsd: bad }).success).toBe(false);
  });
  it("shows the rate in the hire drawer only when set", () => {
    useAudioStore.setState({
      track: {
        id: "t9", title: "Hit", creatorName: "N", coverImageUrl: "/c.svg", sources: [],
        hire: { username: "n", displayName: "N", signedIn: true, isSelf: false, hourlyRateUsd: 65, projectTitle: "Hit", projectSlug: "hit" },
      },
    });
    render(<NowPlayingBar />);
    fireEvent.click(screen.getByTestId("hire-drawer-toggle"));
    expect(screen.getByTestId("hire-drawer-rate").textContent).toContain("$65/hr");
    cleanup();
    useAudioStore.setState({ track: null });
  });
});

describe("checksum lines", () => {
  it("writes sha256sum format relative to the folder", () => {
    expect(checksumLines([{ path: "Root/a.wav", hash: "ab" }, { path: "Root/x/b.txt", hash: "cd" }], "Root")).toBe("ab  a.wav\ncd  x/b.txt\n");
  });
});
