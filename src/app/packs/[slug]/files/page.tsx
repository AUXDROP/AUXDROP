import Link from "next/link";
import { notFound, redirect } from "next/navigation";
import type { Metadata } from "next";
import { getCurrentUser } from "@/lib/auth/session";
import { authUrl } from "@/lib/auth/redirect";
import { getOwnPack } from "@/lib/packs/queries";
import { getCreatorPlan, getPackFiles, getPayoutStatus } from "@/lib/commerce/queries";
import { paymentsMode } from "@/lib/commerce/gateway";
import { feeBpsFor, feePercent, packStorageLimit } from "@/lib/commerce/fees";
import { PackFilesManager } from "@/components/commerce/PackFilesManager";
import { PACKAGE_LABELS, PACKAGE_TARGETS } from "@/lib/packaging/layouts";

export const metadata: Metadata = { title: "Files & pricing", robots: { index: false } };

type Params = Promise<{ slug: string }>;

export default async function PackFilesPage({ params }: { params: Params }) {
  const { slug } = await params;
  const user = await getCurrentUser();
  if (!user) redirect(authUrl(`/packs/${slug}/files`));
  const pack = await getOwnPack(user.id, slug);
  if (!pack) notFound();
  const [files, payout, plan] = await Promise.all([getPackFiles(pack.id), getPayoutStatus(user.id), getCreatorPlan(user.id)]);
  const mode = paymentsMode();
  const fee = feeBpsFor(plan.isPro);

  return (
    <main className="mx-auto flex w-full max-w-4xl flex-col gap-6 px-4 pb-32 pt-8 sm:px-6">
      <header className="flex flex-col gap-1">
        <nav className="text-sm text-ax-muted">
          <Link href={`/packs/${pack.slug}`} className="hover:text-ax-white">{pack.title}</Link> <span aria-hidden>/</span> Files &amp; pricing
        </nav>
        <h1 className="font-display text-3xl font-bold tracking-tight">Sell on AUXDROP</h1>
        <p className="text-sm text-ax-silver">
          Upload the pack&apos;s WAVs, set a price, and buyers download them as WAV folders or engine layouts. You keep{" "}
          <span className="tabular text-ax-white">{100 - fee / 100}%</span> of each sale (AUXDROP&apos;s fee is {feePercent(fee)}
          {plan.isPro ? " on Creator Pro" : <>; <Link href="/account/plan" className="underline">5% on Creator Pro</Link></>}). Card processing is paid by AUXDROP out of its fee.
        </p>
      </header>

      <PackFilesManager
        packId={pack.id}
        packSlug={pack.slug}
        initialPriceCents={pack.priceCents}
        files={files}
        storageLimit={packStorageLimit(plan.isPro)}
        payout={payout}
        paymentsMode={mode}
        layouts={PACKAGE_TARGETS.map((t) => ({ target: t, ...PACKAGE_LABELS[t] }))}
      />
    </main>
  );
}
