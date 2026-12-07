import type { ExploreProject } from "../types";
import type { ExploreParams } from "../validation/project";

/**
 * Applies Explore filters in memory. Used for the seed fallback and unit tests;
 * the Supabase path pushes the same filters into SQL.
 */
export function filterAndSortProjects(projects: ExploreProject[], params: ExploreParams): ExploreProject[] {
  const q = params.q.toLowerCase();
  const filtered = projects.filter((p) => {
    if (params.category && p.category !== params.category) return false;
    if (!q) return true;
    return [p.title, p.description, p.creator.displayName, p.creator.username, ...p.genres]
      .join(" ")
      .toLowerCase()
      .includes(q);
  });
  return filtered.sort((a, b) =>
    params.sort === "latest"
      ? b.createdAt.localeCompare(a.createdAt)
      : b.playsCount - a.playsCount || b.createdAt.localeCompare(a.createdAt),
  );
}

/** Audio sources in play order: primary first, then A, then B. */
export function orderedSources<T extends { variant: string }>(sources: T[]): T[] {
  const rank: Record<string, number> = { primary: 0, comparison_a: 1, comparison_b: 2 };
  return [...sources].sort((a, b) => (rank[a.variant] ?? 9) - (rank[b.variant] ?? 9));
}

export function hasComparison(sources: { variant: string }[]): boolean {
  return sources.some((s) => s.variant === "comparison_a") && sources.some((s) => s.variant === "comparison_b");
}
