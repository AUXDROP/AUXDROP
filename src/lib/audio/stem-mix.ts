/**
 * Pure mixing rules for the stem mixer (no Web Audio here, so they are unit
 * tested). The component applies the result to one GainNode per stem.
 */

export interface StemChannel {
  /** Fader level 0..1. */
  level: number;
  muted: boolean;
  soloed: boolean;
}

/**
 * How much of layer `index` (0-based, in sort order) the intensity slider lets
 * through, for a set of `count` layers at intensity `t` (0..1). The first layer
 * is the always-on base; the others fade in one after another as `t` rises,
 * the way a game drives an adaptive-music parameter. At t = 1 every layer is in.
 */
export function intensityFactor(index: number, count: number, t: number): number {
  if (count <= 1 || index <= 0) return 1;
  const clamped = Math.min(1, Math.max(0, t));
  const pos = clamped * (count - 1); // 0 .. count-1
  return Math.min(1, Math.max(0, pos - (index - 1)));
}

/**
 * Final gain per stem: solo wins over everything (any soloed stem silences the
 * rest), then mute, then fader level times the intensity factor.
 */
export function effectiveGains(channels: StemChannel[], intensity: number): number[] {
  const anySolo = channels.some((c) => c.soloed);
  return channels.map((c, i) => {
    if (anySolo ? !c.soloed : c.muted) return 0;
    return round3(Math.min(1, Math.max(0, c.level)) * intensityFactor(i, channels.length, intensity));
  });
}

/** Playhead position inside a set of `duration` seconds, `elapsed` seconds after start. */
export function playheadPosition(elapsed: number, duration: number, loop: boolean): number {
  if (!(duration > 0) || elapsed <= 0) return 0;
  return loop ? elapsed % duration : Math.min(elapsed, duration);
}

const round3 = (n: number) => Math.round(n * 1000) / 1000;
