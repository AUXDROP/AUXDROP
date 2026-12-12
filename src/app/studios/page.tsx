import Link from "next/link";
import type { Metadata } from "next";
import { pageMetadata } from "@/lib/seo/metadata";
import { listCreators } from "@/lib/creators/queries";
import { listPacks } from "@/lib/packs/queries";
import { parsePackFilters } from "@/lib/packs/filters";
import { CreatorCard } from "@/components/creators/CreatorCard";
import { PackCard } from "@/components/packs/PackCard";
import { getProCreatorIds } from "@/lib/creators/pro";
import { proFirst } from "@/lib/search/pro-boost";
import { ENGINE_LABELS, ENGINE_TARGETS, ROLE_LABELS, type CreatorRole } from "@/lib/types";

export const metadata: Metadata = pageMetadata({
  title: "For studios: hire game audio creators and find sound packs",
  description:
    "Find sound designers, game composers, foley artists, and audio implementers who are open to work, browse packs by creator-tested engine, and audition stems and scenes before you contact anyone.",
  path: "/studios",
});

const HIRE_ROLES: CreatorRole[] = ["sound_designer", "composer", "audio_implementer", "foley_artist", "dialogue_editor"];

/** /studios: the studio-side entry point (hire, find packs, audition, contact). */
export default async function StudiosPage() {
  const [creators, { packs: latestPacks }] = await Promise.all([
    listCreators({ sort: "projects", role: null, openToWork: true, location: "" }),
    listPacks(parsePackFilters({})),
  ]);
  // Creator Pro priority placement: Pro creators' packs first, newest first within each group.
  const pro = await getProCreatorIds(latestPacks.map((p) => p.creator.id));
  const packs = proFirst(latestPacks, (p) => pro.has(p.creator.id)).map((p) =>
    pro.has(p.creator.id) ? { ...p, creator: { ...p.creator, isPro: true } } : p,
  );
  const card = "flex flex-col gap-3 rounded-xl border border-ax-border bg-ax-dark p-5";

  return (
    <main className="mx-auto flex max-w-[1400px] flex-col gap-10 px-4 pb-32 pt-6 sm:px-6" data-testid="studios-page">
      <header className="max-w-3xl">
        <p className="text-xs font-bold uppercase tracking-wide text-ax-signal">For studios</p>
        <h1 className="font-display mt-1 text-3xl font-bold tracking-tight sm:text-4xl">Find audio for your game</h1>
        <p className="mt-2 text-sm text-ax-silver sm:text-base">
          Hear real work first: loop specs, formats, and tools on every project, stem mixers on layered music, and a scene preview on
          packs. Then contact the creator directly. AUXDROP takes no fee and stays out of your contract.
        </p>
      </header>

      <section aria-labelledby="hire-h" className="flex flex-col gap-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 id="hire-h" className="font-display text-xl font-semibold">Hire a creator</h2>
            <p className="text-sm text-ax-silver">Creators who marked themselves open to work. Contact them from their profile.</p>
          </div>
          <Link href="/creators?open=1" className="text-sm font-semibold text-ax-silver hover:text-ax-white">All open to work →</Link>
        </div>
        <nav aria-label="Hire by role" className="flex flex-wrap gap-2">
          {HIRE_ROLES.map((r) => (
            <Link key={r} href={`/creators?open=1&role=${r}`} className="rounded-full border border-ax-border px-3 py-1.5 text-sm text-ax-silver hover:border-ax-silver hover:text-ax-white">
              {ROLE_LABELS[r]}
            </Link>
          ))}
        </nav>
        {creators.length > 0 ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-[repeat(auto-fill,minmax(240px,1fr))]">
            {creators.slice(0, 8).map((c) => <CreatorCard key={c.id} creator={c} />)}
          </div>
        ) : (
          <p className="rounded-xl border border-dashed border-ax-border p-6 text-center text-sm text-ax-silver" data-testid="studios-no-creators">
            No creators are marked open to work yet. Check back soon, or browse all <Link href="/creators" className="text-ax-white underline">creators</Link>.
          </p>
        )}
      </section>

      <section aria-labelledby="packs-h" className="flex flex-col gap-4">
        <div className="flex flex-wrap items-end justify-between gap-3">
          <div>
            <h2 id="packs-h" className="font-display text-xl font-semibold">Find a pack</h2>
            <p className="text-sm text-ax-silver">Filter by the engine or middleware the creator tested the files in. Buy on their own store.</p>
          </div>
          <Link href="/packs" className="text-sm font-semibold text-ax-silver hover:text-ax-white">All packs →</Link>
        </div>
        <nav aria-label="Packs by engine" className="flex flex-wrap gap-2">
          {ENGINE_TARGETS.map((e) => (
            <Link key={e} href={`/packs?engine=${e}`} className="rounded-full border border-status-info/40 px-3 py-1.5 text-sm text-ax-silver hover:border-status-info hover:text-ax-white">
              Creator-tested in {ENGINE_LABELS[e]}
            </Link>
          ))}
        </nav>
        {packs.length > 0 ? (
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-[repeat(auto-fill,minmax(260px,1fr))]">
            {packs.slice(0, 4).map((p) => <PackCard key={p.id} pack={p} />)}
          </div>
        ) : (
          <p className="rounded-xl border border-dashed border-ax-border p-6 text-center text-sm text-ax-silver">No packs listed yet.</p>
        )}
      </section>

      <section aria-labelledby="how-h" className="flex flex-col gap-4">
        <h2 id="how-h" className="font-display text-xl font-semibold">How it works</h2>
        <ol className="grid gap-4 md:grid-cols-3">
          <li className={card}>
            <span className="tabular font-display text-2xl font-bold text-ax-signal">1</span>
            <p className="font-semibold">Audition in context</p>
            <p className="text-sm text-ax-silver">
              Solo and mute stems, drag the intensity slider like a game would, and loop a bed under one-shots in a pack&apos;s scene preview.
            </p>
          </li>
          <li className={card}>
            <span className="tabular font-display text-2xl font-bold text-ax-signal">2</span>
            <p className="font-semibold">Check the facts</p>
            <p className="text-sm text-ax-silver">
              Sample rate, bit depth, loop points, tools, and game credits are shown as described by the creator. Engine labels are the
              creator&apos;s own tests, with the version and date.
            </p>
          </li>
          <li className={card}>
            <span className="tabular font-display text-2xl font-bold text-ax-signal">3</span>
            <p className="font-semibold">Buy, or hire through Scout Desk</p>
            <p className="text-sm text-ax-silver">
              Buy packs on AUXDROP and download WAV folders or Unity, Unreal, Godot, FMOD, and Wwise layouts. For custom work, press{" "}
              <span className="text-ax-white">Hire for custom audio</span> on an open-to-work creator: send a brief, get a quote, pay by card
              on AUXDROP or directly, and track delivery in Scout Desk. Creators&apos; email addresses stay private.
            </p>
          </li>
        </ol>
      </section>

      <section aria-labelledby="studio-plan-h" className="flex flex-col gap-2 rounded-xl border border-ax-border bg-ax-dark p-5" data-testid="studios-plan">
        <h2 id="studio-plan-h" className="font-display text-xl font-semibold">Scouting a lot? AUXDROP Studio</h2>
        <p className="max-w-3xl text-sm text-ax-silver">
          Everything above comes with every account. AUXDROP Studio ($49 / month) adds a private shortlist with notes, saved creator and pack searches, more
          inquiries and commission requests per day, and a Studio marker on your messages.
        </p>
        <Link href="/account/studio" className="self-start text-sm font-semibold text-ax-white underline" data-testid="studios-plan-link">
          See AUXDROP Studio
        </Link>
      </section>
    </main>
  );
}
