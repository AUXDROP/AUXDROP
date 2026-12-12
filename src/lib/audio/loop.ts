/**
 * Seamless loop maths for the preview player. Loop points come from the WAV
 * `smpl` chunk (read by the server at publish time); without them the whole
 * file loops.
 */
export interface LoopRegion {
  start: number;
  end: number;
  /** "file" = loop points stored in the WAV; "whole" = whole file. */
  from: "file" | "whole";
}

/** Clamps stored loop points to the decoded buffer; falls back to the whole file. */
export function loopRegion(stored: { start: number; end: number } | null | undefined, bufferSeconds: number): LoopRegion {
  if (stored && Number.isFinite(stored.start) && Number.isFinite(stored.end)) {
    const start = Math.max(0, Math.min(stored.start, bufferSeconds));
    const end = Math.min(stored.end, bufferSeconds);
    if (end - start >= 0.01) return { start, end, from: "file" };
  }
  return { start: 0, end: bufferSeconds, from: "whole" };
}

/**
 * Where a looping source is after `elapsed` seconds of context time, having
 * started at `offset` with playbackRate `rate`. Mirrors AudioBufferSourceNode:
 * plays from offset to loop.end, then wraps to loop.start.
 */
export function loopPosition(offset: number, elapsed: number, region: LoopRegion, rate = 1): number {
  const pos = offset + Math.max(0, elapsed) * rate;
  if (pos < region.end) return pos;
  const len = region.end - region.start;
  if (len <= 0) return region.start;
  return region.start + ((pos - region.start) % len);
}

/** Start offset that reaches the loop seam after `lead` seconds (or the loop start for short loops). */
export function seamOffset(region: LoopRegion, lead = 1.5): number {
  return Math.max(region.start, region.end - lead);
}
