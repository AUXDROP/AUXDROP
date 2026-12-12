import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import type { Metadata } from "next";
import { getCurrentUser } from "@/lib/auth/session";
import { authUrl } from "@/lib/auth/redirect";
import { commissionBackendForCurrentUser } from "@/lib/commerce/context";
import { getPaymentGateway } from "@/lib/commerce/gateway";
import { getPayoutStatus } from "@/lib/commerce/queries";
import { formatUsd } from "@/lib/commerce/fees";
import { allowedActions } from "@/lib/commissions/service";
import { safeStoreUrl } from "@/lib/validation/pack";
import { COMMISSION_STATUS_LABELS } from "@/lib/types";
import { CommissionActions } from "@/components/commissions/CommissionActions";
import { StudioMarker } from "@/components/studio/StudioMarker";
import { isStudioMember } from "@/lib/studio/context";

export const metadata: Metadata = { title: "Commission", robots: { index: false } };

type Params = Promise<{ id: string }>;

export default async function CommissionPage({ params, searchParams }: { params: Params; searchParams: Promise<{ paid?: string }> }) {
  const { id } = await params;
  const { paid } = await searchParams;
  const user = await getCurrentUser();
  if (!user) redirect(authUrl(`/account/commissions/${id}`));
  if (!/^[0-9a-f-]{36}$/i.test(id)) notFound();
  const ctx = await commissionBackendForCurrentUser();
  const c = ctx.ok ? await ctx.backend.get(id) : null;
  if (!c) notFound();
  const isStudio = c.studio.id === user.id;
  const studioMember = await isStudioMember(c.studio.id);
  const actions = allowedActions(c, user.id);
  const payout = isStudio ? null : await getPayoutStatus(user.id);
  const payOnAuxdrop = isStudio && c.status === "quoted" && c.paymentMode === "auxdrop" && (c.quoteCents ?? 0) > 0;
  const payments = getPaymentGateway().mode;
  const projectUrl = safeStoreUrl(c.projectUrl);
  const deliveryUrl = safeStoreUrl(c.deliveryUrl);
  const budget =
    c.budgetMinCents !== null || c.budgetMaxCents !== null
      ? [c.budgetMinCents, c.budgetMaxCents].map((x) => (x === null ? "…" : formatUsd(x))).join(" to ")
      : null;
  const card = "flex flex-col gap-2 rounded-xl border border-ax-border bg-ax-dark p-5";

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-5 px-4 pb-32 pt-8 sm:px-6" data-testid="commission-detail">
      <nav className="text-sm text-ax-muted">
        <Link href={isStudio ? "/account/commissions?tab=hiring" : "/account/commissions"} className="hover:text-ax-white">Scout Desk</Link> <span aria-hidden>/</span> {c.title}
      </nav>
      <header className="flex flex-col gap-1">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="font-display text-2xl font-bold tracking-tight">{c.title}</h1>
          <span className="rounded-full border border-ax-border px-2.5 py-0.5 text-xs font-semibold" data-testid="status">{COMMISSION_STATUS_LABELS[c.status]}</span>
        </div>
        <p className="text-sm text-ax-silver">
          <Link href={`/u/${c.studio.username}`} className="hover:underline">{c.studio.displayName}</Link>
          {studioMember && <StudioMarker className="mx-1 !px-1.5 !py-0 align-middle" />} hiring{" "}
          <Link href={`/u/${c.creator.username}`} className="hover:underline">{c.creator.displayName}</Link>
          {c.sourcePack && <> · about <Link href={`/packs/${c.sourcePack.slug}`} className="hover:underline">{c.sourcePack.title}</Link></>}
        </p>
      </header>
      {paid && c.status === "quoted" && (
        <p role="status" className="rounded-md border border-ax-border bg-ax-dark px-3 py-2 text-sm text-ax-silver">Payment received by Stripe. This updates within a minute.</p>
      )}

      <section className={card} aria-label="Brief">
        <h2 className="font-display text-base font-semibold">Brief</h2>
        <p className="whitespace-pre-line text-sm text-ax-silver">{c.brief}</p>
        <dl className="tabular mt-1 grid gap-x-4 gap-y-1 text-xs text-ax-muted sm:grid-cols-2">
          {c.studioName && <div><dt className="inline">Studio: </dt><dd className="inline text-ax-silver">{c.studioName}</dd></div>}
          {projectUrl && <div><dt className="inline">Project: </dt><dd className="inline"><a href={projectUrl} target="_blank" rel="noopener noreferrer nofollow ugc" className="text-ax-silver underline">{projectUrl}</a></dd></div>}
          {budget && <div><dt className="inline">Budget: </dt><dd className="inline text-ax-silver">{budget}</dd></div>}
          {c.deadline && <div><dt className="inline">Needed by: </dt><dd className="inline text-ax-silver">{c.deadline}</dd></div>}
        </dl>
      </section>

      {c.quoteCents !== null && (
        <section className={card} aria-label="Quote" data-testid="quote">
          <h2 className="font-display text-base font-semibold">Quote</h2>
          <p className="font-display tabular text-2xl font-bold">{formatUsd(c.quoteCents)}</p>
          <p className="text-xs text-ax-muted">
            {c.paymentMode === "auxdrop"
              ? c.paidAt
                ? `Paid on AUXDROP ${c.paidAt.slice(0, 10)}.`
                : "Paid on AUXDROP by card before work starts."
              : "Paid directly to the creator (invoice or your own arrangement). AUXDROP doesn't handle this payment."}
            {c.quoteDue ? ` Delivery by ${c.quoteDue}.` : ""}
          </p>
          {c.quoteNote && <p className="whitespace-pre-line text-sm text-ax-silver">{c.quoteNote}</p>}
        </section>
      )}

      {(c.deliveryNote || deliveryUrl) && (
        <section className={card} aria-label="Delivery" data-testid="delivery">
          <h2 className="font-display text-base font-semibold">Delivery</h2>
          {deliveryUrl && <a href={deliveryUrl} target="_blank" rel="noopener noreferrer nofollow ugc" className="text-sm text-ax-white underline">{deliveryUrl} ↗</a>}
          {c.deliveryNote && <p className="whitespace-pre-line text-sm text-ax-silver">{c.deliveryNote}</p>}
        </section>
      )}

      <CommissionActions
        id={c.id}
        actions={actions}
        payOnAuxdrop={payOnAuxdrop}
        paymentsOn={payments !== "off"}
        canTakeCardPayments={!!payout?.chargesEnabled && payments !== "off"}
        messages={c.messages}
        userId={user.id}
        canMessage={c.status !== "declined" && c.status !== "cancelled"}
      />
    </main>
  );
}
