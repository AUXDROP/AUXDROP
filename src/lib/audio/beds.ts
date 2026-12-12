/**
 * Synthesized background beds for the gameplay context simulator. They are
 * generated in the browser (no files to host), clearly labelled as test beds,
 * and loop without a click: the last half-second is crossfaded into the start.
 */
export const BED_PRESETS = [
  { id: "wind", label: "Outdoor wind" },
  { id: "rain", label: "Rain" },
  { id: "cave", label: "Cave drone" },
  { id: "combat", label: "Distant combat" },
] as const;
export type BedPreset = (typeof BED_PRESETS)[number]["id"];

export const BED_SECONDS = 8;
const XFADE_SECONDS = 0.5;

function seeded(seed: number) {
  let s = seed >>> 0;
  return () => ((s = (Math.imul(s, 1664525) + 1013904223) >>> 0) / 2 ** 32);
}

/** Renders one stereo bed. Pure (deterministic per preset), so tests can check the seam. */
export function renderBed(preset: BedPreset, sampleRate: number, seconds = BED_SECONDS): [Float32Array<ArrayBuffer>, Float32Array<ArrayBuffer>] {
  const xf = Math.floor(sampleRate * XFADE_SECONDS);
  const n = Math.floor(sampleRate * seconds);
  const total = n + xf;
  const rnd = seeded(preset.split("").reduce((h, c) => Math.imul(h ^ c.charCodeAt(0), 16777619), 2166136261));
  const out: [Float32Array, Float32Array] = [new Float32Array(total), new Float32Array(total)];
  for (let ch = 0; ch < 2; ch++) {
    const buf = out[ch]!;
    let brown = 0;
    let lp = 0;
    let hp = 0;
    let prev = 0;
    let boomT = -1;
    for (let i = 0; i < total; i++) {
      const t = i / sampleRate;
      const white = rnd() * 2 - 1;
      // LFO with a whole number of cycles over the loop, so the level matches at the seam.
      const cyc = (k: number) => Math.sin((2 * Math.PI * k * (i % n)) / n);
      let s = 0;
      if (preset === "wind") {
        brown = (brown + white * 0.02) * 0.998;
        lp += (white - lp) * (0.02 + 0.015 * (1 + cyc(2)));
        s = (brown * 2.2 + lp * 0.5) * (0.55 + 0.35 * cyc(1) + 0.1 * cyc(3));
      } else if (preset === "rain") {
        hp = 0.97 * (hp + white - prev);
        prev = white;
        s = hp * 0.18;
        if (rnd() < 0.0009) boomT = 0; // droplet
        if (boomT >= 0) {
          s += Math.sin(2 * Math.PI * 2400 * boomT) * Math.exp(-boomT * 220) * 0.35;
          boomT += 1 / sampleRate;
          if (boomT > 0.05) boomT = -1;
        }
      } else if (preset === "cave") {
        brown = (brown + white * 0.01) * 0.999;
        const drone = Math.sin(2 * Math.PI * 55 * t) * 0.18 + Math.sin(2 * Math.PI * 82.5 * t + ch) * 0.08;
        s = drone * (0.7 + 0.3 * cyc(1)) + brown * 0.8;
      } else {
        brown = (brown + white * 0.015) * 0.998;
        s = brown * 1.2 * (0.6 + 0.4 * cyc(2));
        if (rnd() < 0.00012) boomT = 0; // distant explosion
        if (boomT >= 0) {
          s += Math.sin(2 * Math.PI * (38 + 30 * Math.exp(-boomT * 6)) * boomT) * Math.exp(-boomT * 3.5) * 0.5;
          boomT += 1 / sampleRate;
          if (boomT > 1.5) boomT = -1;
        }
      }
      buf[i] = Math.max(-1, Math.min(1, s));
    }
  }
  // Crossfade the extra tail into the head, then drop the tail: buffer[n-1] flows into buffer[0].
  const res: [Float32Array<ArrayBuffer>, Float32Array<ArrayBuffer>] = [new Float32Array(n), new Float32Array(n)];
  for (let ch = 0; ch < 2; ch++) {
    const src = out[ch]!;
    const dst = res[ch]!;
    dst.set(src.subarray(0, n));
    for (let i = 0; i < xf; i++) {
      const a = i / xf;
      dst[i] = src[i]! * Math.sqrt(a) + src[n + i]! * Math.sqrt(1 - a);
    }
  }
  return res;
}
