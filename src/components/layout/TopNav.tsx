import Link from "next/link";
import { Suspense } from "react";
import { LogoMark } from "@/components/brand/Logo";
import { SearchField } from "./SearchField";
import { visibleNavItems } from "./nav-config";

export function TopNav() {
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
          <Link
            href="/auth?next=/"
            className="whitespace-nowrap rounded-md px-2 py-1.5 text-sm font-medium text-ax-silver hover:text-ax-white sm:px-3"
          >
            Sign In
          </Link>
          <Link
            href="/auth?mode=signup&next=/publish"
            className="whitespace-nowrap rounded-md bg-ax-signal px-3 py-1.5 text-sm font-semibold text-ax-white hover:bg-ax-signal/90"
          >
            Start Portfolio
          </Link>
        </div>
      </nav>
    </header>
  );
}
