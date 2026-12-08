"use client";

import Link from "next/link";
import { usePathname, useSearchParams } from "next/navigation";
import { authUrl } from "@/lib/auth/redirect";

/** Signed-out actions. "Sign In" returns to the current page; "Start Portfolio" lands on /publish. */
export function AuthLinks() {
  const pathname = usePathname();
  const search = useSearchParams().toString();
  const here = pathname === "/auth" ? "/" : `${pathname}${search ? `?${search}` : ""}`;
  return (
    <>
      <Link
        href={authUrl(here)}
        className="whitespace-nowrap rounded-full px-2 py-2 text-sm font-medium text-ax-silver hover:text-ax-white sm:px-3"
      >
        Sign In
      </Link>
      <Link
        href={authUrl("/publish", "signup")}
        className="whitespace-nowrap rounded-full bg-ax-signal px-3.5 py-2 text-sm font-semibold text-ax-white hover:bg-ax-signal/90"
      >
        Start Portfolio
      </Link>
    </>
  );
}

export function AuthLinksFallback() {
  return (
    <>
      <Link href="/auth?next=%2F" className="whitespace-nowrap rounded-full px-2 py-2 text-sm font-medium text-ax-silver hover:text-ax-white sm:px-3">
        Sign In
      </Link>
      <Link href="/auth?mode=signup&next=%2Fpublish" className="whitespace-nowrap rounded-full bg-ax-signal px-3.5 py-2 text-sm font-semibold text-ax-white hover:bg-ax-signal/90">
        Start Portfolio
      </Link>
    </>
  );
}
