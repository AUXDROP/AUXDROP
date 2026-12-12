import Link from "next/link";
import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { getCurrentUser } from "@/lib/auth/session";
import { authUrl } from "@/lib/auth/redirect";
import { getStudioGateway, getStudioPlan, studioBackendForCurrentUser } from "@/lib/studio/context";
import { STUDIO_LIMITS, STUDIO_PERKS, STUDIO_PRICE_LABEL } from "@/lib/studio/plan";
import { savedSearchHref } from "@/lib/studio/saved-search";
import type { SavedSearch, ShortlistEntry } from "@/lib/studio/service";
import { ROLE_LABELS, type CreatorRole } from "@/lib/types";
import { studioBillingAction, upgradeStudioAction } from "@/app/studio-actions";
import { ActionButton } from "@/components/commerce/ActionButton";
import { Avatar } from "@/components/profile/Avatar";
import { StudioMarker } from "@/components/studio/StudioMarker";
import { DeleteSavedSearch, RemoveFromShortlist, ShortlistNote } from "@/components/studio/StudioListActions";

export const metadata: Metadata = { title: "AUXDROP Studio", robots: { index: false } };
export const dynamic = "force-dynamic";

export default async function StudioPlanPage({ searchParams }: { searchParams: Promise<{ upgraded?: string }> }) {
  const user = await getCurrentUser();
  if (!user) redirect(authUrl("/account/studio"));
  const { upgraded } = await searchParams;
  const [plan, ctx] = await Promise.all([getStudioPlan(user.id), studioBackendForCurrentUser()]);
  const gateway = getStudioGateway();
  // Lists stay readable (and removable) after a plan lapses; adding needs an active plan.
  let shortlist: ShortlistEntry[] = [];
  let searches: SavedSearch[] = [];
  if (ctx.ok) {
    [shortlist, searches] = await Promise.all([ctx.backend.listShortlist().catch(() => []), ctx.backend.listSavedSearches().catch(() => [])]);
  }
  const card = "flex flex-col gap-3 rounded-xl border border-ax-border bg-ax-dark p-5";

  return (
    <main className="mx-auto flex w-full max-w-2xl flex-col gap-6 px-4 pb-32 pt-8 sm:px-6" data-testid="studio-page">
      <header>
        <h1 className="font-display text-3xl font-bold tracking-tight">AUXDROP Studio</h1>
        <p className="mt-1 text-sm text-ax-silver">
          For studios that hire. Browsing, contacting creators, buying packs, and Scout Desk stay free; Studio adds room to scout more.
        </p>
      </header>
      {upgraded && !plan.isStudio && (
        <p role="status" className="rounded-md border border-ax-border bg-ax-dark px-3 py-2 text-sm text-ax-silver">
          Thanks! Stripe is confirming your subscription; this page updates within a minute.
        </p>
      )}

      <section className={`${card} ${plan.isStudio ? "border-status-info/60" : ""}`} data-testid="studio-plan-card">
        <h2 className="font-display flex items-center gap-2 text-lg font-semibold">
          {plan.isStudio ? (
            <>
              You&apos;re on AUXDROP Studio <StudioMarker />
            </>
          ) : (
            `AUXDROP Studio · ${STUDIO_PRICE_LABEL}`
          )}
          {plan.status === "past_due" && <span className="text-sm text-status-warning">payment past due</span>}
        </h2>
        <ul className="flex list-disc flex-col gap-1 pl-5 text-sm text-ax-silver">
          {STUDIO_PERKS.map((p) => <li key={p}>{p}</li>)}
        </ul>
        <p className="text-xs text-ax-muted">
          The Studio marker shows that an account pays for AUXDROP Studio. It is not an identity or company check. Creators still decide who they work with.
        </p>
        {plan.isStudio && plan.currentPeriodEnd && <p className="tabular text-xs text-ax-muted">Renews {plan.currentPeriodEnd.slice(0, 10)}</p>}
        {(plan.isStudio || plan.hasBillingAccount) && (
          <ActionButton action={studioBillingAction} variant="secondary" testId="studio-billing">
            {gateway.mode === "demo" ? "Cancel (demo)" : "Manage billing"}
          </ActionButton>
        )}
        {!plan.isStudio &&
          (gateway.available ? (
            <ActionButton action={upgradeStudioAction} testId="upgrade-studio">{`Start Studio · ${STUDIO_PRICE_LABEL}`}</ActionButton>
          ) : (
            <p className="text-sm text-ax-muted" data-testid="studio-unavailable">AUXDROP Studio opens soon.</p>
          ))}
      </section>

      <section className={card} aria-labelledby="shortlist-h" data-testid="studio-shortlist">
        <div className="flex items-baseline justify-between gap-2">
          <h2 id="shortlist-h" className="font-display text-lg font-semibold">Shortlist</h2>
          <span className="tabular text-xs text-ax-muted">{shortlist.length} / {STUDIO_LIMITS.shortlist}</span>
        </div>
        <p className="text-sm text-ax-silver">Private to you. Creators aren&apos;t told when you shortlist them.</p>
        {shortlist.length === 0 ? (
          <p className="text-sm text-ax-muted">
            {plan.isStudio ? (
              <>Open a creator&apos;s profile and press <span className="text-ax-white">Shortlist</span>. Start in <Link href="/creators?open=1" className="underline">open-to-work creators</Link>.</>
            ) : (
              "Shortlists come with AUXDROP Studio."
            )}
          </p>
        ) : (
          <ul className="flex flex-col divide-y divide-ax-border">
            {shortlist.map((e) => (
              <li key={e.creator.id} className="flex flex-col gap-2 py-3" data-testid="shortlist-row">
                <div className="flex items-center justify-between gap-3">
                  <Link href={`/u/${e.creator.username}`} className="flex min-w-0 items-center gap-3">
                    <Avatar url={e.creator.avatarUrl} name={e.creator.displayName} size={40} username={e.creator.username} />
                    <span className="min-w-0">
                      <span className="block truncate font-semibold text-ax-white">{e.creator.displayName}</span>
                      <span className="block truncate text-xs text-ax-muted">
                        @{e.creator.username}
                        {e.creator.roles.length > 0 && ` · ${e.creator.roles.slice(0, 2).map((r) => ROLE_LABELS[r as CreatorRole] ?? r).join(", ")}`}
                        {e.creator.openToWork && " · Open to work"}
                      </span>
                    </span>
                  </Link>
                  <RemoveFromShortlist creatorId={e.creator.id} />
                </div>
                <ShortlistNote creatorId={e.creator.id} initial={e.note} editable={plan.isStudio} />
              </li>
            ))}
          </ul>
        )}
      </section>

      <section className={card} aria-labelledby="searches-h" data-testid="studio-saved-searches">
        <div className="flex items-baseline justify-between gap-2">
          <h2 id="searches-h" className="font-display text-lg font-semibold">Saved searches</h2>
          <span className="tabular text-xs text-ax-muted">{searches.length} / {STUDIO_LIMITS.savedSearches}</span>
        </div>
        {searches.length === 0 ? (
          <p className="text-sm text-ax-muted">
            {plan.isStudio ? (
              <>Filter <Link href="/creators" className="underline">creators</Link> or <Link href="/packs" className="underline">packs</Link>, then press <span className="text-ax-white">Save this search</span>.</>
            ) : (
              "Saved searches come with AUXDROP Studio."
            )}
          </p>
        ) : (
          <ul className="flex flex-col divide-y divide-ax-border">
            {searches.map((s) => (
              <li key={s.id} className="flex items-center justify-between gap-3 py-2.5" data-testid="saved-search-row">
                <Link href={savedSearchHref(s.scope, s.query)} className="min-w-0">
                  <span className="block truncate font-semibold text-ax-white">{s.name}</span>
                  <span className="block truncate text-xs text-ax-muted">{s.scope === "creators" ? "Creators" : "Packs"}</span>
                </Link>
                <DeleteSavedSearch id={s.id} />
              </li>
            ))}
          </ul>
        )}
      </section>
    </main>
  );
}
