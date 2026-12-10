import { create } from "zustand";
import type { PlayableTrack } from "@/lib/types";
import { orderedSources } from "@/lib/projects/explore";

/**
 * Playback state with one active engine at a time. Single tracks play through
 * the app's only <audio> element (rendered by AudioPlayerProvider); a project's
 * stem mixer plays through Web Audio. `stemOwner` says which mixer holds
 * playback: claiming it pauses the single track, and starting a single track
 * clears it (the mixer then stops itself), so the two never play together.
 */
export interface AudioState {
  track: PlayableTrack | null;
  sourceId: string | null;
  isPlaying: boolean;
  currentTime: number;
  duration: number;
  /** Set when switching A/B so the new source resumes at the same position. */
  resumeAt: number | null;
  error: string | null;
  /** Id of the stem mixer that currently owns playback (null = single-track engine). */
  stemOwner: string | null;

  toggle: (track: PlayableTrack) => void;
  play: (track: PlayableTrack, sourceId?: string) => void;
  pause: () => void;
  selectSource: (sourceId: string) => void;
  seek: (seconds: number) => void;
  /** A stem mixer starts: pause the single track and take over playback. */
  claimStems: (owner: string) => void;
  /** A stem mixer stopped on its own (pause, end, unmount). */
  releaseStems: (owner: string) => void;
  /** Engine callbacks (called by the provider in response to <audio> events). */
  _sync: (patch: Partial<Pick<AudioState, "currentTime" | "duration" | "isPlaying" | "error" | "resumeAt">>) => void;
}

export const useAudioStore = create<AudioState>()((set, get) => ({
  track: null,
  sourceId: null,
  isPlaying: false,
  currentTime: 0,
  duration: 0,
  resumeAt: null,
  error: null,
  stemOwner: null,

  toggle: (track) => {
    const s = get();
    if (s.track?.id === track.id) {
      set({ isPlaying: !s.isPlaying, ...(s.isPlaying ? {} : { stemOwner: null }) });
    } else {
      s.play(track);
    }
  },

  play: (track, sourceId) => {
    const first = orderedSources(track.sources)[0];
    const chosen = sourceId ?? first?.id ?? null;
    const same = get().track?.id === track.id && get().sourceId === chosen;
    set({
      track,
      sourceId: chosen,
      isPlaying: chosen !== null,
      stemOwner: null,
      error: chosen ? null : "This project has no playable audio.",
      ...(same ? {} : { currentTime: 0, duration: 0, resumeAt: null }),
    });
  },

  pause: () => set({ isPlaying: false }),

  selectSource: (sourceId) => {
    const s = get();
    if (!s.track || s.sourceId === sourceId) return;
    if (!s.track.sources.some((src) => src.id === sourceId)) return;
    set({ sourceId, resumeAt: s.currentTime });
  },

  seek: (seconds) => set({ resumeAt: Math.max(0, seconds), currentTime: Math.max(0, seconds) }),

  claimStems: (owner) => set({ stemOwner: owner, isPlaying: false }),

  releaseStems: (owner) => {
    if (get().stemOwner === owner) set({ stemOwner: null });
  },

  _sync: (patch) => set(patch),
}));

export function currentSource(state: Pick<AudioState, "track" | "sourceId">) {
  return state.track?.sources.find((s) => s.id === state.sourceId) ?? null;
}
