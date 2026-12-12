import type { Metadata } from "next";
import Link from "next/link";
import { EnginePackager } from "@/components/packager/EnginePackager";
import { JsonLd } from "@/components/seo/JsonLd";
import { getSiteUrl } from "@/lib/env";
import { pageMetadata } from "@/lib/seo/metadata";
import { breadcrumbJsonLd } from "@/lib/seo/structured-data";
import { PACKAGER_PATH } from "@/lib/packager/packager";
import { PACKAGER_FAQ, packagerJsonLd } from "@/lib/packager/seo";

export const metadata: Metadata = {
  ...pageMetadata({
    title: "Free game audio packager: WAVs to Unity, Unreal, Godot, FMOD, and Wwise layouts",
    description:
      "Drop a folder of WAV sound effects and download Unity, Unreal, Godot, FMOD, and Wwise folder layouts with UCS names, loop points, and import helpers. Free, no account, files never leave your browser.",
    path: PACKAGER_PATH,
  }),
  keywords: ["game audio packager", "UCS renamer", "Unity audio import settings", "Unreal sound import script", "Godot wav loop import", "FMOD import script", "Wwise tab delimited import", "sound pack tool"],
};

export default function EnginePackagerPage() {
  return (
    <main className="mx-auto flex w-full max-w-5xl flex-col gap-8 px-4 pb-32 pt-8 sm:px-6">
      <JsonLd data={[...packagerJsonLd(), breadcrumbJsonLd([{ name: "Engine Packager", path: PACKAGER_PATH }])]} />
      <header className="flex flex-col gap-2">
        <p className="text-xs font-semibold uppercase tracking-wider text-ax-signal">Free tool</p>
        <h1 className="font-display text-3xl font-bold tracking-tight">Engine Packager</h1>
        <p className="max-w-3xl text-base text-ax-silver">
          Turn a folder of WAVs into Unity, Unreal, Godot, FMOD, and Wwise layouts with UCS names, loop points from your files, and
          import helpers. It runs in your browser: no account, no upload, no watermark.
        </p>
      </header>

      <EnginePackager siteUrl={getSiteUrl()} />

      <section aria-labelledby="faq-h" className="flex flex-col gap-3 border-t border-ax-border pt-6">
        <h2 id="faq-h" className="font-display text-xl font-semibold">Questions</h2>
        <dl className="grid gap-4 sm:grid-cols-2">
          {PACKAGER_FAQ.map((f) => (
            <div key={f.q} className="rounded-xl border border-ax-border bg-ax-dark p-4">
              <dt className="font-medium">{f.q}</dt>
              <dd className="mt-1 text-sm text-ax-silver">{f.a}</dd>
            </div>
          ))}
        </dl>
        <p className="text-sm text-ax-silver">
          Already selling elsewhere? <Link href="/packs" className="underline">Browse packs</Link> or{" "}
          <Link href="/studios" className="underline">see how studios hire on AUXDROP</Link>.
        </p>
      </section>
    </main>
  );
}
