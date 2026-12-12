import Link from "next/link";
import { StudioMarker } from "@/components/studio/StudioMarker";
import { getStudioMemberIds } from "@/lib/studio/context";
import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { getCurrentUser } from "@/lib/auth/session";
import { authUrl } from "@/lib/auth/redirect";
import { commissionBackendForCurrentUser } from "@/lib/commerce/context";
import { formatUsd } from "@/lib/commerce/fees";
import { COMMISSION_STATUS_LABELS, type Commission } from "@/lib/types";

export const metadata: Metadata = { title: "Scout Desk", robots: { index: false } };

export default async function CommissionsPage({ searchParams }: { searchParams: Promise<{ tab?: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect(authUrl("/account/commissions"));
  const { tab } = await searchParams;
  const ctx = await commissionBackendForCurrentUser();
  const all = ctx.ok ? await ctx.backend.list() : [];
  const hiring = tab === "hiring";
  const shown = all.filter((c) => (hiring ? c.studio.id === user.id : c.creator.id === user.id));
  const studioIds = hiring ? new Set<string>() : await getStudioMemberIds(shown.map((c) => c.studio.id));
  const tabClass = (on: boolean) => `rounded-full px-3 py-1.5 text-sm font-semibold ${on ? "bg-ax-white text-ax-black" : "border border-ax-border text-ax-silver hover:border-ax-silver"}`;

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 pb-32 pt-8 sm:px-6">
      <header>
        <h1 className="font-display text-3xl font-bold tracking-tight">Scout Desk</h1>
        <p className="mt-1 text-sm text-ax-silver">
          Custom audio commissions: request, quote, pay, deliver. Start one from any open-to-work creator&apos;s profile with{" "}
          <span className="text-ax-white">Hire for custom audio</span>.
        </p>
      </header>
      <nav className="flex gap-2" aria-label="Commission lists">
        <Link href="/account/commissions" className={tabClass(!hiring)} data-testid="tab-work">Work for you</Link>
        <Link href="/account/commissions?tab=hiring" className={tabClass(hiring)} data-testid="tab-hiring">You&apos;re hiring</Link>
      </nav>
      {!ctx.ok && <p className="text-sm text-status-warning">{ctx.error}</p>}
      {shown.length === 0 ? (
        <p className="text-sm text-ax-muted" data-testid="no-commissions">
          {hiring ? <>No requests sent. Find someone on <Link href="/creators?open=1" className="underline">Creators</Link>.</> : "No commission requests yet. Turn on Open to work in your profile to get them."}
        </p>
      ) : (
        <ul className="flex flex-col gap-3" data-testid="commission-list">
          {shown.map((c) => <Row key={c.id} c={c} hiring={hiring} fromStudio={studioIds.has(c.studio.id)} />)}
        </ul>
      )}
    </main>
  );
}

function Row({ c, hiring, fromStudio = false }: { c: Commission; hiring: boolean; fromStudio?: boolean }) {
  const other = hiring ? c.creator : c.studio;
  return (
    <li>
      <Link href={`/account/commissions/${c.id}`} className="flex flex-col gap-1 rounded-xl border border-ax-border bg-ax-dark p-4 hover:border-ax-silver" data-testid="commission-row">
        <span className="flex flex-wrap items-baseline justify-between gap-2">
          <span className="font-semibold">{c.title}</span>
          <span className="rounded-full border border-ax-border px-2 py-0.5 text-xs" data-testid="commission-status">{COMMISSION_STATUS_LABELS[c.status]}</span>
        </span>
        <span className="tabular text-xs text-ax-muted">
          {hiring ? "with" : "from"} {other.displayName}
          {fromStudio && <StudioMarker className="mx-1 !px-1.5 !py-0 align-middle" />} · updated {c.updatedAt.slice(0, 10)}
          {c.quoteCents !== null ? ` · quote ${formatUsd(c.quoteCents)}` : ""}
        </span>
      </Link>
    </li>
  );
}
