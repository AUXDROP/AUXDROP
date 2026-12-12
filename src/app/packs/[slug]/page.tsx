import { getCreatorHourlyRate } from "@/lib/projects/queries";
import Image from "next/image";
import Link from "next/link";
import { notFound } from "next/navigation";
import type { Metadata } from "next";
import { metaDescription, pageMetadata } from "@/lib/seo/metadata";
import { breadcrumbJsonLd, packJsonLd } from "@/lib/seo/structured-data";
import { JsonLd } from "@/components/seo/JsonLd";
import { getPackBySlug } from "@/lib/packs/queries";
import { packFormatFacts } from "@/lib/packs/filters";
import { CATEGORY_LABELS, LICENSE_LABELS } from "@/lib/types";
import { deliverableLabel, safeStoreUrl, storeName } from "@/lib/validation/pack";
import { skipOptimizer } from "@/lib/image";
import { formatDuration } from "@/lib/validation/audio";
import { cardSpecChips } from "@/lib/projects/specs";
import { toPlayableTrack } from "@/components/projects/ProjectCard";
import { PlayButton } from "@/components/projects/PlayButton";
import { StemMixer } from "@/components/projects/StemMixer";
import { AiBadge } from "@/components/projects/AiBadge";
import { ReportButton } from "@/components/moderation/ReportButton";
import { CopyLinkButton } from "@/components/profile/CopyLinkButton";
import { ContactButton } from "@/components/inquiries/ContactButton";
import { ScenePreview } from "@/components/packs/ScenePreview";
import { displayableLabels } from "@/components/packs/EngineLabels";
import { RemoveLabelButton } from "@/components/packs/RemoveLabelButton";
import { getCurrentUser } from "@/lib/auth/session";
import { getAdminContext } from "@/lib/moderation/backend-for-user";
import { orderedSources } from "@/lib/projects/explore";
import { SEED_PACKS } from "@/lib/seed/data";
import { getPackSale, ownsPack } from "@/lib/commerce/queries";
import { paymentsMode } from "@/lib/commerce/gateway";
import { formatUsd } from "@/lib/commerce/fees";
import { formatBytes } from "@/lib/packaging/format";
import { authUrl } from "@/lib/auth/redirect";
import { BuyPackButton } from "@/components/commerce/BuyPackButton";
import { HireButton } from "@/components/commissions/HireButton";
import { StatBeacon, TrackedLink } from "@/components/analytics/StatBeacon";

type Params = Promise<{ slug: string }>;

export async function generateMetadata({ params }: { params: Params }): Promise<Metadata> {
  const pack = await getPackBySlug((await params).slug);
  if (!pack) return { title: "Pack not found", robots: { index: false } };
  const facts = [CATEGORY_LABELS[pack.category], ...packFormatFacts(pack)].join(" · ");
  return pageMetadata({
    title: `${pack.title}: ${CATEGORY_LABELS[pack.category]} pack by ${pack.creator.displayName}`,
    description: metaDescription(`${pack.summary || pack.description} ${facts}. Preview it on AUXDROP.`),
    path: `/packs/${pack.slug}`,
  });
}

export default async function PackPage({ params }: { params: Params }) {
  const pack = await getPackBySlug((await params).slug);
  if (!pack) notFound();
  const [user, admin] = await Promise.all([getCurrentUser(), getAdminContext()]);
  const isOwner = user?.id === pack.creator.id;
  const hourlyRateUsd = await getCreatorHourlyRate(pack.creator.username);
  const isSample = SEED_PACKS.some((p) => p.id === pack.id);
  const store = safeStoreUrl(pack.storeUrl);
  const [sale, owned] = await Promise.all([getPackSale(pack.id), user ? ownsPack(user.id, pack.id) : Promise.resolve(false)]);
  const soldHere = !!sale && sale.priceCents !== null && sale.fileCount > 0;
  const checkoutOpen = !!sale && (sale.priceCents === 0 || (sale.sellerReady && paymentsMode() !== "off"));
  const facts = packFormatFacts(pack);
  const labels = displayableLabels(pack.deliverables);
  const mixerItem = pack.items.find((i) => i.stems.length >= 2);
  const panel = "rounded-xl border border-ax-border bg-ax-surface p-5";
  const sceneItems = pack.items
    .map((i) => {
      const src = orderedSources(i.audio)[0];
      return src ? { id: i.id, title: i.title, url: src.url, category: i.category, loopable: i.gameAudio.loopable } : null;
    })
    .filter((x): x is NonNullable<typeof x> => x !== null);

  return (
    <main className="mx-auto max-w-[1400px] px-4 pb-32 pt-5 sm:px-6" data-testid="pack-detail">
      {!isOwner && !isSample && <StatBeacon metric="pack_view" id={pack.id} />}
      <JsonLd
        data={[
          packJsonLd(pack),
          breadcrumbJsonLd([
            { name: "Packs", path: "/packs" },
            { name: CATEGORY_LABELS[pack.category], path: `/packs?category=${pack.category}` },
            { name: pack.title, path: `/packs/${pack.slug}` },
          ]),
        ]}
      />
      <nav aria-label="Breadcrumb" className="mb-4 text-sm text-ax-muted">
        <Link href="/packs" className="hover:text-ax-white">Packs</Link> <span aria-hidden>/</span>{" "}
        <Link href={`/packs?category=${pack.category}`} className="hover:text-ax-white">{CATEGORY_LABELS[pack.category]}</Link>{" "}
        <span aria-hidden>/</span> <span className="text-ax-white">{pack.title}</span>
      </nav>

      <div className="grid gap-6 lg:grid-cols-[minmax(0,1fr)_360px]">
        <div className="flex min-w-0 flex-col gap-5">
          <div className="relative aspect-[16/9] w-full overflow-hidden rounded-xl border border-ax-border bg-ax-dark sm:aspect-[2.4/1]">
            <Image src={pack.coverImageUrl} alt={`Cover for ${pack.title}`} fill priority sizes="(min-width: 1024px) 900px, 100vw" className="object-cover" unoptimized={skipOptimizer(pack.coverImageUrl)} />
            <div className="absolute inset-x-3 bottom-3 rounded-lg border border-white/10 bg-ax-black/60 px-4 py-3 backdrop-blur-md sm:inset-x-4 sm:bottom-4">
              <p className="text-xs font-semibold tracking-wide text-ax-white/70">
                {CATEGORY_LABELS[pack.category].toUpperCase()} PACK · <span className="tabular">{pack.itemCount}</span> {pack.itemCount === 1 ? "PREVIEW" : "PREVIEWS"}
              </p>
              <h1 className="font-display text-2xl font-bold leading-tight tracking-tight sm:text-3xl">{pack.title}</h1>
              <p className="mt-0.5 text-sm text-ax-white/80">
                by{" "}
                <Link href={`/u/${pack.creator.username}`} className="font-semibold hover:underline" data-testid="pack-creator">
                  {pack.creator.displayName}
                </Link>
              </p>
            </div>
          </div>

          {pack.summary && <p className="text-base text-ax-silver" data-testid="pack-summary">{pack.summary}</p>}

          <section aria-labelledby="previews-h" className="rounded-xl border border-ax-border bg-ax-dark p-4 sm:p-5">
            <h2 id="previews-h" className="font-display mb-3 text-lg font-semibold">Previews</h2>
            <ol className="flex flex-col divide-y divide-ax-border" data-testid="pack-items">
              {pack.items.map((item, idx) => {
                const track = toPlayableTrack(item, {
                  hire: {
                    username: pack.creator.username,
                    displayName: pack.creator.displayName,
                    signedIn: !!user,
                    isSelf: isOwner,
                    hourlyRateUsd,
                    packSlug: pack.slug,
                    packTitle: pack.title,
                  },
                });
                const primary = track.sources[0];
                const chips = cardSpecChips(item.gameAudio, 3);
                return (
                  <li key={item.id} className="flex items-center gap-3 py-3" data-testid="pack-item">
                    <span className="tabular w-5 text-right text-sm text-ax-muted">{idx + 1}</span>
                    <PlayButton track={track} />
                    <div className="min-w-0 flex-1">
                      <Link href={`/projects/${item.slug}`} className="line-clamp-1 font-semibold hover:underline">{item.title}</Link>
                      <p className="flex flex-wrap gap-x-2 text-xs text-ax-silver">
                        <span>{CATEGORY_LABELS[item.category]}</span>
                        {item.stems.length >= 2 && <span>· {item.stems.length} stems</span>}
                        {chips.map((c) => <span key={c} className="tabular">· {c}</span>)}
                      </p>
                    </div>
                    {primary && <span className="tabular text-xs text-ax-muted">{formatDuration(primary.durationSeconds)}</span>}
                  </li>
                );
              })}
            </ol>
          </section>

          {mixerItem && (
            <StemMixer
              ownerId={`${pack.id}:${mixerItem.id}`}
              statsProjectId={mixerItem.id}
              title={mixerItem.title}
              stems={mixerItem.stems}
              defaultLoop={mixerItem.gameAudio.loopable ?? true}
              specs={cardSpecChips(mixerItem.gameAudio, 3)}
            />
          )}

          <ScenePreview packId={pack.id} items={sceneItems} coverUrl={pack.coverImageUrl} />

          {pack.description && (
            <section aria-labelledby="about-h" className="rounded-xl border border-ax-border bg-ax-dark p-5">
              <h2 id="about-h" className="font-display mb-1.5 text-lg font-semibold">About this pack</h2>
              <p className="whitespace-pre-line text-sm leading-relaxed text-ax-silver">{pack.description}</p>
            </section>
          )}
        </div>

        <aside aria-label="Pack details" className="flex flex-col gap-4">
          <section aria-label="Get this pack" className={panel} data-testid="pack-get">
            {soldHere && sale ? (
              <>
                <p className="font-display tabular text-2xl font-bold" data-testid="pack-price">{formatUsd(sale.priceCents!)}</p>
                <p className="text-xs text-ax-muted">
                  <span className="tabular">{sale.fileCount}</span> WAV {sale.fileCount === 1 ? "file" : "files"} ·{" "}
                  <span className="tabular">{formatBytes(sale.totalBytes)}</span>
                  {sale.loopCount > 0 ? <> · <span className="tabular">{sale.loopCount}</span> with loop points</> : null}
                </p>
                <div className="mt-3">
                  {owned ? (
                    <Link href={`/account/purchases?pack=${pack.slug}`} data-testid="owned-pack" className="block rounded-lg bg-status-success/15 px-4 py-2.5 text-center text-sm font-semibold text-status-success hover:bg-status-success/25">
                      You own this · Downloads
                    </Link>
                  ) : isOwner ? null : !checkoutOpen ? (
                    <p className="text-sm text-status-warning" data-testid="checkout-closed">Checkout for this pack opens soon.</p>
                  ) : user ? (
                    <BuyPackButton slug={pack.slug} priceCents={sale.priceCents!} />
                  ) : (
                    <Link href={authUrl(`/packs/${pack.slug}`)} data-testid="buy-signin" className="block rounded-lg bg-ax-signal px-4 py-2.5 text-center text-sm font-semibold hover:bg-ax-signal/90">
                      Sign in to {sale.priceCents === 0 ? "get it" : "buy"}
                    </Link>
                  )}
                </div>
                <p className="mt-2 text-xs text-ax-muted">
                  Download as WAV folders or engine layouts for Unity, Unreal, Godot, FMOD, and Wwise (folders and import settings generated by AUXDROP; see &quot;Creator-tested in&quot; for what the creator verified).
                </p>
                {store && (
                  <a href={store} target="_blank" rel="noopener noreferrer nofollow ugc" data-testid="get-pack" className="mt-2 block text-center text-xs text-ax-silver underline hover:text-ax-white">
                    Also on {storeName(store)} ↗
                  </a>
                )}
              </>
            ) : (
              <>
                {pack.priceLabel && <p className="font-display text-2xl font-bold" data-testid="pack-price">{pack.priceLabel}</p>}
                {store ? (
                  <>
                    <p className="text-xs text-ax-muted">Price and checkout on {storeName(store)}.</p>
                    <TrackedLink
                      metric="store_click"
                      statId={pack.id}
                      href={store}
                      target="_blank"
                      rel="noopener noreferrer nofollow ugc"
                      data-testid="get-pack"
                      className="mt-3 block rounded-lg bg-ax-signal px-4 py-2.5 text-center text-sm font-semibold hover:bg-ax-signal/90"
                    >
                      Get this pack on {storeName(store)} ↗
                    </TrackedLink>
                  </>
                ) : (
                  <p className="mt-1 text-sm text-ax-silver" data-testid="not-on-sale">Not on sale yet. Ask the creator below.</p>
                )}
              </>
            )}
            {isSample && <p className="mt-2 text-xs text-ax-muted">Sample listing: the store link is a placeholder.</p>}
            <div className="mt-3 grid grid-cols-2 gap-2">
              <ContactButton
                username={pack.creator.username}
                displayName={pack.creator.displayName}
                packSlug={pack.slug}
                packTitle={pack.title}
                signedIn={!!user}
                isSelf={isOwner}
                label="Ask the creator"
                className="col-span-2"
              />
              <HireButton
                username={pack.creator.username}
                displayName={pack.creator.displayName}
                packSlug={pack.slug}
                packTitle={pack.title}
                signedIn={!!user}
                isSelf={isOwner}
                className="col-span-2"
              />
              {isOwner && (
                <>
                  <Link href={`/packs/${pack.slug}/files`} data-testid="pack-files-link" className="col-span-2 rounded-lg bg-ax-signal px-4 py-2 text-center text-sm font-semibold hover:bg-ax-signal/90">
                    Files &amp; pricing
                  </Link>
                  <Link href={`/packs/${pack.slug}/edit`} data-testid="edit-pack" className="col-span-2 rounded-lg border border-ax-border px-4 py-2 text-center text-sm font-semibold hover:border-ax-silver">
                    Edit pack
                  </Link>
                </>
              )}
            </div>
          </section>

          <section aria-labelledby="license-h" className={panel} data-testid="pack-license">
            <h2 id="license-h" className="font-display mb-1 text-base font-semibold">License</h2>
            <p className="text-sm font-semibold">{LICENSE_LABELS[pack.licenseType].label}</p>
            <p className="mt-1 text-xs text-ax-silver">{LICENSE_LABELS[pack.licenseType].hint.replace(/ \(at least 10 characters\)\.$/, ".")}</p>
            {pack.licenseNotes && <p className="mt-2 whitespace-pre-line text-sm text-ax-silver">{pack.licenseNotes}</p>}
            <p className="mt-2 text-xs text-ax-muted">The creator confirmed they own or can license every sound. Buyers on AUXDROP get this license with their own license key.</p>
          </section>

          {facts.length > 0 && (
            <section aria-labelledby="format-h" className={panel} data-testid="pack-format">
              <h2 id="format-h" className="font-display mb-2 text-base font-semibold">What&apos;s in the download</h2>
              <ul className="flex flex-wrap gap-1.5">
                {facts.map((f) => (
                  <li key={f} className="tabular rounded border border-ax-border px-2 py-0.5 text-xs text-ax-silver">{f}</li>
                ))}
              </ul>
              <p className="mt-2 text-xs text-ax-muted">As described by the creator.</p>
            </section>
          )}

          <section aria-labelledby="tested-h" className={panel} data-testid="pack-tested">
            <h2 id="tested-h" className="font-display mb-2 text-base font-semibold">Creator-tested in</h2>
            {labels.length > 0 ? (
              <ul className="flex flex-col gap-2.5">
                {labels.map((d) => (
                  <li key={d.id} className="flex flex-col gap-0.5" data-testid="engine-label" data-engine={d.target}>
                    <span className="text-sm font-semibold">{deliverableLabel(d.target, d.engineVersion)}</span>
                    <span className="tabular text-xs text-ax-silver">
                      Tested {d.testedOn}
                      {d.includes ? ` · ${d.includes}` : ""}
                    </span>
                    {admin && <RemoveLabelButton deliverableId={d.id} label={deliverableLabel(d.target, d.engineVersion)} />}
                  </li>
                ))}
              </ul>
            ) : (
              <p className="text-sm text-ax-silver">The creator hasn&apos;t listed an engine or middleware they tested this pack in.</p>
            )}
            <p className="mt-3 text-xs text-ax-muted">
              Labels are the creator&apos;s own test results. AUXDROP doesn&apos;t test files; report a label that doesn&apos;t hold up.
            </p>
          </section>

          <section aria-label="AI disclosure" className={`${panel} flex items-center justify-between gap-3`}>
            <p className="text-sm text-ax-silver">AI disclosure</p>
            <AiBadge value={pack.aiDisclosure} />
          </section>

          <div className="flex flex-wrap items-center gap-2">
            <CopyLinkButton path={`/packs/${pack.slug}`} label="Share pack" />
            <ReportButton targetType="pack" targetId={pack.id} targetLabel={pack.title} />
          </div>
        </aside>
      </div>
    </main>
  );
}
