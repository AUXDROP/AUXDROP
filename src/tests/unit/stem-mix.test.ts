import { describe, expect, it } from "vitest";
import { effectiveGains, intensityFactor, playheadPosition } from "@/lib/audio/stem-mix";
import { stemSetError, STEM_CLIENT_TOLERANCE_SECONDS } from "@/lib/validation/publish";
import { useAudioStore } from "@/components/audio/audio-store";

const ch = (level = 1, muted = false, soloed = false) => ({ level, muted, soloed });

describe("intensity", () => {
  it("keeps the base layer on and brings the others in one after another", () => {
    // 4 layers: base always 1; layer 1 fades in over 0..1/3, layer 2 over 1/3..2/3, layer 3 over 2/3..1.
    expect([0, 1, 2, 3].map((i) => intensityFactor(i, 4, 0))).toEqual([1, 0, 0, 0]);
    expect([0, 1, 2, 3].map((i) => intensityFactor(i, 4, 0.5))).toEqual([1, 1, 0.5, 0]);
    expect([0, 1, 2, 3].map((i) => intensityFactor(i, 4, 1))).toEqual([1, 1, 1, 1]);
    expect(intensityFactor(1, 4, 2)).toBe(1); // clamped
  });
});

describe("effectiveGains", () => {
  it("applies level, mute, and intensity", () => {
    expect(effectiveGains([ch(0.5), ch(1, true), ch(0.8)], 1)).toEqual([0.5, 0, 0.8]);
    expect(effectiveGains([ch(), ch(), ch()], 0)).toEqual([1, 0, 0]);
  });
  it("solo silences every non-soloed stem, even unmuted ones, and wins over mute", () => {
    expect(effectiveGains([ch(), ch(1, false, true), ch()], 1)).toEqual([0, 1, 0]);
    expect(effectiveGains([ch(1, true, true), ch(), ch(0.4, false, true)], 1)).toEqual([1, 0, 0.4]);
  });
});

describe("playheadPosition", () => {
  it("wraps when looping and stops at the end otherwise", () => {
    expect(playheadPosition(9, 8, true)).toBe(1);
    expect(playheadPosition(9, 8, false)).toBe(8);
    expect(playheadPosition(-1, 8, true)).toBe(0);
  });
});

describe("stemSetError", () => {
  it("accepts none, or 2-6 stems of the same length", () => {
    expect(stemSetError([])).toBeNull();
    expect(stemSetError([8, 8.03, 8.01])).toBeNull();
  });
  it("rejects one stem, more than six, over 2 minutes, or lengths that drift", () => {
    expect(stemSetError([8])).toMatch(/at least two/);
    expect(stemSetError(Array(7).fill(8))).toMatch(/Up to 6/);
    expect(stemSetError([121, 121])).toMatch(/2 minutes/);
    expect(stemSetError([8, 8.06])).toMatch(/same length/);
    // Client-measured durations get the looser tolerance.
    expect(stemSetError([8, 8.2], STEM_CLIENT_TOLERANCE_SECONDS)).toBeNull();
  });
});

describe("one active playback engine", () => {
  const track = { id: "t1", title: "T", creatorName: "C", coverImageUrl: "/x.png", sources: [{ id: "s1", variant: "primary" as const, label: "Main", url: "/a.mp3", mimeType: "audio/mpeg", durationSeconds: 5 }] };

  it("a mixer claiming playback pauses the single track; starting a track hands playback back", () => {
    const s = useAudioStore.getState();
    s.play(track);
    expect(useAudioStore.getState()).toMatchObject({ isPlaying: true, stemOwner: null });
    s.claimStems("project-1");
    expect(useAudioStore.getState()).toMatchObject({ isPlaying: false, stemOwner: "project-1" });
    s.toggle(track); // resume the single track
    expect(useAudioStore.getState()).toMatchObject({ isPlaying: true, stemOwner: null });
    s.claimStems("project-2");
    s.releaseStems("project-1"); // a stale release doesn't clear another mixer's claim
    expect(useAudioStore.getState().stemOwner).toBe("project-2");
    s.releaseStems("project-2");
    expect(useAudioStore.getState().stemOwner).toBeNull();
  });
});
