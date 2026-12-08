"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import clsx from "clsx";
import { LogoMark } from "@/components/brand/Logo";
import { NavGlyph } from "./NavIcons";
import { INFO_LINKS, isActiveSection, visibleNavItems } from "./nav-config";

/**
 * Primary navigation. Desktop (lg+): fixed 240px left rail with the logo.
 * Smaller screens: fixed bottom tab bar (the logo moves to the top bar).
 */
export function SideNav({ signedIn }: { signedIn: boolean }) {
  const pathname = usePathname();
  const items = visibleNavItems();

  return (
    <nav
      aria-label="Primary"
      className="fixed inset-x-0 bottom-0 z-40 h-16 border-t border-ax-border bg-ax-surface/95 backdrop-blur lg:inset-y-0 lg:right-auto lg:h-auto lg:w-60 lg:border-r lg:border-t-0 lg:bg-ax-surface lg:px-3 lg:py-5"
    >
      <Link href="/" aria-label="AUXDROP home" className="mb-8 hidden items-center gap-2.5 px-3 text-ax-white lg:flex">
        <LogoMark className="h-8 w-9" title="" />
        <span className="font-display text-lg font-bold tracking-[0.12em]">AUXDROP</span>
      </Link>

      <ul className="flex h-full items-stretch justify-around lg:h-auto lg:flex-col lg:justify-start lg:gap-1">
        {items.map((item) => {
          const active = isActiveSection(item.href, pathname);
          return (
            <li key={item.href} className="flex-1 lg:flex-none">
              <Link
                href={item.href}
                aria-current={active ? "page" : undefined}
                data-testid={`nav-${item.icon}`}
                className={clsx(
                  "relative flex h-full flex-col items-center justify-center gap-0.5 text-[11px] font-medium transition-colors lg:h-auto lg:flex-row lg:justify-start lg:gap-3 lg:rounded-lg lg:px-3 lg:py-2.5 lg:text-sm",
                  active
                    ? "text-ax-white lg:bg-ax-signal/10 lg:text-[#ff6b63]"
                    : "text-ax-silver hover:text-ax-white lg:hover:bg-ax-dark",
                )}
              >
                {active && <span aria-hidden className="absolute inset-x-5 top-0 h-0.5 rounded-full bg-ax-signal lg:inset-x-auto lg:inset-y-2 lg:left-0 lg:h-auto lg:w-0.5" />}
                <NavGlyph icon={item.icon} className="h-5 w-5 shrink-0" />
                {item.label}
              </Link>
            </li>
          );
        })}
      </ul>

      <ul className="mt-6 hidden flex-col gap-1 border-t border-ax-border pt-4 lg:flex">
        {INFO_LINKS.map((l) => (
          <li key={l.href}>
            <Link
              href={l.href}
              aria-current={isActiveSection(l.href, pathname) ? "page" : undefined}
              className={clsx(
                "flex items-center gap-3 rounded-lg px-3 py-2 text-sm font-medium",
                isActiveSection(l.href, pathname) ? "bg-ax-dark text-ax-white" : "text-ax-silver hover:bg-ax-dark hover:text-ax-white",
              )}
            >
              <NavGlyph icon={l.icon} />
              {l.label}
            </Link>
          </li>
        ))}
      </ul>

      {signedIn && (
        <div className="mt-4 hidden border-t border-ax-border pt-4 lg:block">
          <p className="px-3 pb-2 text-xs font-medium text-ax-muted">Your space</p>
          <Link
            href="/account"
            aria-current={isActiveSection("/account", pathname) ? "page" : undefined}
            className={clsx(
              "flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm font-medium",
              isActiveSection("/account", pathname) ? "bg-ax-dark text-ax-white" : "text-ax-silver hover:bg-ax-dark hover:text-ax-white",
            )}
          >
            <NavGlyph icon="account" />
            Account
          </Link>
        </div>
      )}
    </nav>
  );
}
