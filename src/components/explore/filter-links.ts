import type { ExploreParams } from "@/lib/validation/project";
import { CATEGORY_LABELS, PROJECT_CATEGORIES, type ProjectCategory, type SortOption } from "@/lib/types";

export const SORT_LABELS: Record<SortOption, string> = { trending: "Trending", latest: "Latest" };

/** Builds an Explore href from params, omitting defaults so URLs stay short. */
export function exploreHref(params: ExploreParams, patch: Partial<ExploreParams>, basePath = "/"): string {
  const next = { ...params, ...patch };
  const qs = new URLSearchParams();
  if (next.sort !== "trending") qs.set("sort", next.sort);
  if (next.category) qs.set("category", next.category);
  if (next.q) qs.set("q", next.q);
  const s = qs.toString();
  return s ? `${basePath}?${s}` : basePath;
}

export const CATEGORY_FILTERS: { key: ProjectCategory; label: string }[] = PROJECT_CATEGORIES.map((key) => ({
  key,
  label: CATEGORY_LABELS[key],
}));
