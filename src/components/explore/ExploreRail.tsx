import Link from "next/link";
import type { ExploreProject } from "@/lib/types";
import { ROLE_LABELS } from "@/lib/types";
import { listCreators } from "@/lib/creators/queries";
import { listChallenges } from "@/lib/challenges/queries";
import { challengeStatus, formatDeadline } from "@/lib/challenges/status";
import { Avatar } from "@/components/profile/Avatar";
import { FreeBadge } from "@/components/challenges/FreeBadge";

/** Most common tags across the projects on screen (real data only). */
export function topTags(projects: ExploreProject[], limit = 8): string[] {
  const counts = new Map<string, { label: string; n: number }>();
  for (const p of projects)
    for (const g of p.genres) {
      const key = g.trim().toLowerCase();
      if (!key) continue;
      const cur = counts.get(key);
      counts.set(key, { label: cur?.label ?? g.trim(), n: (cur?.n ?? 0) + 1 });
    }
  return [...counts.values()]
    .sort((a, b) => b.n - a.n || a.label.localeCompare(b.label))
    .slice(0, limit)
    .map((t) => t.label);
}

const panel = "rounded-xl border border-ax-border bg-ax-surface p-4";

/** Explore right rail: featured creators, a free challenge, and popular tags. */
export async function ExploreRail({ projects }: { projects: ExploreProject[] }) {
  const now = Date.now();
  const [creators, challenges] = await Promise.all([
    listCreators({ sort: "projects", role: null, location: "" }),
    listChallenges(),
  ]);
  const featured = creators.filter((c) => c.projectCount > 0).slice(0, 4);
  const challenge =
    challenges.find((c) => challengeStatus(c, now) === "open") ?? challenges.find((c) => challengeStatus(c, now) === "upcoming");
  const tags = topTags(projects);

  return (
    <aside aria-label="Highlights" className="flex flex-col gap-4" data-testid="explore-rail">
      {featured.length > 0 && (
        <section aria-labelledby="rail-creators" className={panel}>
          <div className="mb-2 flex items-center justify-between">
            <h2 id="rail-creators" className="font-display text-base font-semibold">Featured creators</h2>
            <Link href="/creators" className="text-xs text-ax-silver hover:text-ax-white">View all →</Link>
          </div>
          <ul className="flex flex-col">
            {featured.map((c) => (
              <li key={c.id}>
                <Link href={`/u/${c.username}`} className="-mx-2 flex items-center gap-3 rounded-lg px-2 py-2 hover:bg-ax-dark">
                  <Avatar url={c.avatarUrl} name={c.displayName} size={40} />
                  <span className="min-w-0">
                    <span className="block truncate text-sm font-semibold text-ax-white">{c.displayName}</span>
                    <span className="block truncate text-xs text-ax-silver">
                      <span className="tabular">{c.projectCount}</span> {c.projectCount === 1 ? "project" : "projects"}
                      {c.roles[0] && <> · {ROLE_LABELS[c.roles[0]]}</>}
                    </span>
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}

      {challenge && (
        <section
          aria-labelledby="rail-challenge"
          className="relative overflow-hidden rounded-xl border border-ax-border bg-[radial-gradient(ellipse_at_85%_20%,rgb(124_58_237/0.55),transparent_55%),linear-gradient(120deg,#191320,#111216)] p-5"
        >
          <FreeBadge className="inline-block px-2.5" />
          <p className="mt-3 text-xs font-medium text-ax-silver">
            {challengeStatus(challenge, now) === "open" ? `Open challenge · closes ${formatDeadline(challenge.endsAt)}` : `Upcoming · opens ${formatDeadline(challenge.startsAt)}`}
          </p>
          <h2 id="rail-challenge" className="font-display mt-1 text-xl font-bold leading-tight">{challenge.title}</h2>
          <p className="mt-1.5 line-clamp-3 text-sm text-ax-white/80">{challenge.prompt}</p>
          <Link
            href={`/challenges/${challenge.slug}`}
            className="mt-4 inline-block rounded-full bg-ax-white px-4 py-2 text-sm font-semibold text-ax-black hover:bg-ax-white/90"
          >
            View challenge →
          </Link>
        </section>
      )}

      {tags.length > 0 && (
        <section aria-labelledby="rail-tags" className={panel}>
          <h2 id="rail-tags" className="font-display mb-3 text-base font-semibold">Popular tags</h2>
          <ul className="flex flex-wrap gap-2">
            {tags.map((t) => (
              <li key={t}>
                <Link
                  href={`/search?${new URLSearchParams({ q: t })}`}
                  className="block rounded-full border border-ax-border px-3 py-1 text-xs text-ax-silver hover:border-ax-silver hover:text-ax-white"
                >
                  {t}
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </aside>
  );
}
