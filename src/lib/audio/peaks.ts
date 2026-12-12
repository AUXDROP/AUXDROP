/**
 * Waveform peaks: computed once when a project is published (from the file
 * the creator already has in the browser), stored on audio_media, and drawn
 * by the player without downloading or decoding the audio.
 *
 * Format: up to 800 integers 0..100 (DB CHECK valid_waveform_peaks), each the
 * loudest sample in its slice of the file, scaled so the file's loudest
 * sample is 100.
 */
export const PEAK_POINTS = 800;
export const MIN_PEAK_POINTS = 16;

/** Peak per slice across every channel, normalized to 0..100. Pure; works on any sample rate. */
export function computePeaks(channels: Float32Array[], points = PEAK_POINTS): number[] {
  const length = Math.min(...channels.map((c) => c.length));
  if (!channels.length || !Number.isFinite(length) || length === 0) return [];
  const n = Math.max(1, Math.min(points, length));
  const raw = new Float64Array(n);
  for (let i = 0; i < n; i++) {
    const from = Math.floor((i * length) / n);
    const to = Math.max(from + 1, Math.floor(((i + 1) * length) / n));
    let max = 0;
    for (const ch of channels) {
      for (let j = from; j < to; j++) {
        const v = Math.abs(ch[j]!);
        if (v > max) max = v;
      }
    }
    raw[i] = max;
  }
  let top = 0;
  for (const v of raw) if (v > top) top = v;
  if (top === 0) return Array.from(raw, () => 0);
  return Array.from(raw, (v) => Math.min(100, Math.round((v / top) * 100)));
}

/** Resamples stored peaks to `n` bars for drawing (max of each group). */
export function resamplePeaks(peaks: readonly number[], n: number): number[] {
  if (!peaks.length || n <= 0) return [];
  const out: number[] = [];
  for (let i = 0; i < n; i++) {
    const from = Math.floor((i * peaks.length) / n);
    const to = Math.max(from + 1, Math.floor(((i + 1) * peaks.length) / n));
    let max = 0;
    for (let j = from; j < to && j < peaks.length; j++) max = Math.max(max, peaks[j]!);
    out.push(max);
  }
  return out;
}

/** True when `v` is a peaks array the database accepts. */
export function isValidPeaks(v: unknown): v is number[] {
  return (
    Array.isArray(v) &&
    v.length >= MIN_PEAK_POINTS &&
    v.length <= PEAK_POINTS &&
    v.every((x) => Number.isInteger(x) && x >= 0 && x <= 100)
  );
}
