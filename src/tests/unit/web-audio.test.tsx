/**
 * Mobile Web Audio cleanup: at most one live AudioContext app-wide, and the
 * stem mixer / scene preview stop sources, disconnect every node, and close
 * their context on unmount (route change), even mid-load.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { act, cleanup, fireEvent, render, screen } from "@testing-library/react";
import { acquireAudioContext, disposeEngine, liveEngineCount, releaseAudioContext, suspendIdle } from "@/lib/audio/web-audio";
import { StemMixer } from "@/components/projects/StemMixer";
import { ScenePreview } from "@/components/packs/ScenePreview";
import { useAudioStore } from "@/components/audio/audio-store";
import type { StemSource } from "@/lib/types";

class FakeNode {
  connected = new Set<unknown>();
  disconnects = 0;
  gain = { value: 1, setTargetAtTime: vi.fn() };
  connect(n: unknown) {
    this.connected.add(n);
    return n;
  }
  disconnect() {
    this.disconnects++;
    this.connected.clear();
  }
}
class FakeSource extends FakeNode {
  buffer: unknown = null;
  loop = false;
  loopStart = 0;
  loopEnd = 0;
  playbackRate = { value: 1 };
  started = false;
  stopped = false;
  onended: (() => void) | null = null;
  start() {
    this.started = true;
  }
  stop() {
    this.stopped = true;
  }
}
class FakeContext {
  static all: FakeContext[] = [];
  state: "running" | "suspended" | "closed" = "running";
  currentTime = 0;
  destination = new FakeNode();
  nodes: FakeNode[] = [];
  closeCalls = 0;
  constructor() {
    FakeContext.all.push(this);
  }
  createGain() {
    const n = new FakeNode();
    this.nodes.push(n);
    return n;
  }
  createBufferSource() {
    const n = new FakeSource();
    this.nodes.push(n);
    return n;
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
    this.closeCalls++;
    this.state = "closed";
    return Promise.resolve();
  }
}
const liveContexts = () => FakeContext.all.filter((c) => c.state !== "closed");
const fake = () => new FakeContext() as unknown as AudioContext;

const STEMS: StemSource[] = ["Pad", "Bass", "Drums", "Lead", "Fx", "Perc"].map((label, i) => ({
  id: `s${i}`,
  label,
  url: `/seed/audio/stem-${i}.flac`,
  mimeType: "audio/flac",
  durationSeconds: 4,
  sortOrder: i,
  defaultGain: null,
}));

beforeEach(() => {
  FakeContext.all = [];
  vi.stubGlobal("AudioContext", FakeContext);
  (window as unknown as { AudioContext: unknown }).AudioContext = FakeContext;
  vi.stubGlobal("fetch", vi.fn(async () => new Response(new ArrayBuffer(8))));
  useAudioStore.setState({ stemOwner: null });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

describe("web-audio registry", () => {
  it("keeps one live context: a new owner disposes the previous one", () => {
    const disposedA = vi.fn();
    const a = acquireAudioContext("a", disposedA, fake) as unknown as FakeContext;
    expect(liveEngineCount()).toBe(1);
    acquireAudioContext("b", () => {}, fake);
    expect(disposedA).toHaveBeenCalledTimes(1);
    expect(liveEngineCount()).toBe(1);
    releaseAudioContext("b");
    expect(liveEngineCount()).toBe(0);
    expect(a).toBeTruthy();
  });

  it("disposeEngine stops sources, disconnects every node, closes once", () => {
    const ctx = new FakeContext();
    const src = ctx.createBufferSource();
    src.start();
    const gain = ctx.createGain();
    const engine = { ctx: ctx as unknown as AudioContext, nodes: [src, gain] as unknown as AudioNode[] };
    disposeEngine(engine);
    disposeEngine(engine);
    expect(src.stopped).toBe(true);
    expect(src.disconnects).toBe(1);
    expect(gain.disconnects).toBe(1);
    expect(ctx.state).toBe("closed");
    expect(ctx.closeCalls).toBe(1);
  });

  it("suspends a running context when idle", () => {
    const ctx = new FakeContext();
    suspendIdle(ctx as unknown as AudioContext);
    expect(ctx.state).toBe("suspended");
  });
});

async function flush() {
  for (let i = 0; i < 5; i++) await act(async () => {});
}

describe("stem mixer cleanup (6 layers)", () => {
  it("creates no context until play, then closes it and disconnects all nodes on unmount", async () => {
    const { unmount } = render(<StemMixer ownerId="p1" title="Chase" stems={STEMS} />);
    expect(FakeContext.all).toHaveLength(0);
    fireEvent.click(screen.getByTestId("stem-play"));
    await flush();
    expect(FakeContext.all).toHaveLength(1);
    const ctx = FakeContext.all[0]!;
    expect(ctx.nodes.filter((n) => n instanceof FakeSource)).toHaveLength(6);
    expect(useAudioStore.getState().stemOwner).toBe("p1");

    unmount();
    expect(ctx.state).toBe("closed");
    expect(ctx.nodes.every((n) => n.disconnects > 0)).toBe(true);
    expect(ctx.nodes.filter((n): n is FakeSource => n instanceof FakeSource).every((s) => s.stopped)).toBe(true);
    expect(liveEngineCount()).toBe(0);
    expect(useAudioStore.getState().stemOwner).toBeNull();
  });

  it("closes the context when unmounted while stems are still decoding", async () => {
    let release!: () => void;
    const gate = new Promise<void>((r) => (release = r));
    vi.stubGlobal(
      "fetch",
      vi.fn(async () => {
        await gate;
        return new Response(new ArrayBuffer(8));
      }),
    );
    const { unmount } = render(<StemMixer ownerId="p2" title="Chase" stems={STEMS} />);
    fireEvent.click(screen.getByTestId("stem-play"));
    await flush();
    unmount();
    release();
    await flush();
    expect(liveContexts()).toHaveLength(0);
    expect(FakeContext.all[0]!.nodes.every((n) => n.disconnects > 0)).toBe(true);
    expect(liveEngineCount()).toBe(0);
  });

  it("browsing between two mixers never leaves two live contexts", async () => {
    render(
      <>
        <StemMixer ownerId="a" title="A" stems={STEMS} />
        <StemMixer ownerId="b" title="B" stems={STEMS.slice(0, 2)} />
      </>,
    );
    const [playA, playB] = screen.getAllByTestId("stem-play");
    fireEvent.click(playA!);
    await flush();
    fireEvent.click(playB!);
    await flush();
    expect(FakeContext.all).toHaveLength(2);
    expect(liveContexts()).toHaveLength(1);
    expect(FakeContext.all[0]!.state).toBe("closed");
    expect(useAudioStore.getState().stemOwner).toBe("b");
  });

  it("suspends the context when paused", async () => {
    render(<StemMixer ownerId="p3" title="Chase" stems={STEMS} />);
    fireEvent.click(screen.getByTestId("stem-play"));
    await flush();
    fireEvent.click(screen.getByTestId("stem-play"));
    await flush();
    expect(FakeContext.all[0]!.state).toBe("suspended");
  });
});

describe("scene preview cleanup", () => {
  const items = [
    { id: "bed", title: "Station hum", url: "/a.flac", category: "ambience" as const, loopable: true },
    { id: "hit", title: "Confirm", url: "/b.flac", category: "ui_audio" as const, loopable: false },
  ];
  it("closes its context and disconnects nodes on unmount", async () => {
    const { unmount } = render(<ScenePreview packId="k1" items={items} coverUrl="/c.jpg" />);
    fireEvent.click(screen.getByTestId("scene-toggle"));
    await flush();
    expect(FakeContext.all).toHaveLength(1);
    const ctx = FakeContext.all[0]!;
    unmount();
    expect(ctx.state).toBe("closed");
    expect(ctx.nodes.every((n) => n.disconnects > 0)).toBe(true);
    expect(liveEngineCount()).toBe(0);
  });

  it("starting the stem mixer disposes the scene's context", async () => {
    render(
      <>
        <ScenePreview packId="k2" items={items} coverUrl="/c.jpg" />
        <StemMixer ownerId="m" title="M" stems={STEMS.slice(0, 3)} />
      </>,
    );
    fireEvent.click(screen.getByTestId("scene-toggle"));
    await flush();
    fireEvent.click(screen.getByTestId("stem-play"));
    await flush();
    expect(liveContexts()).toHaveLength(1);
    expect(FakeContext.all[0]!.state).toBe("closed");
  });
});
