import Link from "next/link";
import { pageMetadata } from "@/lib/seo/metadata";
import type { Metadata } from "next";
import clsx from "clsx";
import { CREATOR_ROLES, ROLE_LABELS } from "@/lib/types";
import { CREATOR_SORTS, listCreators, parseCreatorParams, type CreatorParams } from "@/lib/creators/queries";
import { CreatorCard } from "@/components/creators/CreatorCard";
import { Avatar } from "@/components/profile/Avatar";
import { FollowButton } from "@/components/showcase/FollowButton";
import { VerifiedBadge } from "@/components/showcase/Showcase";
import { showcaseCreator } from "@/lib/seed/showcase";
import { SaveSearchSlot } from "@/components/studio/SaveSearchSlot";
import { creatorFilterQuery } from "@/lib/studio/saved-search";

export const metadata: Metadata = pageMetadata({
  title: "Find game sound designers, composers, and audio implementers",
  description:
    "Find sound designers, game composers, foley artists, dialogue editors, and audio implementers on AUXDROP, filtered by role, location, and who is open to work.",
  path: "/creators",
});
export const dynamic = "force-dynamic";

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

const SORT_LABELS = { projects: "Most projects", newest: "Newest" } as const;

function href(p: CreatorParams, patch: Partial<CreatorParams>) {
  const n = { ...p, ...patch };
  const qs = new URLSearchParams();
  if (n.sort !== "projects") qs.set("sort", n.sort);
  if (n.role) qs.set("role", n.role);
  if (n.location) qs.set("location", n.location);
  if (n.openToWork) qs.set("open", "1");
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
  const filtered = Boolean(params.role || params.location || params.openToWork);
  const [creators, everyone] = await Promise.all([
    listCreators(params),
    filtered ? listCreators({ sort: "projects", role: null, location: "", openToWork: false }) : null,
  ]);
  const all = everyone ?? creators;
  // Real locations from creator profiles, most common first.
  const top = [...all].filter((c) => c.projectCount > 0).sort((a, b) => b.projectCount - a.projectCount).slice(0, 4);
  const locationCounts = new Map<string, number>();
  for (const c of all) if (c.location) locationCounts.set(c.location, (locationCounts.get(c.location) ?? 0) + 1);
  const locations = [...locationCounts.entries()].sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0])).slice(0, 8).map(([l]) => l);

  return (
    <main className="mx-auto grid max-w-[1600px] gap-6 px-4 pb-28 pt-6 sm:px-6 xl:grid-cols-[minmax(0,1fr)_280px]">
      <div className="flex min-w-0 flex-col gap-5">
      <header>
        <h1 className="font-display text-3xl font-bold tracking-tight sm:text-4xl">Creators Directory</h1>
        <p className="mt-1 text-sm text-ax-silver sm:text-base">Find sound designers, game composers, foley artists, and audio implementers.</p>
      </header>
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
              <Link
                href={href(params, { openToWork: !params.openToWork })}
                aria-current={params.openToWork ? "page" : undefined}
                className={pill(params.openToWork)}
                data-testid="open-to-work-filter"
              >
                Open to work
              </Link>
            </li>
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
          {params.openToWork && <input type="hidden" name="open" value="1" />}
          <label htmlFor="location-filter" className="sr-only">Location</label>
          <input
            id="location-filter"
            name="location"
            defaultValue={params.location}
            maxLength={80}
            placeholder="Filter by city, region, or country"
            className="h-10 w-full rounded-full border border-ax-border bg-ax-dark px-4 text-sm text-ax-white placeholder:text-ax-muted focus:border-ax-silver focus:outline-none"
          />
          <button type="submit" className="rounded-full border border-ax-border px-4 text-sm font-semibold hover:border-ax-silver">Filter</button>
        </form>
        <SaveSearchSlot scope="creators" query={creatorFilterQuery(params)} />
      </div>

      {filtered && (
        <p className="text-sm text-ax-muted" data-testid="creator-summary">
          <span className="tabular">{creators.length}</span> {creators.length === 1 ? "creator" : "creators"}
          {params.openToWork && <> · open to work</>}
          {params.role && <> · {ROLE_LABELS[params.role]}</>}
          {params.location && <> · near <span className="text-ax-white">&ldquo;{params.location}&rdquo;</span></>}
        </p>
      )}

      {creators.length > 0 ? (
        <section aria-label="Creators" data-testid="creator-grid" className="grid grid-cols-1 gap-4 min-[480px]:grid-cols-[repeat(auto-fill,minmax(260px,1fr))]">
          {creators.map((c) => <CreatorCard key={c.id} creator={c} />)}
        </section>
      ) : (
        <div data-testid="creators-empty" className="rounded-xl border border-dashed border-ax-border px-6 py-16 text-center">
          <p className="font-display text-lg font-semibold">No creators match yet</p>
          <Link href="/creators" className="mt-4 inline-block text-sm font-semibold text-ax-signal hover:underline">Clear filters</Link>
        </div>
      )}
      </div>

      <aside aria-label="Browse creators" className="flex flex-col gap-4">
        {top.length > 0 && (
          <section aria-labelledby="top-h" className="rounded-xl border border-ax-border bg-ax-surface p-5">
            <h2 id="top-h" className="font-display text-base font-semibold">Top Active Creators</h2>
            <ul className="mt-2 flex flex-col">
              {top.map((c) => (
                <li key={c.id} className="flex items-center gap-3 py-2">
                  <Avatar url={c.avatarUrl} username={c.username} name={c.displayName} size={44} />
                  <Link href={`/u/${c.username}`} className="min-w-0 flex-1">
                    <span className="block truncate text-sm font-semibold hover:underline">
                      {c.displayName}
                      {showcaseCreator(c.username)?.verified && <VerifiedBadge className="ml-1" />}
                    </span>
                    <span className="tabular block text-xs text-ax-silver">{c.projectCount} projects</span>
                  </Link>
                  {showcaseCreator(c.username) && <FollowButton variant="pill" />}
                </li>
              ))}
            </ul>
          </section>
        )}
        {locations.length > 0 && (
          <section aria-labelledby="loc-h" className="rounded-xl border border-ax-border bg-ax-surface p-5">
            <h2 id="loc-h" className="font-display text-base font-semibold">Browse by Location</h2>
            <ul className="mt-3 flex flex-wrap gap-2">
              {locations.map((l) => (
                <li key={l}>
                  <Link
                    href={href(params, { location: l })}
                    data-testid="location-chip"
                    className={clsx(pill(params.location.toLowerCase() === l.toLowerCase()), "!text-xs")}
                  >
                    {l}
                  </Link>
                </li>
              ))}
            </ul>
          </section>
        )}
        <section aria-labelledby="roles-h" className="rounded-xl border border-ax-border bg-ax-surface p-5">
          <h2 id="roles-h" className="font-display text-base font-semibold">Creator Roles</h2>
          <ul className="mt-3 flex flex-wrap gap-2">
            {CREATOR_ROLES.map((r) => (
              <li key={r}>
                <Link href={href(params, { role: params.role === r ? null : r })} className={clsx(pill(params.role === r), "!text-xs")}>
                  {ROLE_LABELS[r]}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      </aside>
    </main>
  );
}
