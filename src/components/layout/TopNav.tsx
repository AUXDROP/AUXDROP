import Link from "next/link";
import { Suspense } from "react";
import { LogoMark } from "@/components/brand/Logo";
import { SearchField } from "./SearchField";
import { visibleNavItems } from "./nav-config";
import { AuthLinks, AuthLinksFallback } from "./AuthLinks";
import { getCurrentUser } from "@/lib/auth/session";

export async function TopNav() {
  const user = await getCurrentUser();
  return (
    <header className="sticky top-0 z-40 border-b border-ax-border bg-ax-black/90 backdrop-blur">
      <nav aria-label="Primary" className="mx-auto flex h-14 max-w-[1600px] items-center gap-3 px-4 sm:gap-6 sm:px-6">
        <Link href="/" className="flex items-center gap-2 text-ax-white" aria-label="AUXDROP home">
          <LogoMark className="h-7 w-8" title="" />
          <span className="font-display hidden text-lg font-bold tracking-tight sm:inline">AUXDROP</span>
        </Link>

        <ul className="flex items-center gap-1">
          {visibleNavItems().map((item) => (
            <li key={item.href}>
              <Link
                href={item.href}
                className="rounded-md px-3 py-1.5 text-sm font-medium text-ax-white hover:bg-ax-dark"
              >
                {item.label}
              </Link>
            </li>
          ))}
        </ul>

        <div className="ml-auto flex items-center gap-1 sm:gap-2">
          <div className="hidden w-64 md:block lg:w-80">
            <Suspense fallback={null}>
              <SearchField id="nav-search" />
            </Suspense>
          </div>
          {user ? (
            <>
              <Link
                href="/publish"
                data-testid="nav-publish"
                className="whitespace-nowrap rounded-md bg-ax-signal px-3 py-1.5 text-sm font-semibold text-ax-white hover:bg-ax-signal/90"
              >
                Publish
              </Link>
              <Link
                href={`/u/${user.username}`}
                aria-label={`Your portfolio (@${user.username})`}
                title={`@${user.username}`}
                data-testid="nav-profile"
                className="font-display grid h-8 w-8 place-items-center rounded-full border border-ax-border bg-ax-dark text-sm font-semibold uppercase text-ax-white hover:border-ax-silver"
              >
                {(user.displayName || user.username).slice(0, 1)}
              </Link>
            </>
          ) : (
            <Suspense fallback={<AuthLinksFallback />}>
              <AuthLinks />
            </Suspense>
          )}
        </div>
      </nav>
    </header>
  );
}
