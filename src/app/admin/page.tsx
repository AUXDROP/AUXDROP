import { notFound } from "next/navigation";
import Link from "next/link";
import clsx from "clsx";
import { getAdminContext } from "@/lib/moderation/backend-for-user";
import { REPORT_STATUSES, REPORT_STATUS_LABELS, type ReportStatus } from "@/lib/validation/moderation";
import { ReportCard } from "@/components/admin/ReportCard";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;
const FILTERS = [...REPORT_STATUSES, "all"] as const;
type Filter = (typeof FILTERS)[number];

export default async function AdminReportsPage({ searchParams }: { searchParams: SearchParams }) {
  const ctx = await getAdminContext();
  // Layout and page render in parallel, so check here too.
  if (!ctx) notFound();
  const sp = await searchParams;
  const filter: Filter = (FILTERS as readonly string[]).includes(String(sp.status)) ? (sp.status as Filter) : "open";
  const reports = await ctx.backend.listReports(filter);

  return (
    <section aria-labelledby="reports-h" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <h2 id="reports-h" className="font-display mr-2 text-lg font-semibold">
          Reports <span className="tabular text-ax-muted" data-testid="report-count">{reports.length}</span>
        </h2>
        <nav aria-label="Filter reports" className="flex flex-wrap gap-1.5">
          {FILTERS.map((f) => (
            <Link
              key={f}
              href={f === "open" ? "/admin" : `/admin?status=${f}`}
              aria-current={filter === f ? "page" : undefined}
              className={clsx(
                "rounded-full border px-3 py-1 text-xs font-semibold",
                filter === f ? "border-ax-white bg-ax-white text-ax-black" : "border-ax-border text-ax-silver hover:text-ax-white",
              )}
            >
              {f === "all" ? "All" : REPORT_STATUS_LABELS[f as ReportStatus]}
            </Link>
          ))}
        </nav>
      </div>

      {reports.length === 0 ? (
        <p className="rounded-lg border border-dashed border-ax-border px-6 py-12 text-center text-sm text-ax-silver" data-testid="reports-empty">
          {filter === "open" ? "No open reports. Nice." : "Nothing here."}
        </p>
      ) : (
        <ul className="flex flex-col gap-3" data-testid="reports-list">
          {reports.map((r) => (
            <li key={r.id}>
              <ReportCard report={r} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
