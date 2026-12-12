import Link from "next/link";
import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { getCurrentUser } from "@/lib/auth/session";
import { authUrl } from "@/lib/auth/redirect";
import { getCreatorPlan } from "@/lib/commerce/queries";
import { getPaymentGateway } from "@/lib/commerce/gateway";
import { PRO_PRICE_LABELS, PRO_FEE_BPS, STANDARD_FEE_BPS, PACK_FILE_LIMITS, feePercent } from "@/lib/commerce/fees";
import { formatBytes } from "@/lib/packaging/format";
import { billingPortalAction, upgradeProAction } from "@/app/commerce-actions";
import { ActionButton } from "@/components/commerce/ActionButton";

export const metadata: Metadata = { title: "Creator Pro", robots: { index: false } };

export default async function PlanPage({ searchParams }: { searchParams: Promise<{ upgraded?: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect(authUrl("/account/plan"));
  const { upgraded } = await searchParams;
  const plan = await getCreatorPlan(user.id);
  const gateway = getPaymentGateway();
  const card = "flex flex-col gap-3 rounded-xl border border-ax-border bg-ax-dark p-5";
  const perks = [
    `${feePercent(PRO_FEE_BPS)} fee on pack sales and paid commissions (instead of ${feePercent(STANDARD_FEE_BPS)})`,
    `${formatBytes(PACK_FILE_LIMITS.proPackBytes)} of hosted files per pack (instead of ${formatBytes(PACK_FILE_LIMITS.freePackBytes)})`,
    "Priority placement in search, the creator directory, and the studio page",
    "Analytics: plays, stem auditions, pack views, store clicks, and inquiries over time",
    "Pro badge on your profile and a Pro marker in search and discovery",
  ];

  return (
    <main className="mx-auto flex w-full max-w-2xl flex-col gap-6 px-4 pb-32 pt-8 sm:px-6">
      <header>
        <h1 className="font-display text-3xl font-bold tracking-tight">Creator Pro</h1>
        <p className="mt-1 text-sm text-ax-silver">Portfolios, packs, briefs, and Scout Desk stay free. Pro is for creators who sell.</p>
      </header>
      {upgraded && !plan.isPro && (
        <p role="status" className="rounded-md border border-ax-border bg-ax-dark px-3 py-2 text-sm text-ax-silver">
          Thanks! Stripe is confirming your subscription; this page updates within a minute.
        </p>
      )}
      <section className={`${card} ${plan.isPro ? "border-ax-electric/60" : ""}`} data-testid="plan-card">
        <h2 className="font-display text-lg font-semibold">
          {plan.isPro ? "You're on Creator Pro" : "Free plan"}
          {plan.status === "past_due" && <span className="ml-2 text-sm text-status-warning">payment past due</span>}
        </h2>
        <ul className="flex list-disc flex-col gap-1 pl-5 text-sm text-ax-silver">
          {perks.map((p) => <li key={p}>{p}</li>)}
        </ul>
        {plan.isPro && plan.currentPeriodEnd && <p className="tabular text-xs text-ax-muted">Renews {plan.currentPeriodEnd.slice(0, 10)}</p>}
        {plan.isPro && (
          <Link href="/account/analytics" data-testid="plan-analytics-link" className="self-start text-sm font-semibold text-ax-white underline">
            Open your analytics
          </Link>
        )}
        {plan.isPro || plan.hasBillingAccount ? (
          <ActionButton action={billingPortalAction} variant="secondary" testId="manage-billing">
            {gateway.mode === "demo" ? "Cancel (demo)" : "Manage billing"}
          </ActionButton>
        ) : null}
        {!plan.isPro &&
          (gateway.proIntervals.length ? (
            <div className="grid gap-2 sm:grid-cols-2">
              {gateway.proIntervals.includes("month") && (
                <ActionButton action={upgradeProAction.bind(null, "month")} testId="upgrade-month">{PRO_PRICE_LABELS.month}</ActionButton>
              )}
              {gateway.proIntervals.includes("year") && (
                <ActionButton action={upgradeProAction.bind(null, "year")} testId="upgrade-year">{PRO_PRICE_LABELS.year}</ActionButton>
              )}
            </div>
          ) : (
            <p className="text-sm text-ax-muted" data-testid="pro-unavailable">Creator Pro opens soon.</p>
          ))}
      </section>
    </main>
  );
}
