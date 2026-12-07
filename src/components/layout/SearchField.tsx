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
      <input
        id={id}
        type="search"
        name="q"
        value={value}
        onChange={(e) => setValue(e.target.value)}
        placeholder="Search projects, creators, genres"
        maxLength={80}
        autoComplete="off"
        className="h-9 w-full rounded-md border border-ax-border bg-ax-dark px-3 text-sm text-ax-white placeholder:text-ax-muted focus:border-ax-silver focus:outline-none"
      />
    </form>
  );
}
