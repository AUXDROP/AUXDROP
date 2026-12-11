import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { getCurrentUser } from "@/lib/auth/session";
import { authUrl } from "@/lib/auth/redirect";
import { getCreatorPortfolio } from "@/lib/projects/queries";
import { EMPTY_PACK, PackForm } from "@/components/packs/PackForm";

export const metadata: Metadata = { title: "List a pack", robots: { index: false } };

export default async function NewPackPage() {
  const user = await getCurrentUser();
  if (!user) redirect(authUrl("/packs/new"));
  const portfolio = await getCreatorPortfolio(user.username);
  const projects = (portfolio?.projects ?? []).map((p) => ({
    id: p.id,
    title: p.title,
    category: p.category,
    coverImageUrl: p.coverImageUrl,
    stemCount: p.stemCount,
  }));
  return (
    <main className="mx-auto w-full max-w-4xl px-4 pb-32 pt-8 sm:px-6">
      <header className="mb-6">
        <h1 className="font-display text-3xl font-bold tracking-tight">List a pack</h1>
        <p className="mt-1 text-sm text-ax-silver">
          Show a pack you sell or give away on your own store. Previews come from your portfolio; the &ldquo;Get this pack&rdquo; button
          sends people to your store. AUXDROP doesn&apos;t host the files or take a cut.
        </p>
      </header>
      <PackForm projects={projects} initial={EMPTY_PACK} />
    </main>
  );
}
