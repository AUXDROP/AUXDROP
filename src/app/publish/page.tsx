import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { PublishForm } from "@/components/publish/PublishForm";
import { getCurrentUser } from "@/lib/auth/session";
import { authUrl } from "@/lib/auth/redirect";
import { getBackendMode } from "@/lib/backend";

export const metadata: Metadata = { title: "Publish a project", robots: { index: false } };

export default async function PublishPage() {
  const user = await getCurrentUser();
  if (!user) redirect(authUrl("/publish"));

  return (
    <main className="mx-auto w-full max-w-6xl px-4 pb-32 pt-8 sm:px-6">
      <header className="mb-8">
        <h1 className="font-display text-3xl font-bold tracking-tight">Publish a project</h1>
        <p className="mt-1 text-sm text-ax-silver">
          Add a complete piece of work to <span className="text-ax-white">@{user.username}</span>&apos;s portfolio. MP3, WAV, or FLAC
          up to 25 MB and 10 minutes; artwork JPEG, PNG, or WebP up to 5 MB.
        </p>
      </header>
      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_280px]">
        <div className="min-w-0">
          <PublishForm backend={getBackendMode()} />
        </div>
        <aside aria-labelledby="publish-checklist" className="h-fit rounded-xl border border-ax-border bg-ax-surface p-5 lg:sticky lg:top-24">
          <h2 id="publish-checklist" className="font-display text-base font-semibold">Before you publish</h2>
          <ul className="mt-3 flex flex-col gap-2.5 text-sm text-ax-silver">
            {[
              "You own the work or have permission to share it.",
              "Collaborators are credited with their roles.",
              "The AI disclosure matches how the track was made.",
              "A short description explains the idea and your contribution.",
            ].map((t) => (
              <li key={t} className="flex gap-2">
                <span aria-hidden className="text-status-success">✓</span>
                {t}
              </li>
            ))}
          </ul>
          <p className="mt-4 text-xs text-ax-muted">Only publish work you have the rights to share. Reports of copyright issues are reviewed by moderators.</p>
        </aside>
      </div>
    </main>
  );
}
