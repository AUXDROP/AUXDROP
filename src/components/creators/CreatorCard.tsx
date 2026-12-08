import Image from "next/image";
import Link from "next/link";
import type { CreatorDirectoryEntry } from "@/lib/types";
import { ROLE_LABELS } from "@/lib/types";
import { Avatar } from "@/components/profile/Avatar";
import { skipOptimizer } from "@/components/projects/ProjectCard";

export function CreatorCard({ creator }: { creator: CreatorDirectoryEntry }) {
  return (
    <article data-testid="creator-card" data-username={creator.username} className="flex flex-col overflow-hidden rounded-xl border border-ax-border bg-ax-dark transition-colors hover:border-ax-muted/60">
      <div className="relative grid h-24 grid-cols-3 gap-px bg-ax-border">
        {creator.bannerUrl ? (
          <Image src={creator.bannerUrl} alt="" fill sizes="(min-width: 1024px) 25vw, 50vw" className="object-cover" unoptimized={skipOptimizer(creator.bannerUrl)} />
        ) : creator.recentCoverUrls.length > 0 ? (
          [0, 1, 2].map((i) => {
            const url = creator.recentCoverUrls[i];
            return (
              <div key={i} className="relative bg-ax-black">
                {url && <Image src={url} alt="" fill sizes="120px" className="object-cover opacity-80" unoptimized={skipOptimizer(url)} />}
              </div>
            );
          })
        ) : (
          <div className="col-span-3 bg-gradient-to-r from-ax-dark via-ax-black to-ax-dark" />
        )}
      </div>
      <div className="-mt-8 flex flex-1 flex-col gap-2 p-4 pt-0">
        <Avatar url={creator.avatarUrl} name={creator.displayName} size={56} className="relative border-2 border-ax-dark" />
        <div className="min-w-0">
          <h2 className="font-display line-clamp-1 text-base font-semibold">
            <Link href={`/u/${creator.username}`} className="hover:underline">{creator.displayName}</Link>
          </h2>
          <p className="line-clamp-1 text-sm text-ax-silver">
            @{creator.username}
            {creator.location && <span data-testid="creator-location"> · {creator.location}</span>}
          </p>
        </div>
        {creator.roles.length > 0 && (
          <ul className="flex flex-wrap gap-1.5" aria-label="Roles">
            {creator.roles.slice(0, 3).map((r) => (
              <li key={r} className="rounded-full border border-ax-border px-2 py-0.5 text-[11px] text-ax-silver">{ROLE_LABELS[r]}</li>
            ))}
          </ul>
        )}
        {creator.bio && <p className="line-clamp-2 text-sm text-ax-muted">{creator.bio}</p>}
        <div className="mt-auto flex items-center justify-between gap-2 pt-1">
          <p className="text-xs text-ax-muted">
            <span className="tabular text-ax-white" data-testid="creator-project-count">{creator.projectCount}</span>{" "}
            {creator.projectCount === 1 ? "project" : "projects"}
          </p>
          <Link
            href={`/u/${creator.username}`}
            tabIndex={-1}
            aria-hidden
            className="rounded-full border border-ax-border px-3 py-1 text-xs font-semibold hover:border-ax-silver"
          >
            View profile
          </Link>
        </div>
      </div>
    </article>
  );
}
