import type { AudioSource } from "../types";

let opusSupport: boolean | null = null;

/** True when this browser is confident it can play Ogg Opus (cached). */
export function canPlayOpus(): boolean {
  if (opusSupport !== null) return opusSupport;
  if (typeof document === "undefined") return false;
  try {
    opusSupport = document.createElement("audio").canPlayType('audio/ogg; codecs="opus"') === "probably";
  } catch {
    opusSupport = false;
  }
  return opusSupport;
}

/**
 * What the single-track player streams: the worker's loudness-normalized
 * preview when there is one (Opus where supported, else MP3), else the
 * original file.
 */
export function streamUrl(source: Pick<AudioSource, "url" | "stream"> | null | undefined, opus: boolean = canPlayOpus()): string | null {
  if (!source) return null;
  if (source.stream) return opus && source.stream.opus ? source.stream.opus : source.stream.mp3;
  return source.url;
}
