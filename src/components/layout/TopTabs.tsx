"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import clsx from "clsx";
import { NAV_ITEMS, isActiveSection } from "./nav-config";

/** Section tabs in the top bar on wide screens (mirrors the left rail, as in the mockups). */
export function TopTabs() {
  const pathname = usePathname() ?? "/";
  return (
    <nav aria-label="Sections" className="hidden h-full items-stretch gap-7 xl:flex">
      {NAV_ITEMS.map((item) => {
        const active = isActiveSection(item.href, pathname);
        return (
          <Link
            key={item.href}
            href={item.href}
            className={clsx(
              "relative flex items-center text-[15px] font-medium transition-colors",
              active ? "text-ax-white after:absolute after:inset-x-0 after:bottom-0 after:h-0.5 after:rounded-full after:bg-ax-signal" : "text-ax-silver hover:text-ax-white",
            )}
          >
            {item.label}
          </Link>
        );
      })}
    </nav>
  );
}
