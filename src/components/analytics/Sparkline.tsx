import { sparklinePoints } from "@/lib/analytics/metrics";

/**
 * Tiny one-series trend line (inline SVG, no client JS). Each day has a hit
 * area with a native tooltip ("Dec 3: 4"); the total is in the accessible name.
 */
export function Sparkline({
  values,
  days,
  label,
  width = 120,
  height = 28,
  className = "text-ax-signal",
}: {
  values: number[];
  days: string[];
  label: string;
  width?: number;
  height?: number;
  className?: string;
}) {
  const total = values.reduce((a, b) => a + b, 0);
  const points = sparklinePoints(values, width, height);
  const step = values.length > 0 ? width / values.length : width;
  const fmt = (d: string) => new Date(`${d}T00:00:00Z`).toLocaleDateString("en-US", { month: "short", day: "numeric", timeZone: "UTC" });
  return (
    <svg
      viewBox={`0 0 ${width} ${height}`}
      width={width}
      height={height}
      role="img"
      aria-label={`${label}: ${total.toLocaleString("en-US")} over ${values.length} days`}
      className={className}
      data-testid="sparkline"
    >
      <line x1="0" x2={width} y1={height - 1} y2={height - 1} stroke="#27272A" strokeWidth="1" />
      {total > 0 && <polyline points={points} fill="none" stroke="currentColor" strokeWidth="2" strokeLinejoin="round" strokeLinecap="round" />}
      {values.map((v, i) => (
        <rect key={days[i] ?? i} x={i * step} y="0" width={step} height={height} fill="transparent">
          <title>{`${days[i] ? fmt(days[i]!) : ""}: ${v.toLocaleString("en-US")}`}</title>
        </rect>
      ))}
    </svg>
  );
}
