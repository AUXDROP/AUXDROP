/** "12.4 MB", "830 KB" */
export function formatBytes(n: number): string {
  if (n >= 1024 * 1024 * 1024) return `${(n / 1024 ** 3).toFixed(2)} GB`;
  if (n >= 1024 * 1024) return `${(n / 1024 ** 2).toFixed(1)} MB`;
  return `${Math.max(1, Math.round(n / 1024))} KB`;
}

/** Loop length in seconds from sample points. */
export function loopSeconds(start: number | null, end: number | null, sampleRateHz: number): string | null {
  if (start === null || end === null || !sampleRateHz) return null;
  return `${((end - start) / sampleRateHz).toFixed(3)} s`;
}
