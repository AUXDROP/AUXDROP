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
    <main className="mx-auto w-full max-w-3xl px-4 pb-32 pt-8 sm:px-6">
      <header className="mb-8">
        <h1 className="font-display text-3xl font-bold tracking-tight">Publish a project</h1>
        <p className="mt-1 text-sm text-ax-silver">
          Add it to <span className="text-ax-white">@{user.username}</span>&apos;s portfolio. MP3, WAV, or FLAC up to 25 MB and 10
          minutes; artwork JPEG, PNG, or WebP up to 5 MB.
        </p>
      </header>
      <PublishForm backend={getBackendMode()} />
    </main>
  );
}
