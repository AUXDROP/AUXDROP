import Link from "next/link";
import type { Metadata } from "next";
import clsx from "clsx";
import { pageMetadata } from "@/lib/seo/metadata";
import { listPacks } from "@/lib/packs/queries";
import { packFilterQuery, parsePackFilters, type PackFilters } from "@/lib/packs/filters";
import { CATEGORY_LABELS, ENGINE_LABELS, ENGINE_TARGETS, PACK_FILE_FORMATS, PROJECT_CATEGORIES } from "@/lib/types";
import { PackCard } from "@/components/packs/PackCard";
import { getCurrentUser } from "@/lib/auth/session";
import { SaveSearchSlot } from "@/components/studio/SaveSearchSlot";
import { authUrl } from "@/lib/auth/redirect";

export const metadata: Metadata = pageMetadata({
  title: "Game audio packs: SFX, UI sounds, ambience, and music kits",
  description:
    "Browse game audio packs from independent sound designers and composers: preview every pack, check formats and creator-tested engine versions, then get it from the creator's own store.",
  path: "/packs",
});

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

function Chip({ href, active, children, testId }: { href: string; active: boolean; children: React.ReactNode; testId?: string }) {
  return (
    <Link
      href={href}
      aria-current={active ? "true" : undefined}
      data-testid={testId}
      className={clsx(
        "shrink-0 rounded-full border px-3 py-1.5 text-sm font-medium",
        active ? "border-ax-signal bg-ax-signal/15 text-ax-white" : "border-ax-border text-ax-silver hover:border-ax-silver hover:text-ax-white",
      )}
    >
      {children}
    </Link>
  );
}

/** /packs: pack listings (previews on AUXDROP, downloads from the creator's own store). */
export default async function PacksPage({ searchParams }: { searchParams: SearchParams }) {
  const f = parsePackFilters(await searchParams);
  const [{ packs, source }, user] = await Promise.all([listPacks(f), getCurrentUser()]);
  const href = (patch: Partial<PackFilters>) => `/packs${packFilterQuery({ ...f, ...patch })}`;
  const filtered = !!(f.category || f.engine || f.format || f.loopable || f.hire || f.q);

  return (
    <main className="mx-auto flex max-w-[1600px] flex-col gap-5 px-4 pb-28 pt-6 sm:px-6">
      <header className="flex flex-col gap-3 sm:flex-row sm:items-end sm:justify-between">
        <div>
          <h1 className="font-display text-3xl font-bold tracking-tight">Packs</h1>
          <p className="mt-1 max-w-2xl text-sm text-ax-silver">
            Sound packs and music kits from independent game-audio creators. Preview them here, then get them from the creator&apos;s
            own store.
          </p>
        </div>
        <div className="flex gap-2">
          {user && (
            <Link href="/packs/new" data-testid="new-pack-link" className="rounded-full bg-ax-signal px-4 py-2 text-sm font-semibold hover:bg-ax-signal/90">
              List a pack
            </Link>
          )}
          <form role="search" action="/packs" className="relative w-full sm:w-72">
            <label htmlFor="packs-q" className="sr-only">Filter packs</label>
            <input
              id="packs-q"
              type="search"
              name="q"
              defaultValue={f.q}
              maxLength={80}
              placeholder="Filter packs"
              className="h-10 w-full rounded-full border border-ax-border bg-ax-dark px-4 text-sm text-ax-white placeholder:text-ax-muted focus:border-ax-silver focus:outline-none"
            />
            {f.category && <input type="hidden" name="category" value={f.category} />}
            {f.engine && <input type="hidden" name="engine" value={f.engine} />}
          </form>
        </div>
      </header>
      <SaveSearchSlot scope="packs" query={packFilterQuery(f)} />

      <nav aria-label="Pack category" className="-mx-1 flex gap-2 overflow-x-auto px-1 pb-1">
        <Chip href={href({ category: null })} active={!f.category}>All</Chip>
        {PROJECT_CATEGORIES.map((c) => (
          <Chip key={c} href={href({ category: c })} active={f.category === c} testId={`pack-category-${c}`}>
            {CATEGORY_LABELS[c]}
          </Chip>
        ))}
      </nav>

      <div className="flex flex-wrap items-center gap-2 text-sm" aria-label="Pack filters">
        <span className="text-ax-muted">Creator-tested in</span>
        <Chip href={href({ engine: null })} active={!f.engine}>Any</Chip>
        {ENGINE_TARGETS.map((e) => (
          <Chip key={e} href={href({ engine: f.engine === e ? null : e })} active={f.engine === e} testId={`pack-engine-${e}`}>
            {ENGINE_LABELS[e]}
          </Chip>
        ))}
        <span className="ml-2 text-ax-muted">Format</span>
        {PACK_FILE_FORMATS.slice(0, 3).map((fm) => (
          <Chip key={fm} href={href({ format: f.format === fm ? null : fm })} active={f.format === fm}>
            {fm.toUpperCase()}
          </Chip>
        ))}
        <Chip href={href({ loopable: !f.loopable })} active={f.loopable}>Loopable</Chip>
        <Chip href={href({ hire: !f.hire })} active={f.hire} testId="pack-hire">Creator open to work</Chip>
        <Chip href={href({ sort: f.sort === "title" ? "latest" : "title" })} active={f.sort === "title"}>A–Z</Chip>
      </div>

      {source === "seed" && packs.length > 0 && (
        <p className="text-xs text-ax-muted" data-testid="sample-packs-note">
          Showing sample packs. Their store links are placeholders.
        </p>
      )}

      {packs.length > 0 ? (
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-[repeat(auto-fill,minmax(260px,1fr))]" data-testid="pack-grid">
          {packs.map((p, i) => (
            <PackCard key={p.id} pack={p} priority={i < 4} />
          ))}
        </div>
      ) : (
        <div className="flex flex-col items-center gap-3 rounded-xl border border-dashed border-ax-border px-6 py-16 text-center" data-testid="packs-empty">
          <p className="font-display text-lg font-semibold">{filtered ? "No packs match these filters" : "No packs listed yet"}</p>
          <p className="max-w-md text-sm text-ax-silver">
            {filtered
              ? "Try another category or engine, or clear the filters."
              : "Creators list packs from projects already in their portfolio, then link to their own store."}
          </p>
          <div className="flex gap-2">
            {filtered && (
              <Link href="/packs" className="rounded-full border border-ax-border px-4 py-2 text-sm font-semibold hover:border-ax-silver">
                Clear filters
              </Link>
            )}
            <Link href={user ? "/packs/new" : authUrl("/packs/new")} className="rounded-full bg-ax-signal px-4 py-2 text-sm font-semibold hover:bg-ax-signal/90">
              List a pack
            </Link>
          </div>
        </div>
      )}
    </main>
  );
}
