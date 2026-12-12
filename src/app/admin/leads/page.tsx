import { notFound } from "next/navigation";
import Link from "next/link";
import clsx from "clsx";
import { adminMarketingBackend } from "@/lib/marketing/backend";
import { cronSecret } from "@/lib/marketing/cron/config";
import { recentRunsForAdmin } from "@/lib/marketing/cron/server";
import { LeadJobs } from "@/components/marketing/LeadJobs";
import { LEAD_STATUS_LABELS, type LeadStatus } from "@/lib/marketing/types";
import { CONTACTS_PER_DAY, CONTACT_COOLDOWN_DAYS } from "@/lib/marketing/service";
import { LeadCard } from "@/components/marketing/LeadCard";

// "Run now" (drafts with Claude) can take up to the job budget.
export const maxDuration = 60;

type SearchParams = Promise<Record<string, string | string[] | undefined>>;
const FILTERS = ["drafted", "new", "contacted", "replied", "dismissed", "opted_out", "all"] as const;
type Filter = (typeof FILTERS)[number];

/** Leads found by the scheduled lead jobs (Vercel Cron). Nothing is sent from here: copy a draft, send it yourself, then mark it contacted. */
export default async function AdminLeadsPage({ searchParams }: { searchParams: SearchParams }) {
  const ctx = await adminMarketingBackend();
  if (!ctx) notFound();
  const sp = await searchParams;
  const filter: Filter = (FILTERS as readonly string[]).includes(String(sp.status)) ? (sp.status as Filter) : "drafted";
  const [leads, counts, runs] = await Promise.all([
    ctx.backend.listLeads({ status: filter, limit: 100 }),
    ctx.backend.counts(),
    recentRunsForAdmin(40),
  ]);

  return (
    <section aria-labelledby="leads-h" className="flex flex-col gap-4">
      <div className="flex flex-wrap items-center gap-2">
        <h2 id="leads-h" className="font-display mr-2 text-lg font-semibold">
          Leads <span className="tabular text-ax-muted" data-testid="lead-count">{leads.length}</span>
        </h2>
        <nav aria-label="Filter leads" className="flex flex-wrap gap-1.5">
          {FILTERS.map((f) => (
            <Link
              key={f}
              href={f === "drafted" ? "/admin/leads" : `/admin/leads?status=${f}`}
              aria-current={filter === f ? "page" : undefined}
              className={clsx(
                "rounded-full border px-3 py-1 text-xs font-semibold",
                filter === f ? "border-ax-white bg-ax-white text-ax-black" : "border-ax-border text-ax-silver hover:text-ax-white",
              )}
            >
              {f === "all" ? "All" : LEAD_STATUS_LABELS[f as LeadStatus]}
              {f !== "all" && <span className="tabular ml-1 opacity-70">{counts[f as LeadStatus]}</span>}
            </Link>
          ))}
        </nav>
      </div>

      <p className="text-xs text-ax-muted">
        Found by the daily Reddit and itch.io jobs from public posts. Nothing is posted or sent automatically: open the post, send the
        message yourself, then mark it contacted. Same person at most once per {CONTACT_COOLDOWN_DAYS} days, {CONTACTS_PER_DAY} contacts
        per 24 hours, and opt-outs are permanent.
      </p>

      <LeadJobs runs={runs} cronConfigured={!!cronSecret()} />

      {leads.length === 0 ? (
        <p className="rounded-lg border border-dashed border-ax-border px-6 py-12 text-center text-sm text-ax-silver" data-testid="leads-empty">
          {filter === "drafted" ? "No drafts waiting for review." : "Nothing here."}
        </p>
      ) : (
        <ul className="flex flex-col gap-3" data-testid="leads-list">
          {leads.map((l) => (
            <li key={l.id}>
              <LeadCard lead={l} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
