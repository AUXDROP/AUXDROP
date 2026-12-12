import Image from "next/image";
import Link from "next/link";
import type { CreatorDirectoryEntry } from "@/lib/types";
import { ROLE_LABELS } from "@/lib/types";
import { OpenToWorkBadge } from "./OpenToWorkBadge";
import { ProMarker } from "./ProMarker";
import { Avatar } from "@/components/profile/Avatar";
import { skipOptimizer } from "@/lib/image";
import { compactNumber, showcaseCreator } from "@/lib/seed/showcase";
import { VerifiedBadge } from "@/components/showcase/Showcase";
import { FollowButton } from "@/components/showcase/FollowButton";

const Wave = () => (
  <svg viewBox="0 0 16 12" className="h-3 w-4 shrink-0 text-ax-muted" fill="currentColor" aria-hidden>
    {[1, 4, 7, 10, 13].map((x, i) => (
      <rect key={x} x={x} y={[4, 1, 3, 0, 5][i]} width="1.4" height={12 - 2 * [4, 1, 3, 0, 5][i]!} rx=".7" />
    ))}
  </svg>
);

export function CreatorCard({ creator }: { creator: CreatorDirectoryEntry }) {
  const showcase = showcaseCreator(creator.username);
  const banner = creator.bannerUrl ?? showcase?.bannerUrl ?? creator.recentCoverUrls[0] ?? null;
  return (
    <article data-testid="creator-card" data-username={creator.username} className="flex flex-col overflow-hidden rounded-xl border border-ax-border bg-ax-dark transition-colors hover:border-ax-muted/60">
      <div className="relative h-24 bg-gradient-to-r from-ax-dark via-ax-black to-ax-dark">
        {banner && <Image src={banner} alt="" fill sizes="(min-width: 1024px) 25vw, 50vw" className="object-cover" unoptimized={skipOptimizer(banner)} />}
      </div>
      <div className="-mt-9 flex flex-1 flex-col gap-1.5 p-4 pt-0">
        <Avatar url={creator.avatarUrl} name={creator.displayName} size={64} username={creator.username} className="relative border-2 border-ax-dark" />
        <div className="mt-1 min-w-0">
          <h2 className="font-display flex items-center gap-1.5 text-lg font-semibold">
            <Link href={`/u/${creator.username}`} className="truncate hover:underline">{creator.displayName}</Link>
            {showcase?.verified && <VerifiedBadge className="h-4 w-4" />}
            {creator.isPro && <ProMarker />}
          </h2>
          <p className="line-clamp-1 text-sm text-ax-silver">
            {creator.roles.length > 0 ? creator.roles.slice(0, 2).map((r) => ROLE_LABELS[r]).join(" • ") : `@${creator.username}`}
          </p>
          {creator.openToWork && <OpenToWorkBadge className="mt-1 self-start" />}
          {creator.location && (
            <p className="mt-0.5 line-clamp-1 text-sm text-ax-silver" data-testid="creator-location">
              <span aria-hidden>⌖ </span>
              {creator.location}
            </p>
          )}
          <p className="tabular mt-0.5 line-clamp-1 text-xs text-ax-silver">
            <span className="text-ax-white" data-testid="creator-project-count">{creator.projectCount}</span>{" "}
            {creator.projectCount === 1 ? "Project" : "Projects"}
            {showcase && (
              <>
                {" "}• {showcase.challengeEntries} Challenge Entries • {compactNumber(showcase.followers).toLowerCase()} Followers
              </>
            )}
          </p>
        </div>
        {creator.recentCoverUrls.length > 0 && (
          <ul className="mt-1 grid grid-cols-3 gap-1.5" aria-label="Recent projects">
            {creator.recentCoverUrls.slice(0, 3).map((url) => (
              <li key={url} className="flex items-center gap-1.5 rounded-md border border-ax-border bg-ax-black/40 p-1">
                <span className="relative h-6 w-6 shrink-0 overflow-hidden rounded">
                  <Image src={url} alt="" fill sizes="24px" className="object-cover" unoptimized={skipOptimizer(url)} />
                </span>
                <Wave />
              </li>
            ))}
          </ul>
        )}
        <div className="mt-auto grid grid-cols-2 gap-2 pt-2">
          <FollowButton className="py-1.5" />
          <Link
            href={`/u/${creator.username}`}
            tabIndex={-1}
            aria-hidden
            className="rounded-lg border border-ax-border py-1.5 text-center text-sm font-semibold hover:border-ax-silver"
          >
            View Profile
          </Link>
        </div>
      </div>
    </article>
  );
}
