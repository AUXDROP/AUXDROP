import Link from "next/link";
import type { Metadata } from "next";
import clsx from "clsx";
import { CREATOR_ROLES, ROLE_LABELS } from "@/lib/types";
import { CREATOR_SORTS, listCreators, parseCreatorParams, type CreatorParams } from "@/lib/creators/queries";
import { CreatorCard } from "@/components/creators/CreatorCard";

export const metadata: Metadata = { title: "Creators", description: "Producers, engineers, sound designers, composers, and session players on AUXDROP." };
export const dynamic = "force-dynamic";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

const SORT_LABELS = { projects: "Most projects", newest: "Newest" } as const;

function href(p: CreatorParams, patch: Partial<CreatorParams>) {
  const n = { ...p, ...patch };
  const qs = new URLSearchParams();
  if (n.sort !== "projects") qs.set("sort", n.sort);
  if (n.role) qs.set("role", n.role);
  if (n.location) qs.set("location", n.location);
  const s = qs.toString();
  return s ? `/creators?${s}` : "/creators";
}

const pill = (active: boolean) =>
  clsx(
    "shrink-0 whitespace-nowrap rounded-full border px-3 py-1.5 text-sm font-medium transition-colors",
    active ? "border-ax-white bg-ax-white text-ax-black" : "border-ax-border text-ax-silver hover:border-ax-silver hover:text-ax-white",
  );

export default async function CreatorsPage({ searchParams }: { searchParams: SearchParams }) {
  const params = parseCreatorParams(await searchParams);
  const creators = await listCreators(params);

  return (
    <main className="mx-auto flex max-w-[1600px] flex-col gap-5 px-4 pb-28 pt-4 sm:px-6">
      <h1 className="sr-only">Creators</h1>
      <div className="flex flex-col gap-3">
        <nav aria-label="Creator sort" className="-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
          <ul className="flex items-center gap-2">
            {CREATOR_SORTS.map((s) => (
              <li key={s}>
                <Link href={href(params, { sort: s })} aria-current={params.sort === s ? "page" : undefined} className={pill(params.sort === s)} data-testid={`creator-sort-${s}`}>
                  {SORT_LABELS[s]}
                </Link>
              </li>
            ))}
            <li aria-hidden className="mx-1 h-5 w-px shrink-0 bg-ax-border" />
            <li>
              <Link href={href(params, { role: null })} aria-current={!params.role ? "page" : undefined} className={pill(!params.role)}>
                All roles
              </Link>
            </li>
            {CREATOR_ROLES.map((r) => (
              <li key={r}>
                <Link
                  href={href(params, { role: params.role === r ? null : r })}
                  aria-current={params.role === r ? "page" : undefined}
                  className={pill(params.role === r)}
                  data-testid={`role-filter-${r}`}
                >
                  {ROLE_LABELS[r]}
                </Link>
              </li>
            ))}
          </ul>
        </nav>
        <form action="/creators" method="get" role="search" aria-label="Filter by location" className="flex max-w-md gap-2">
          {params.sort !== "projects" && <input type="hidden" name="sort" value={params.sort} />}
          {params.role && <input type="hidden" name="role" value={params.role} />}
          <label htmlFor="location-filter" className="sr-only">Location</label>
          <input
            id="location-filter"
            name="location"
            defaultValue={params.location}
            maxLength={80}
            placeholder="Filter by city, region, or country"
            className="h-9 w-full rounded-md border border-ax-border bg-ax-dark px-3 text-sm text-ax-white placeholder:text-ax-muted focus:border-ax-silver focus:outline-none"
          />
          <button type="submit" className="rounded-md border border-ax-border px-3 text-sm font-semibold hover:border-ax-silver">Filter</button>
        </form>
      </div>

      {(params.role || params.location) && (
        <p className="text-sm text-ax-muted" data-testid="creator-summary">
          <span className="tabular">{creators.length}</span> {creators.length === 1 ? "creator" : "creators"}
          {params.role && <> · {ROLE_LABELS[params.role]}</>}
          {params.location && <> · near <span className="text-ax-white">&ldquo;{params.location}&rdquo;</span></>}
        </p>
      )}

      {creators.length > 0 ? (
        <section aria-label="Creators" data-testid="creator-grid" className="grid grid-cols-1 gap-3 min-[480px]:grid-cols-2 sm:gap-4 lg:grid-cols-3 xl:grid-cols-4 2xl:grid-cols-5">
          {creators.map((c) => <CreatorCard key={c.id} creator={c} />)}
        </section>
      ) : (
        <div data-testid="creators-empty" className="rounded-lg border border-dashed border-ax-border px-6 py-16 text-center">
          <p className="font-display text-lg font-semibold">No creators match yet</p>
          <Link href="/creators" className="mt-4 inline-block text-sm font-semibold text-ax-signal hover:underline">Clear filters</Link>
        </div>
      )}
    </main>
  );
}
