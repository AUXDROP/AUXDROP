/**
 * Variation engine: what a game engine does to repeated one-shots so they
 * don't sound machine-gunned. Each trigger gets a random playback rate
 * (0.9 to 1.1, which shifts pitch about ±1.7 semitones), a small level change
 * (±1.5 dB), and optionally a stereo position.
 */
export const RATE_RANGE = [0.9, 1.1] as const;
export const GAIN_DB_RANGE = 1.5;
export const PAN_RANGE = 0.6;

export interface Variation {
  rate: number;
  gainDb: number;
  pan: number;
}

export const NO_VARIATION: Variation = { rate: 1, gainDb: 0, pan: 0 };

/** `rng` returns [0, 1) (Math.random by default; tests pass a seeded one). */
export function nextVariation(opts: { pitch: boolean; pan: boolean }, rng: () => number = Math.random): Variation {
  const between = (lo: number, hi: number) => lo + (hi - lo) * rng();
  return {
    rate: opts.pitch ? between(RATE_RANGE[0], RATE_RANGE[1]) : 1,
    gainDb: opts.pitch ? between(-GAIN_DB_RANGE, GAIN_DB_RANGE) : 0,
    pan: opts.pan ? between(-PAN_RANGE, PAN_RANGE) : 0,
  };
}

export const dbToGain = (db: number) => 10 ** (db / 20);

/** Semitones for a playback rate (for the on-screen readout). */
export const rateToSemitones = (rate: number) => 12 * Math.log2(rate);
