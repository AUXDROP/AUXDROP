import "server-only";
import { createSupabasePublicClient } from "../supabase/server";
import { getBackendMode } from "../backend";
import { getLocalProjectDetails } from "../projects/local-source";
import { listChallenges } from "../challenges/queries";
import { getLocalPackDetails } from "../packs/local-source";

export interface SitemapData {
  projects: { slug: string; updatedAt: string }[];
  /** Creators with at least one public project (empty profiles are thin pages). */
  creators: { username: string; updatedAt: string }[];
  challenges: { slug: string; updatedAt: string }[];
  packs: { slug: string; updatedAt: string }[];
}

const MAX_URLS = 5000;

/**
 * Public, indexable URLs. Reads through the anonymous client, so RLS already
 * drops unpublished and moderator-hidden projects, hidden profiles, and their
 * content. Falls back to an empty list (not seed data) on a database error, so
 * a sitemap never advertises pages that would 404 on the real site.
 */
export async function getSitemapData(): Promise<SitemapData> {
  const supabase = await createSupabasePublicClient();
  if (!supabase) {
    const projects = getLocalProjectDetails(getBackendMode() === "local");
    const challenges = await listChallenges();
    return fromProjects(
      projects.map((p) => ({ slug: p.slug, updatedAt: p.createdAt, username: p.creator.username })),
      challenges.map((c) => ({ slug: c.slug, updatedAt: c.startsAt })),
      getLocalPackDetails(getBackendMode() === "local").map((p) => ({ slug: p.slug, updatedAt: p.createdAt })),
    );
  }

  const [projectsRes, challengesRes, packsRes] = await Promise.all([
    supabase
      .from("projects")
      .select("slug, updated_at, creator:profiles!projects_creator_id_fkey ( username )")
      .eq("is_published", true)
      .order("updated_at", { ascending: false })
      .limit(MAX_URLS),
    supabase.from("challenges").select("slug, updated_at").order("updated_at", { ascending: false }).limit(500),
    supabase.from("packs").select("slug, updated_at").eq("is_published", true).order("updated_at", { ascending: false }).limit(MAX_URLS),
  ]);
  // Before the packs migration the table is missing: list no packs rather than fail.
  if (packsRes.error) console.error("[sitemap] packs query failed:", packsRes.error.message);
  if (projectsRes.error) console.error("[sitemap] projects query failed:", projectsRes.error.message);
  if (challengesRes.error) console.error("[sitemap] challenges query failed:", challengesRes.error.message);

  type Row = { slug: string; updated_at: string; creator: { username: string } | { username: string }[] | null };
  const rows = ((projectsRes.data ?? []) as unknown as Row[]).flatMap((r) => {
    const creator = Array.isArray(r.creator) ? r.creator[0] : r.creator;
    return creator ? [{ slug: r.slug, updatedAt: r.updated_at, username: creator.username }] : [];
  });
  const challenges = ((challengesRes.data ?? []) as { slug: string; updated_at: string }[]).map((c) => ({
    slug: c.slug,
    updatedAt: c.updated_at,
  }));
  const packs = ((packsRes.data ?? []) as { slug: string; updated_at: string }[]).map((p) => ({ slug: p.slug, updatedAt: p.updated_at }));
  return fromProjects(rows, challenges, packs);
}

export function fromProjects(
  rows: { slug: string; updatedAt: string; username: string }[],
  challenges: SitemapData["challenges"],
  packs: SitemapData["packs"] = [],
): SitemapData {
  const creators = new Map<string, string>();
  for (const r of rows) {
    const prev = creators.get(r.username);
    if (!prev || r.updatedAt > prev) creators.set(r.username, r.updatedAt);
  }
  return {
    projects: rows.map(({ slug, updatedAt }) => ({ slug, updatedAt })),
    creators: [...creators].map(([username, updatedAt]) => ({ username, updatedAt })),
    challenges,
    packs,
  };
}
