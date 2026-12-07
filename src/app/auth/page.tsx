import Link from "next/link";
import type { Metadata } from "next";
import { LogoMark } from "@/components/brand/Logo";

export const metadata: Metadata = { title: "Sign in", robots: { index: false } };

/**
 * Placeholder for the focused auth flow (Slice 2: Supabase Auth with ?next=
 * redirect back to the starting page). Kept so nav actions don't 404.
 */
export default async function AuthPage({
  searchParams,
}: {
  searchParams: Promise<Record<string, string | string[] | undefined>>;
}) {
  const sp = await searchParams;
  const rawNext = typeof sp.next === "string" ? sp.next : "/";
  // Only allow same-site relative redirects.
  const next = rawNext.startsWith("/") && !rawNext.startsWith("//") ? rawNext : "/";

  return (
    <main className="mx-auto flex min-h-[70dvh] max-w-sm flex-col items-center justify-center gap-4 px-6 text-center">
      <LogoMark className="h-12 w-14" />
      <h1 className="font-display text-2xl font-bold">Accounts are coming soon</h1>
      <p className="text-sm text-ax-silver">
        Sign in and portfolio publishing arrive in the next build. Until then, explore what creators are making.
      </p>
      <Link href={next} className="rounded-md bg-ax-signal px-4 py-2 text-sm font-semibold hover:bg-ax-signal/90">
        Back to Explore
      </Link>
    </main>
  );
}
