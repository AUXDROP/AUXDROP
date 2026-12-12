import Link from "next/link";
import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { getCurrentUser } from "@/lib/auth/session";
import { authUrl } from "@/lib/auth/redirect";
import { commerceStore } from "@/lib/commerce/context";
import { getPaymentGateway } from "@/lib/commerce/gateway";
import { refreshPayout } from "@/lib/commerce/service";
import { getCreatorPlan, getPayoutStatus, listOrders } from "@/lib/commerce/queries";
import { feeBpsFor, feePercent, formatUsd } from "@/lib/commerce/fees";
import { connectPayoutsAction, payoutDashboardAction } from "@/app/commerce-actions";
import { ActionButton } from "@/components/commerce/ActionButton";

export const metadata: Metadata = { title: "Selling", robots: { index: false } };

export default async function SellingPage({ searchParams }: { searchParams: Promise<{ connected?: string; refresh?: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect(authUrl("/account/selling"));
  const sp = await searchParams;
  const gateway = getPaymentGateway();
  // Coming back from Stripe onboarding: re-read the account so the status is current.
  const store = commerceStore();
  if ((sp.connected || sp.refresh) && store && gateway.mode !== "off") {
    await refreshPayout(store, gateway, user.id).catch((e) => console.error("[commerce] refresh failed:", (e as Error).message));
  }
  const [payout, plan, sales] = await Promise.all([getPayoutStatus(user.id), getCreatorPlan(user.id), listOrders(user.id, "creator")]);
  const paid = sales.filter((o) => o.status === "paid");
  const earned = paid.reduce((n, o) => n + o.creatorPayoutCents, 0);
  const card = "flex flex-col gap-3 rounded-xl border border-ax-border bg-ax-dark p-5";
  const fee = feeBpsFor(plan.isPro);

  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 pb-32 pt-8 sm:px-6">
      <header>
        <h1 className="font-display text-3xl font-bold tracking-tight">Selling</h1>
        <p className="mt-1 text-sm text-ax-silver">
          Payouts, sales, and fees. AUXDROP&apos;s fee is <span className="tabular text-ax-white">{feePercent(fee)}</span>
          {plan.isPro ? " (Creator Pro)." : <> (<Link href="/account/plan" className="underline">5% on Creator Pro</Link>).</>}
        </p>
      </header>

      <section className={card} aria-labelledby="payouts-h" data-testid="payout-card">
        <h2 id="payouts-h" className="font-display text-lg font-semibold">Payouts</h2>
        {gateway.mode === "off" ? (
          <p className="text-sm text-ax-silver" data-testid="payments-off">
            Payments aren&apos;t switched on for AUXDROP yet. You can still give packs away free, link your own store, and take commissions paid directly.
          </p>
        ) : payout.chargesEnabled ? (
          <>
            <p className="text-sm text-status-success" data-testid="payout-ready">
              Connected. Buyers can check out{payout.payoutsEnabled ? " and Stripe pays out to your bank." : "; finish your bank details in Stripe to receive payouts."}
            </p>
            <div className="flex flex-wrap gap-2">
              <ActionButton action={payoutDashboardAction} variant="secondary" testId="payout-dashboard">Open Stripe dashboard</ActionButton>
            </div>
          </>
        ) : (
          <>
            <p className="text-sm text-ax-silver">
              {payout.connected
                ? "Stripe still needs a few details before buyers can pay you."
                : "Connect a Stripe account to sell packs and take paid commissions. Stripe handles identity checks and bank payouts."}
            </p>
            <ActionButton action={connectPayoutsAction} testId="connect-payouts">{payout.connected ? "Finish Stripe setup" : "Connect payouts with Stripe"}</ActionButton>
            {gateway.mode === "demo" && <p className="text-xs text-ax-muted">Local demo: no real Stripe account is created.</p>}
          </>
        )}
      </section>

      <section className={card} aria-labelledby="sales-h">
        <div className="flex flex-wrap items-baseline justify-between gap-2">
          <h2 id="sales-h" className="font-display text-lg font-semibold">Sales</h2>
          <p className="tabular text-sm text-ax-silver" data-testid="earned">
            {paid.length} paid · {formatUsd(earned) === "Free" ? "$0.00" : formatUsd(earned)} to you
          </p>
        </div>
        {sales.length === 0 ? (
          <p className="text-sm text-ax-muted">No sales yet. Set a price under a pack&apos;s Files &amp; pricing.</p>
        ) : (
          <ul className="flex flex-col divide-y divide-ax-border" data-testid="sales-list">
            {sales.map((o) => (
              <li key={o.id} className="flex flex-wrap items-center justify-between gap-2 py-2.5 text-sm">
                <span className="min-w-0">
                  <span className="font-semibold">{o.title}</span>{" "}
                  <span className="text-ax-muted">
                    {o.kind === "commission" ? "commission" : "pack"} · {o.buyer ? `@${o.buyer.username}` : "deleted account"} · {(o.paidAt ?? o.createdAt).slice(0, 10)}
                  </span>
                </span>
                <span className="tabular text-ax-silver">
                  {o.status !== "paid" ? <span className="text-status-warning">{o.status} · </span> : null}
                  {formatUsd(o.amountCents)}
                  {o.amountCents > 0 ? <> → you {formatUsd(o.creatorPayoutCents)} (fee {formatUsd(o.platformFeeCents)})</> : null}
                </span>
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
