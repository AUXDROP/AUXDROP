import { CHANNEL_LABELS, type GameAudioDetails } from "../types";

/** 48000 -> "48 kHz", 44100 -> "44.1 kHz". */
export function formatSampleRate(hz: number): string {
  return `${Math.round(hz / 100) / 10} kHz`;
}

/**
 * The technical facts a creator declared, as label/value rows for a spec sheet.
 * Empty fields are left out; nothing here claims engine compatibility.
 */
export function specRows(g: GameAudioDetails): { label: string; value: string }[] {
  const rows: { label: string; value: string }[] = [];
  if (g.loopable !== null) rows.push({ label: "Loops seamlessly", value: g.loopable ? "Yes" : "No" });
  if (g.sampleRateHz) rows.push({ label: "Sample rate", value: formatSampleRate(g.sampleRateHz) });
  if (g.bitDepth) rows.push({ label: "Bit depth", value: `${g.bitDepth}-bit` });
  if (g.channelLayout) rows.push({ label: "Channels", value: CHANNEL_LABELS[g.channelLayout] });
  return rows;
}

export function hasGameCredit(g: GameAudioDetails): boolean {
  return !!(g.gameTitle || g.studioName || g.gameUrl);
}
