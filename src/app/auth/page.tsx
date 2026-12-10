import Link from "next/link";
import { redirect } from "next/navigation";
import type { Metadata } from "next";
import { LogoMark } from "@/components/brand/Logo";
import { AuthForm } from "@/components/auth/AuthForm";
import { getBackendMode } from "@/lib/backend";
import { getCurrentUser } from "@/lib/auth/session";
import { safeNext } from "@/lib/auth/redirect";

export const metadata: Metadata = { title: "Sign in", robots: { index: false } };

type SearchParams = Promise<Record<string, string | string[] | undefined>>;

/** Focused sign-in / sign-up. Sends the user back to ?next= (same-site paths only). */
export default async function AuthPage({ searchParams }: { searchParams: SearchParams }) {
  const sp = await searchParams;
  const next = safeNext(typeof sp.next === "string" ? sp.next : "/");
  const mode = sp.mode === "signup" ? "signup" : "signin";

  if (await getCurrentUser()) redirect(next);

  const backend = getBackendMode();
  const heading = mode === "signup" ? "Start your portfolio" : "Welcome back";

  return (
    <main className="mx-auto my-6 flex min-h-[70dvh] w-full max-w-md flex-col justify-center gap-6 px-6 py-10 sm:my-10 sm:rounded-2xl sm:border sm:border-ax-border sm:bg-ax-surface sm:px-10">
      <div className="flex flex-col items-center gap-3 text-center">
        <LogoMark className="h-12 w-14" />
        <h1 className="font-display text-2xl font-bold">{heading}</h1>
        <p className="text-sm text-ax-silver">
          {mode === "signup"
            ? "Create your AUXDROP account to publish projects and build your game audio portfolio."
            : "Sign in to publish projects, enter challenges, and manage your portfolio."}
          {next !== "/" && <> You&apos;ll go straight back to where you were.</>}
        </p>
      </div>

      {sp.error === "link" && (
        <p role="alert" className="rounded-md border border-status-warning/40 bg-status-warning/10 px-3 py-2 text-sm text-status-warning">
          That link has expired or was already used. Sign in, or create your account again.
        </p>
      )}

      {backend === "none" ? (
        <div className="rounded-lg border border-ax-border bg-ax-dark p-6 text-center" data-testid="auth-unavailable">
          <p className="text-sm text-ax-silver">
            Accounts aren&apos;t connected on this deployment yet. Explore what creators are making in the meantime.
          </p>
          <Link href="/" className="mt-4 inline-block rounded-md bg-ax-signal px-4 py-2 text-sm font-semibold hover:bg-ax-signal/90">
            Back to Explore
          </Link>
        </div>
      ) : (
        <AuthForm key={mode} mode={mode} next={next} />
      )}

      {backend === "local" && (
        <p className="text-center text-xs text-ax-muted" data-testid="local-demo-note">
          Local demo mode: accounts and uploads live in server memory until restart.
        </p>
      )}
    </main>
  );
}
