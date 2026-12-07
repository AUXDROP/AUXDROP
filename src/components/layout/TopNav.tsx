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
      <nav aria-label="Primary" className="mx-auto flex max-w-[1600px] flex-wrap items-center gap-x-3 px-4 sm:h-14 sm:flex-nowrap sm:gap-6 sm:px-6">
        <Link href="/" className="flex h-12 items-center gap-2 text-ax-white sm:h-auto" aria-label="AUXDROP home">
          <LogoMark className="h-7 w-8" title="" />
          <span className="font-display hidden text-lg font-bold tracking-tight sm:inline">AUXDROP</span>
        </Link>

        <ul className="order-last -mx-2 flex w-full items-center gap-0.5 pb-1.5 sm:order-none sm:mx-0 sm:w-auto sm:gap-1 sm:pb-0">
          {visibleNavItems().map((item) => (
            <li key={item.href}>
              <Link
                href={item.href}
                className="whitespace-nowrap rounded-md px-2 py-1.5 text-sm font-medium text-ax-white hover:bg-ax-dark sm:px-3"
              >
                {item.label}
              </Link>
            </li>
          ))}
        </ul>

        <div className="ml-auto flex items-center gap-1 sm:gap-2">
          <div className="hidden w-56 md:block lg:w-80">
            <Suspense fallback={null}>
              <SearchField id="nav-search" />
            </Suspense>
          </div>
          <Link
            href="/search"
            aria-label="Search"
            data-testid="nav-search-link"
            className="grid h-8 w-8 place-items-center rounded-md text-ax-silver hover:bg-ax-dark hover:text-ax-white md:hidden"
          >
            <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" className="h-4 w-4" aria-hidden>
              <circle cx="9" cy="9" r="6" />
              <path d="m14 14 4 4" strokeLinecap="round" />
            </svg>
          </Link>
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
