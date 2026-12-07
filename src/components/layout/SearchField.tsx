"use client";

import { useRouter, useSearchParams } from "next/navigation";
import { useEffect, useState } from "react";

/** Search box that updates Explore's ?q= while keeping sort/category. */
export function SearchField({ id }: { id: string }) {
  const router = useRouter();
  const params = useSearchParams();
  const current = params.get("q") ?? "";
  const [value, setValue] = useState(current);

  useEffect(() => setValue(current), [current]);

  return (
    <form
      role="search"
      onSubmit={(e) => {
        e.preventDefault();
        const next = new URLSearchParams(params.toString());
        const q = value.trim();
        if (q) next.set("q", q);
        else next.delete("q");
        const qs = next.toString();
        router.push(qs ? `/?${qs}` : "/");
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
        className="h-9 w-full rounded-md border border-ax-border bg-ax-dark px-3 text-sm text-ax-white placeholder:text-ax-muted focus:border-ax-silver focus:outline-none"
      />
    </form>
  );
}
