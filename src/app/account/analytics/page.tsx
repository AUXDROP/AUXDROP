import Link from "next/link";
import { redirect } from "next/navigation";
import type { Metadata } from "next";
import clsx from "clsx";
import { getCurrentUser } from "@/lib/auth/session";
import { authUrl } from "@/lib/auth/redirect";
import { getCreatorAnalytics } from "@/lib/analytics/service";
import { ANALYTICS_RANGES, METRIC_LABELS, parseRange, type AnalyticsMetric, type SubjectStats } from "@/lib/analytics/metrics";
import { Sparkline } from "@/components/analytics/Sparkline";

export const metadata: Metadata = { title: "Analytics", robots: { index: false } };
export const dynamic = "force-dynamic";

const TILES: AnalyticsMetric[] = ["play", "audition", "pack_view", "store_click", "inquiry"];
const card = "flex flex-col gap-3 rounded-xl border border-ax-border bg-ax-dark p-5";
const n = (v: number | undefined) => (v ?? 0).toLocaleString("en-US");

/** /account/analytics: Creator Pro stats (free creators see what Pro includes). */
export default async function AnalyticsPage({ searchParams }: { searchParams: Promise<{ days?: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect(authUrl("/account/analytics"));
  const range = parseRange((await searchParams).days);
  const stats = await getCreatorAnalytics(user.id, range);

  if (!stats) {
    return (
      <main className="mx-auto flex w-full max-w-2xl flex-col gap-6 px-4 pb-32 pt-8 sm:px-6">
        <h1 className="font-display text-3xl font-bold tracking-tight">Analytics</h1>
        <section className={`${card} border-ax-electric/60`} data-testid="analytics-upsell">
          <h2 className="font-display text-lg font-semibold">Analytics come with Creator Pro</h2>
          <p className="text-sm text-ax-silver">
            See plays, stem-mixer auditions, pack views, &ldquo;Get this pack&rdquo; clicks, and inquiries over time, with a trend line for
            every project and pack. Pro creators also get priority placement in search, the creator directory, and the studio page.
          </p>
          <Link href="/account/plan" data-testid="analytics-upgrade" className="self-start rounded-full bg-ax-signal px-4 py-2 text-sm font-semibold hover:bg-ax-signal/90">
            See Creator Pro
          </Link>
        </section>
      </main>
    );
  }

  const empty = Object.values(stats.totals).every((v) => v === 0);
  return (
    <main className="mx-auto flex w-full max-w-5xl flex-col gap-6 px-4 pb-32 pt-8 sm:px-6" data-testid="analytics-page">
      <header className="flex flex-wrap items-end justify-between gap-3">
        <div>
          <h1 className="font-display text-3xl font-bold tracking-tight">Analytics</h1>
          <p className="mt-1 text-sm text-ax-silver">Anonymous daily totals (UTC). Your own plays and views aren&apos;t counted, and we never record who listened.</p>
        </div>
        <nav aria-label="Date range" className="flex gap-0.5 rounded-full border border-ax-border bg-ax-dark p-0.5">
          {ANALYTICS_RANGES.map((r) => (
            <Link
              key={r}
              href={`/account/analytics?days=${r}`}
              aria-current={r === range ? "page" : undefined}
              className={clsx("tabular rounded-full px-3 py-1 text-sm font-semibold", r === range ? "bg-ax-white text-ax-black" : "text-ax-silver hover:text-ax-white")}
            >
              {r} days
            </Link>
          ))}
        </nav>
      </header>

      <section aria-label="Totals" className="grid grid-cols-2 gap-3 md:grid-cols-5">
        {TILES.map((m) => (
          <div key={m} className="flex flex-col gap-1 rounded-xl border border-ax-border bg-ax-dark p-4" data-testid={`analytics-total-${m}`}>
            <p className="text-xs text-ax-silver">{METRIC_LABELS[m]}</p>
            <p className="tabular font-display text-2xl font-bold" data-testid="analytics-total-value">{n(stats.totals[m])}</p>
            <Sparkline values={stats.daily[m]} days={stats.days} label={METRIC_LABELS[m]} width={140} />
          </div>
        ))}
      </section>

      {empty && (
        <p className="rounded-xl border border-dashed border-ax-border p-6 text-center text-sm text-ax-silver" data-testid="analytics-empty">
          Nothing in the last {range} days yet. Counts start when someone plays a project, auditions stems, or opens a pack.
        </p>
      )}

      <SubjectTable
        title="Projects"
        hrefBase="/projects"
        rows={stats.projects}
        days={stats.days}
        columns={["play", "audition"]}
        trendLabel="Plays + auditions"
        emptyText="You haven't published a project yet."
      />
      <SubjectTable
        title="Packs"
        hrefBase="/packs"
        rows={stats.packs}
        days={stats.days}
        columns={["pack_view", "store_click", "inquiry"]}
        trendLabel="Views"
        emptyText="You haven't listed a pack yet."
      />
      <p className="text-xs text-ax-muted">Inquiries in the pack table are the ones sent from that pack; the Inquiries total also counts messages from your profile.</p>
    </main>
  );
}

function SubjectTable({
  title,
  hrefBase,
  rows,
  days,
  columns,
  trendLabel,
  emptyText,
}: {
  title: string;
  hrefBase: string;
  rows: SubjectStats[];
  days: string[];
  columns: AnalyticsMetric[];
  trendLabel: string;
  emptyText: string;
}) {
  return (
    <section className={card} aria-labelledby={`t-${title}`}>
      <h2 id={`t-${title}`} className="font-display text-lg font-semibold">{title}</h2>
      {rows.length === 0 ? (
        <p className="text-sm text-ax-silver">{emptyText}</p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-left text-sm" data-testid={`analytics-${title.toLowerCase()}`}>
            <thead className="text-xs text-ax-muted">
              <tr>
                <th scope="col" className="py-2 pr-3 font-medium">{title.slice(0, -1)}</th>
                {columns.map((c) => (
                  <th key={c} scope="col" className="px-3 py-2 text-right font-medium">{METRIC_LABELS[c]}</th>
                ))}
                <th scope="col" className="py-2 pl-3 font-medium">{trendLabel}</th>
              </tr>
            </thead>
            <tbody>
              {rows.map((r) => (
                <tr key={r.id} className="border-t border-ax-border" data-testid="analytics-row">
                  <th scope="row" className="max-w-[16rem] truncate py-2 pr-3 font-medium">
                    <Link href={`${hrefBase}/${r.slug}`} className="hover:underline">{r.title}</Link>
                  </th>
                  {columns.map((c) => (
                    <td key={c} className="tabular px-3 py-2 text-right" data-metric={c}>{n(r.totals[c])}</td>
                  ))}
                  <td className="py-2 pl-3">
                    <Sparkline values={r.series} days={days} label={`${r.title} ${trendLabel.toLowerCase()}`} />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </section>
  );
}
