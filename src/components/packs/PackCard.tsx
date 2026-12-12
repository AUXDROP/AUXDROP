import { formatUsd } from "@/lib/commerce/fees";
import Image from "next/image";
import Link from "next/link";
import { CATEGORY_LABELS, type PackSummary } from "@/lib/types";
import { skipOptimizer } from "@/lib/image";
import { packFormatFacts } from "@/lib/packs/filters";
import { storeName } from "@/lib/validation/pack";
import { EngineLabels } from "./EngineLabels";
import { AiBadge } from "@/components/projects/AiBadge";
import { ProMarker } from "@/components/creators/ProMarker";

/** Pack listing card: cover, title, creator, format facts, creator-tested labels, store. */
export function PackCard({ pack, priority = false }: { pack: PackSummary & { creatorOpenToWork?: boolean }; priority?: boolean }) {
  const facts = packFormatFacts(pack).slice(0, 3);
  return (
    <article
      data-testid="pack-card"
      data-pack-id={pack.id}
      data-category={pack.category}
      className="group relative flex flex-col overflow-hidden rounded-xl border border-ax-border bg-ax-dark transition-colors hover:border-ax-muted/60"
    >
      <div className="relative aspect-[16/10] overflow-hidden bg-ax-black">
        <Image
          src={pack.coverImageUrl}
          alt=""
          fill
          sizes="(min-width: 1536px) 25vw, (min-width: 1024px) 33vw, (min-width: 640px) 50vw, 100vw"
          className="object-cover transition-transform duration-300 group-hover:scale-[1.03]"
          priority={priority}
          unoptimized={skipOptimizer(pack.coverImageUrl)}
        />
        <div className="absolute inset-0 bg-gradient-to-t from-ax-black via-ax-black/30 to-transparent" />
        <span className="absolute left-3 top-3 rounded bg-ax-black/80 px-1.5 py-0.5 text-[11px] font-semibold tracking-wide text-ax-white">
          PACK · <span className="tabular">{pack.itemCount}</span> {pack.itemCount === 1 ? "preview" : "previews"}
        </span>
        <div className="absolute inset-x-0 bottom-0 p-3.5">
          <h2 className="font-display line-clamp-1 text-lg font-bold leading-snug text-ax-white drop-shadow">
            <Link href={`/packs/${pack.slug}`} className="after:absolute after:inset-0 hover:underline" data-testid="pack-link">
              {pack.title}
            </Link>
          </h2>
          <p className="mt-0.5 text-sm text-ax-white/85">
            by{" "}
            <Link href={`/u/${pack.creator.username}`} className="relative z-10 font-medium hover:underline">
              {pack.creator.displayName}
            </Link>
            {pack.creator.isPro && <ProMarker className="ml-1.5 align-middle" />}
          </p>
        </div>
      </div>
      <div className="flex flex-1 flex-col gap-2 px-3.5 py-3">
        {pack.summary && <p className="line-clamp-2 text-sm text-ax-silver">{pack.summary}</p>}
        <ul className="flex flex-wrap gap-1.5" aria-label="Category and format, as described by the creator">
          <li className="rounded border border-ax-signal/40 bg-ax-signal/10 px-1.5 py-0.5 text-[11px] font-semibold text-ax-white">
            {CATEGORY_LABELS[pack.category]}
          </li>
          {facts.map((f) => (
            <li key={f} className="tabular rounded border border-ax-border px-1.5 py-0.5 text-[11px] text-ax-silver">
              {f}
            </li>
          ))}
        </ul>
        <EngineLabels labels={pack.deliverables} compact />
        <div className="mt-auto flex items-center gap-2 pt-1 text-xs text-ax-muted">
          <span className="truncate">
            {pack.priceCents !== null ? (
              <span className="tabular text-ax-white" data-testid="pack-card-price">{formatUsd(pack.priceCents)} on AUXDROP</span>
            ) : (
              <>
                {pack.priceLabel ? <span className="text-ax-white">{pack.priceLabel}</span> : null}
                {pack.storeUrl ? `${pack.priceLabel ? " · " : ""}on ${storeName(pack.storeUrl)}` : ""}
              </>
            )}
          </span>
          <AiBadge value={pack.aiDisclosure} className="ml-auto shrink-0" />
        </div>
      </div>
    </article>
  );
}
