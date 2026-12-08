import Link from "next/link";
import { pageMetadata } from "@/lib/seo/metadata";
import type { Metadata } from "next";

export const metadata: Metadata = pageMetadata({
  title: "About",
  description:
    "AUXDROP is a portfolio and discovery home for independent music creators: publish your work, build a permanent body of work, get discovered, and enter free creative challenges.",
  path: "/about",
});

const PILLARS = [
  { title: "Create", body: "Publish complete projects: audio, cover art, production notes, DAW and gear details, credits, and links." },
  { title: "Showcase", body: "Build a permanent body of work on a profile you can share anywhere." },
  { title: "Discover", body: "Browse by category, tag, and role, or search for creators and projects." },
  { title: "Connect", body: "Credit collaborators and link to where your music lives, so people can find you." },
];

export default function AboutPage() {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-8 px-4 pb-32 pt-8 sm:px-6">
      <header>
        <h1 className="font-display text-3xl font-bold tracking-tight">
          A home for music <span className="text-ax-signal">creators.</span>
        </h1>
        <p className="mt-3 text-base leading-relaxed text-ax-silver">
          AUXDROP is a portfolio and discovery platform for independent music creators. It starts with producers and
          beatmakers and is growing to include mixing and mastering engineers, sound designers, film and game composers,
          session musicians, vocalists, and songwriters.
        </p>
      </header>

      <ul className="grid gap-3 sm:grid-cols-2">
        {PILLARS.map((p) => (
          <li key={p.title} className="rounded-xl border border-ax-border bg-ax-dark p-5">
            <h2 className="font-display text-lg font-semibold">{p.title}</h2>
            <p className="mt-1 text-sm text-ax-silver">{p.body}</p>
          </li>
        ))}
      </ul>

      <section aria-labelledby="free-h" className="rounded-xl border border-ax-border bg-ax-surface p-5">
        <h2 id="free-h" className="font-display text-lg font-semibold">Free to join, free challenges</h2>
        <p className="mt-2 text-sm leading-relaxed text-ax-silver">
          Creator accounts are free. Creative challenges are free to enter and exist to help you make new work. Eligible
          entries can join your permanent portfolio instead of disappearing when the challenge ends. There are no entry
          fees, cash prizes, or rankings.
        </p>
        <p className="mt-2 text-sm leading-relaxed text-ax-silver">
          AUXDROP doesn&apos;t sell music or take payments. Link your projects to your own store, streaming, or release pages.
        </p>
      </section>

      <div className="flex flex-wrap gap-2">
        <Link href="/" className="rounded-full bg-ax-signal px-4 py-2 text-sm font-semibold hover:bg-ax-signal/90">
          Explore projects
        </Link>
        <Link href="/help" className="rounded-full border border-ax-border px-4 py-2 text-sm font-semibold hover:border-ax-silver">
          Help
        </Link>
      </div>
    </main>
  );
}
