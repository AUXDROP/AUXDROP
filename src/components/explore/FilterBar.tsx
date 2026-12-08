import Link from "next/link";
import clsx from "clsx";
import type { ExploreParams } from "@/lib/validation/project";
import { SORT_OPTIONS } from "@/lib/types";
import { CATEGORY_FILTERS, SORT_LABELS, exploreHref } from "./filter-links";

const tab = (active: boolean) =>
  clsx(
    "relative block shrink-0 whitespace-nowrap px-1 pb-2.5 pt-1 text-sm font-medium transition-colors",
    active ? "text-ax-white after:absolute after:inset-x-0 after:-bottom-px after:h-0.5 after:rounded-full after:bg-ax-signal" : "text-ax-silver hover:text-ax-white",
  );

const sortPill = (active: boolean) =>
  clsx(
    "block whitespace-nowrap rounded-full px-3 py-1.5 text-xs font-semibold transition-colors",
    active ? "bg-ax-white text-ax-black" : "text-ax-silver hover:text-ax-white",
  );

/** Category tabs + sort switch above the project grid (Explore and /projects). */
export function FilterBar({ params, basePath = "/" }: { params: ExploreParams; basePath?: string }) {
  return (
    <nav aria-label="Explore filters" className="flex flex-col-reverse gap-2 border-b border-ax-border sm:flex-row sm:items-end sm:gap-4">
      <ul className="-mx-4 -mb-px flex min-w-0 flex-1 items-end gap-5 overflow-x-auto px-4 [scrollbar-width:none] sm:mx-0 sm:px-0">
        <li>
          <Link
            href={exploreHref(params, { category: null }, basePath)}
            aria-current={!params.category ? "page" : undefined}
            className={tab(!params.category)}
            data-testid="filter-category-all"
          >
            All Projects
          </Link>
        </li>
        {CATEGORY_FILTERS.map(({ key, label }) => {
          const active = params.category === key;
          return (
            <li key={key}>
              <Link
                href={exploreHref(params, { category: active ? null : key }, basePath)}
                aria-current={active ? "page" : undefined}
                className={tab(active)}
                data-testid={`filter-category-${key}`}
              >
                {label}
              </Link>
            </li>
          );
        })}
      </ul>
      <ul aria-label="Sort" className="flex shrink-0 items-center gap-0.5 self-start rounded-full border border-ax-border bg-ax-dark p-0.5 sm:mb-2 sm:ml-auto sm:self-auto">
        {SORT_OPTIONS.map((sort) => {
          const active = params.sort === sort;
          return (
            <li key={sort}>
              <Link
                href={exploreHref(params, { sort }, basePath)}
                aria-current={active ? "page" : undefined}
                className={sortPill(active)}
                data-testid={`filter-sort-${sort}`}
              >
                {SORT_LABELS[sort]}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
