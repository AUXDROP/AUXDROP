import Link from "next/link";
import { Suspense } from "react";
import { LogoMark } from "@/components/brand/Logo";
import { SearchField } from "./SearchField";
import { AuthLinks, AuthLinksFallback } from "./AuthLinks";
import { NavGlyph } from "./NavIcons";
import { TopTabs } from "./TopTabs";
import type { SessionUser } from "@/lib/types";

/** Top bar: global search plus Publish / account actions. Sections live in SideNav. */
export function TopNav({ user }: { user: SessionUser | null }) {
  return (
    <header className="sticky top-0 z-30 border-b border-ax-border bg-ax-black/90 backdrop-blur">
      <div className="mx-auto flex h-14 max-w-[1600px] items-center gap-3 px-4 sm:gap-4 sm:px-6 lg:h-16">
        <Link href="/" aria-label="AUXDROP home" className="flex items-center gap-2 text-ax-white lg:hidden">
          <LogoMark className="h-7 w-8" title="" />
          <span className="font-display hidden text-base font-bold tracking-[0.12em] sm:inline">AUXDROP</span>
        </Link>

        <TopTabs />

        <div className="hidden max-w-xl flex-1 md:block xl:ml-6">
          <Suspense fallback={null}>
            <SearchField id="nav-search" />
          </Suspense>
        </div>

        <div className="ml-auto flex items-center gap-1.5 sm:gap-2">
          <Link
            href="/search"
            aria-label="Search"
            data-testid="nav-search-link"
            className="grid h-9 w-9 place-items-center rounded-full text-ax-silver hover:bg-ax-dark hover:text-ax-white md:hidden"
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
                className="flex items-center gap-1.5 whitespace-nowrap rounded-lg bg-ax-signal px-3.5 py-2 text-sm font-semibold text-ax-white shadow-[0_0_20px_rgb(255_59_48/0.35)] hover:bg-ax-signal/90"
              >
                <NavGlyph icon="publish" className="h-4 w-4" />
                <span>
                  Publish<span className="hidden sm:inline"> Project</span>
                </span>
              </Link>
              <Link
                href="/account"
                aria-label="Account and notifications"
                className="hidden h-9 w-9 place-items-center rounded-full text-ax-silver hover:bg-ax-dark hover:text-ax-white sm:grid"
              >
                <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="1.7" className="h-5 w-5" aria-hidden>
                  <path d="M5 8a5 5 0 0110 0c0 4 1.5 5.5 1.5 5.5h-13S5 12 5 8z" strokeLinejoin="round" />
                  <path d="M8.5 16.5a1.7 1.7 0 003 0" strokeLinecap="round" />
                </svg>
              </Link>
              <Link
                href={`/u/${user.username}`}
                aria-label={`Your portfolio (@${user.username})`}
                title={`@${user.username}`}
                data-testid="nav-profile"
                className="font-display grid h-9 w-9 place-items-center rounded-full border border-ax-border bg-ax-dark text-sm font-semibold uppercase text-ax-white hover:border-ax-silver"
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
      </div>
    </header>
  );
}
