import Link from "next/link";
import { Suspense } from "react";
import clsx from "clsx";
import type { ExploreParams } from "@/lib/validation/project";
import { SORT_OPTIONS } from "@/lib/types";
import { SearchField } from "@/components/layout/SearchField";
import { CATEGORY_FILTERS, SORT_LABELS, exploreHref } from "./filter-links";

const pill = (active: boolean) =>
  clsx(
    "shrink-0 whitespace-nowrap rounded-full border px-3 py-1.5 text-sm font-medium transition-colors",
    active
      ? "border-ax-white bg-ax-white text-ax-black"
      : "border-ax-border text-ax-silver hover:border-ax-silver hover:text-ax-white",
  );

/** Sort + channel strip at the top of Explore (no hero above it). */
export function FilterBar({ params }: { params: ExploreParams }) {
  return (
    <div className="flex flex-col gap-3">
      <div className="md:hidden">
        <Suspense fallback={null}>
          <SearchField id="mobile-search" />
        </Suspense>
      </div>
      <nav aria-label="Explore filters" className="-mx-4 overflow-x-auto px-4 sm:mx-0 sm:px-0">
        <ul className="flex items-center gap-2">
          {SORT_OPTIONS.map((sort) => {
            const active = params.sort === sort;
            return (
              <li key={sort}>
                <Link
                  href={exploreHref(params, { sort })}
                  aria-current={active ? "page" : undefined}
                  className={pill(active)}
                  data-testid={`filter-sort-${sort}`}
                >
                  {SORT_LABELS[sort]}
                </Link>
              </li>
            );
          })}
          <li aria-hidden className="mx-1 h-5 w-px shrink-0 bg-ax-border" />
          {CATEGORY_FILTERS.map(({ key, label }) => {
            const active = params.category === key;
            return (
              <li key={key}>
                <Link
                  href={exploreHref(params, { category: active ? null : key })}
                  aria-current={active ? "page" : undefined}
                  className={pill(active)}
                  data-testid={`filter-category-${key}`}
                >
                  {label}
                </Link>
              </li>
            );
          })}
        </ul>
      </nav>
    </div>
  );
}
