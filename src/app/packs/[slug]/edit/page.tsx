import { notFound, redirect } from "next/navigation";
import type { Metadata } from "next";
import { getCurrentUser } from "@/lib/auth/session";
import { authUrl } from "@/lib/auth/redirect";
import { getCreatorPortfolio } from "@/lib/projects/queries";
import { getOwnPack } from "@/lib/packs/queries";
import { PackForm, type PackFormValues } from "@/components/packs/PackForm";

export const metadata: Metadata = { title: "Edit pack", robots: { index: false } };

type Params = Promise<{ slug: string }>;

export default async function EditPackPage({ params }: { params: Params }) {
  const { slug } = await params;
  const user = await getCurrentUser();
  if (!user) redirect(authUrl(`/packs/${slug}/edit`));
  const [pack, portfolio] = await Promise.all([getOwnPack(user.id, slug), getCreatorPortfolio(user.username)]);
  if (!pack) notFound();
  const projects = (portfolio?.projects ?? []).map((p) => ({
    id: p.id,
    title: p.title,
    category: p.category,
    coverImageUrl: p.coverImageUrl,
    stemCount: p.stemCount,
  }));
  const initial: PackFormValues = {
    id: pack.id,
    title: pack.title,
    summary: pack.summary,
    description: pack.description,
    category: pack.category,
    storeUrl: pack.storeUrl ?? "",
    priceLabel: pack.priceLabel ?? "",
    licenseType: pack.licenseType,
    licenseNotes: pack.licenseNotes,
    aiDisclosure: pack.aiDisclosure,
    fileCount: pack.fileCount ? String(pack.fileCount) : "",
    fileFormats: pack.fileFormats,
    sampleRateHz: pack.sampleRateHz ? String(pack.sampleRateHz) : "",
    bitDepth: pack.bitDepth ? String(pack.bitDepth) : "",
    loopable: pack.loopable === null ? "" : pack.loopable ? "yes" : "no",
    ucsNamed: pack.ucsNamed,
    itemIds: pack.itemIds.filter((id) => projects.some((p) => p.id === id)),
    deliverables: pack.deliverables.map((d) => ({
      target: d.target,
      engineVersion: d.engineVersion,
      includes: d.includes,
      testedOn: d.testedOn,
      attested: true,
    })),
  };
  return (
    <main className="mx-auto w-full max-w-4xl px-4 pb-32 pt-8 sm:px-6">
      <header className="mb-6">
        <h1 className="font-display text-3xl font-bold tracking-tight">Edit pack</h1>
        <p className="mt-1 text-sm text-ax-silver">Changes show on the pack page right away. Update an engine label if you retest in a newer version.</p>
      </header>
      <PackForm projects={projects} initial={initial} />
    </main>
  );
}
