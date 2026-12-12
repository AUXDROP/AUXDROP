/**
 * Creator analytics (Creator Pro): metric names, ranges, and the pure
 * aggregation the analytics page uses. Counters are stored per subject per
 * UTC day with no viewer identity (creator_stats_daily, migration
 * 20261216000000_creator_pro_perks.sql); inquiries come from the inbox.
 */
import { z } from "zod";

export const STAT_METRICS = ["play", "audition", "pack_view", "store_click"] as const;
export type StatMetric = (typeof STAT_METRICS)[number];
export type AnalyticsMetric = StatMetric | "inquiry";

export const METRIC_LABELS: Record<AnalyticsMetric, string> = {
  play: "Plays",
  audition: "Stem auditions",
  pack_view: "Pack views",
  store_click: "“Get this pack” clicks",
  inquiry: "Inquiries",
};

/** Which subject a counter belongs to (mirrors the creator_stats_subject CHECK). */
export const METRIC_SUBJECT: Record<StatMetric, "project" | "pack"> = {
  play: "project",
  audition: "project",
  pack_view: "pack",
  store_click: "pack",
};

/** Body of POST /api/stats. */
export const statEventSchema = z.object({
  metric: z.enum(STAT_METRICS),
  id: z.string().uuid(),
});
export type StatEvent = z.infer<typeof statEventSchema>;

export const ANALYTICS_RANGES = [7, 30, 90] as const;
export type AnalyticsRange = (typeof ANALYTICS_RANGES)[number];

export function parseRange(raw: string | string[] | undefined): AnalyticsRange {
  const n = Number(Array.isArray(raw) ? raw[0] : raw);
  return (ANALYTICS_RANGES as readonly number[]).includes(n) ? (n as AnalyticsRange) : 30;
}

/** One stored counter row. `day` is a UTC date (YYYY-MM-DD). */
export interface StatRow {
  day: string;
  metric: StatMetric;
  subjectId: string;
  count: number;
}

/** One inquiry received (only its UTC day and optional pack). */
export interface InquiryPoint {
  day: string;
  packId: string | null;
}

export interface SubjectStats {
  id: string;
  title: string;
  slug: string;
  totals: Partial<Record<AnalyticsMetric, number>>;
  /** Daily values, oldest first, one per day of the range. */
  series: number[];
}

export interface CreatorAnalytics {
  range: AnalyticsRange;
  days: string[];
  totals: Record<AnalyticsMetric, number>;
  daily: Record<AnalyticsMetric, number[]>;
  projects: SubjectStats[];
  packs: SubjectStats[];
}

const utcDay = (d: Date) => d.toISOString().slice(0, 10);

/** The UTC days of a range ending today, oldest first. */
export function rangeDays(range: number, now: Date = new Date()): string[] {
  const end = Date.UTC(now.getUTCFullYear(), now.getUTCMonth(), now.getUTCDate());
  return Array.from({ length: range }, (_, i) => utcDay(new Date(end - (range - 1 - i) * 86_400_000)));
}

/** Zero-filled daily totals and per-subject sparklines for one creator. */
export function buildAnalytics(
  input: {
    rows: StatRow[];
    inquiries: InquiryPoint[];
    projects: { id: string; title: string; slug: string }[];
    packs: { id: string; title: string; slug: string }[];
  },
  range: AnalyticsRange,
  now: Date = new Date(),
): CreatorAnalytics {
  const days = rangeDays(range, now);
  const index = new Map(days.map((d, i) => [d, i]));
  const zero = () => days.map(() => 0);
  const metrics: AnalyticsMetric[] = [...STAT_METRICS, "inquiry"];
  const daily = Object.fromEntries(metrics.map((m) => [m, zero()])) as Record<AnalyticsMetric, number[]>;

  const subjects = new Map<string, SubjectStats>();
  for (const p of [...input.projects, ...input.packs]) {
    subjects.set(p.id, { id: p.id, title: p.title, slug: p.slug, totals: {}, series: zero() });
  }
  const add = (subjectId: string | null, metric: AnalyticsMetric, day: string, n: number) => {
    const i = index.get(day);
    if (i === undefined || !Number.isFinite(n) || n <= 0) return;
    daily[metric][i]! += n;
    const s = subjectId ? subjects.get(subjectId) : undefined;
    if (!s) return;
    s.totals[metric] = (s.totals[metric] ?? 0) + n;
    // Sparkline: plays + auditions for projects, views for packs.
    if (metric === "play" || metric === "audition" || metric === "pack_view") s.series[i]! += n;
  };
  for (const r of input.rows) add(r.subjectId, r.metric, r.day, r.count);
  for (const q of input.inquiries) add(q.packId, "inquiry", q.day, 1);

  const totals = Object.fromEntries(metrics.map((m) => [m, daily[m].reduce((a, b) => a + b, 0)])) as Record<AnalyticsMetric, number>;
  const activity = (s: SubjectStats) => Object.values(s.totals).reduce((a, b) => a + (b ?? 0), 0);
  const sorted = (ids: { id: string }[]) =>
    ids.map((x) => subjects.get(x.id)!).sort((a, b) => activity(b) - activity(a) || a.title.localeCompare(b.title));
  return { range, days, totals, daily, projects: sorted(input.projects), packs: sorted(input.packs) };
}

/** SVG polyline points for a sparkline (0,0 top-left), flat at the baseline when empty. */
export function sparklinePoints(values: number[], width: number, height: number, pad = 2): string {
  if (values.length === 0) return "";
  const max = Math.max(...values, 0);
  const step = values.length > 1 ? (width - pad * 2) / (values.length - 1) : 0;
  return values
    .map((v, i) => {
      const x = pad + i * step;
      const y = max > 0 ? pad + (1 - v / max) * (height - pad * 2) : height - pad;
      return `${Math.round(x * 10) / 10},${Math.round(y * 10) / 10}`;
    })
    .join(" ");
}

