"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import clsx from "clsx";

const TABS = [
  { href: "/admin", label: "Reports" },
  { href: "/admin/challenges", label: "Challenges" },
  { href: "/admin/leads", label: "Leads" },
  { href: "/admin/storage", label: "Storage" },
];

export function AdminTabs() {
  const pathname = usePathname();
  return (
    <nav aria-label="Admin sections" className="mb-5 flex gap-1.5">
      {TABS.map((t) => {
        const active = t.href === "/admin" ? pathname === "/admin" : pathname.startsWith(t.href);
        return (
          <Link
            key={t.href}
            href={t.href}
            aria-current={active ? "page" : undefined}
            className={clsx(
              "rounded-full border px-3 py-1 text-sm font-semibold",
              active ? "border-ax-white bg-ax-white text-ax-black" : "border-ax-border text-ax-silver hover:text-ax-white",
            )}
          >
            {t.label}
          </Link>
        );
      })}
    </nav>
  );
}
