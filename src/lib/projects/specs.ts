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

/**
 * Short spec chips for a project card ("Loops", "48 kHz · 24-bit", "Mono", tools),
 * so a studio sees implementation fit at a glance. Creator-declared facts only.
 */
export function cardSpecChips(g: GameAudioDetails, maxTools = 2): string[] {
  const chips: string[] = [];
  if (g.loopable) chips.push("Loops");
  const format = [g.sampleRateHz ? formatSampleRate(g.sampleRateHz) : null, g.bitDepth ? `${g.bitDepth}-bit` : null].filter(Boolean);
  if (format.length) chips.push(format.join(" · "));
  if (g.channelLayout) chips.push(CHANNEL_LABELS[g.channelLayout]);
  chips.push(...g.toolsUsed.slice(0, maxTools));
  return chips;
}

/** "Glass District · Northwall Interactive", or whichever half is present. */
export function gameCreditLine(g: GameAudioDetails): string | null {
  const parts = [g.gameTitle, g.studioName].filter((x): x is string => !!x);
  return parts.length ? parts.join(" · ") : null;
}
