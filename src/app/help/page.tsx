import Link from "next/link";
import { pageMetadata } from "@/lib/seo/metadata";
import type { Metadata } from "next";
import { MAX_AUDIO_BYTES, MAX_AUDIO_SECONDS, MAX_IMAGE_BYTES } from "@/lib/validation/audio";

export const metadata: Metadata = pageMetadata({
  title: "Help",
  description: "How publishing, upload limits, game audio briefs, reporting, and your account work on AUXDROP.",
  path: "/help",
});

const mb = (bytes: number) => `${Math.round(bytes / (1024 * 1024))} MB`;

const TOPICS: { id: string; q: string; a: React.ReactNode }[] = [
  {
    id: "publish",
    q: "What can I upload?",
    a: (
      <>
        Audio in MP3, WAV, or FLAC, up to {mb(MAX_AUDIO_BYTES)} and {MAX_AUDIO_SECONDS / 60} minutes per file. Cover artwork in
        JPEG, PNG, or WebP, up to {mb(MAX_IMAGE_BYTES)}. You can add a second and third version for an A/B comparison
        (for example, before and after a mix). Files are checked on the server, so a renamed file or an over-length track is
        rejected with a message.
      </>
    ),
  },
  {
    id: "ai",
    q: "What is the AI disclosure?",
    a: (
      <>
        Every project and challenge entry is labeled Human-Performed, AI-Assisted, or AI-Generated, so listeners know how it was
        made. Pick the one that honestly describes your work.
      </>
    ),
  },
  {
    id: "challenges",
    q: "How do challenges work?",
    a: (
      <>
        Challenges are free. While a challenge is open you can submit one audio entry. When the challenge allows it, you can add
        your entry to your portfolio as a project, and it keeps the same audio file. See{" "}
        <Link href="/challenges" className="font-semibold text-ax-white hover:underline">Challenges</Link>.
      </>
    ),
  },
  {
    id: "profile",
    q: "How do I edit my profile?",
    a: (
      <>
        Open <Link href="/account/profile" className="font-semibold text-ax-white hover:underline">Account → Edit profile</Link> to
        set your avatar, banner, roles, bio, location, and links. Your username can&apos;t be changed.
      </>
    ),
  },
  {
    id: "report",
    q: "How do I report something?",
    a: (
      <>
        Use the Report button on a project, profile, or challenge entry. You can report copyright problems, a voice or likeness
        used without consent, spam, misleading AI labels, or something else. Moderators review every report.
      </>
    ),
  },
  {
    id: "data",
    q: "Can I download or delete my data?",
    a: (
      <>
        Yes. On <Link href="/account" className="font-semibold text-ax-white hover:underline">Account</Link>, Download my data
        gives you a JSON file of everything tied to your account, and Delete my account removes your profile, projects, uploads,
        and entries.
      </>
    ),
  },
];

export default function HelpPage() {
  return (
    <main className="mx-auto flex w-full max-w-3xl flex-col gap-6 px-4 pb-32 pt-8 sm:px-6">
      <header>
        <h1 className="font-display text-3xl font-bold tracking-tight">Help</h1>
        <p className="mt-1 text-sm text-ax-silver">Answers about publishing, challenges, and your account.</p>
      </header>
      <ul className="flex flex-col gap-3" data-testid="help-topics">
        {TOPICS.map((t) => (
          <li key={t.id} id={t.id} className="rounded-xl border border-ax-border bg-ax-dark p-5">
            <h2 className="font-display text-lg font-semibold">{t.q}</h2>
            <p className="mt-1.5 text-sm leading-relaxed text-ax-silver">{t.a}</p>
          </li>
        ))}
      </ul>
    </main>
  );
}
