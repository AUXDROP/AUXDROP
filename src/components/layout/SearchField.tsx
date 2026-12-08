"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";

/** Global search box: fuzzy search across projects and creators on /search. */
export function SearchField({ id }: { id: string }) {
  const router = useRouter();
  const params = useSearchParams();
  const current = params.get("q") ?? "";
  const [value, setValue] = useState(current);

  useEffect(() => setValue(current), [current]);

  return (
    <form
      className="relative"
      role="search"
      action="/search"
      onSubmit={(e) => {
        e.preventDefault();
        const q = value.trim();
        router.push(q ? `/search?${new URLSearchParams({ q })}` : "/search");
      }}
    >
      <label htmlFor={id} className="sr-only">
        Search projects and creators
      </label>
      <svg viewBox="0 0 20 20" fill="none" stroke="currentColor" strokeWidth="2" className="pointer-events-none absolute left-3.5 top-1/2 h-4 w-4 -translate-y-1/2 text-ax-muted" aria-hidden>
        <circle cx="9" cy="9" r="6" />
        <path d="m14 14 4 4" strokeLinecap="round" />
      </svg>
      <input
        id={id}
        type="search"
        name="q"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder="Search projects, creators, or tags"
        maxLength={80}
        autoComplete="off"
        className="h-10 w-full rounded-full border border-ax-border bg-ax-dark pl-10 pr-4 text-sm text-ax-white placeholder:text-ax-muted focus:border-ax-silver focus:outline-none"
      />
    </form>
  );
}
