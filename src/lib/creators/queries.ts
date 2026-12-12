import "server-only";
import { z } from "zod";
import { CREATOR_ROLES, type CreatorDirectoryEntry, type CreatorRole, type ExternalLink } from "../types";
import { getBackendMode } from "../backend";
import { createSupabasePublicClient } from "../supabase/server";
import { publicStorageUrl } from "../storage-url";
import { getLocalCreatorProfiles, getLocalProjectDetails } from "../projects/local-source";
import { profileImageUrl } from "../projects/queries";
import { SEED_CREATORS } from "../seed/data";
import { localStore } from "../local/store";
import { isLocalPro } from "../commerce/local-store";
import { proFirst } from "../search/pro-boost";

export const CREATOR_SORTS = ["projects", "newest"] as const;
export type CreatorSort = (typeof CREATOR_SORTS)[number];

/** /creators query params: ?sort=projects|newest&role=<role>&location=<text>&open=1. Invalid values fall back safely. */
export const creatorParamsSchema = z.object({
  sort: z.enum(CREATOR_SORTS).catch("projects"),
  role: z.enum(CREATOR_ROLES).nullable().catch(null),
  openToWork: z.boolean().catch(false),
  location: z.string().trim().max(80).catch("").transform((s) => s.replace(/[^\p{L}\p{N}\s,.'-]/gu, " ").trim()),
});
export type CreatorParams = z.infer<typeof creatorParamsSchema>;

export function parseCreatorParams(raw: Record<string, string | string[] | undefined>): CreatorParams {
  const pick = (k: string) => (Array.isArray(raw[k]) ? raw[k][0] : raw[k]);
  return creatorParamsSchema.parse({
    sort: pick("sort") ?? "projects",
    role: pick("role") ?? null,
    location: pick("location") ?? "",
    openToWork: pick("open") === "1",
  });
}

const PAGE = 60;

/** Directory filter used for the local/seed data (same rules as creator_directory(), Pro first in the default sort). */
export function filterDirectory(list: CreatorDirectoryEntry[], p: CreatorParams): CreatorDirectoryEntry[] {
  const loc = p.location.toLowerCase();
  const sorted = list
    .filter(
      (c) =>
        (!p.role || c.roles.includes(p.role)) &&
        (!loc || (c.location ?? "").toLowerCase().includes(loc)) &&
        (!p.openToWork || c.openToWork),
    )
    .sort((a, b) =>
      p.sort === "newest"
        ? b.createdAt.localeCompare(a.createdAt) || a.username.localeCompare(b.username)
        : b.projectCount - a.projectCount || b.createdAt.localeCompare(a.createdAt) || a.username.localeCompare(b.username),
    );
  return p.sort === "newest" ? sorted : proFirst(sorted, (c) => c.isPro === true);
}

export async function listCreators(p: CreatorParams): Promise<CreatorDirectoryEntry[]> {
  const supabase = await createSupabasePublicClient();
  if (!supabase) {
    const includeLocal = getBackendMode() === "local";
    const projects = getLocalProjectDetails(includeLocal).sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    const all = getLocalCreatorProfiles(includeLocal).map((c) => {
      const mine = projects.filter((x) => x.creator.id === c.id);
      const seedIdx = SEED_CREATORS.findIndex((x) => x.id === c.id);
      const createdAt =
        localStore().profiles.get(c.id)?.createdAt ??
        new Date(Date.UTC(2026, 10, 1 + Math.max(0, seedIdx))).toISOString();
      return {
        ...c,
        createdAt,
        projectCount: mine.length,
        recentCoverUrls: mine.slice(0, 3).map((x) => x.coverImageUrl),
        isPro: includeLocal && isLocalPro(c.id),
      };
    });
    return filterDirectory(all, p).slice(0, PAGE);
  }
  const { data, error } = await supabase.rpc("creator_directory", {
    p_role: p.role,
    p_location: p.location || null,
    p_limit: PAGE,
    p_offset: 0,
    p_sort: p.sort,
    // Only sent when set, so the page still works against the pre-Stage-1 function.
    ...(p.openToWork ? { p_open_to_work: true } : {}),
  });
  if (error || !data) {
    console.error("[creators] creator_directory failed:", error?.message);
    return [];
  }
  return (data as DirectoryRow[]).map((r) => ({
    id: r.id,
    username: r.username,
    displayName: r.display_name,
    bio: r.bio ?? "",
    location: r.location,
    avatarUrl: profileImageUrl(r.avatar_url),
    bannerUrl: profileImageUrl(r.banner_url),
    roles: r.roles as CreatorRole[],
    externalLinks: [] as ExternalLink[],
    projectCount: Number(r.project_count),
    createdAt: r.created_at,
    recentCoverUrls: (r.recent_covers ?? []).map((c) => publicStorageUrl("project-artwork", c)),
    openToWork: r.open_to_work === true,
    isPro: r.is_pro === true,
  }));
}

interface DirectoryRow {
  id: string;
  username: string;
  display_name: string;
  bio: string | null;
  location: string | null;
  avatar_url: string | null;
  banner_url: string | null;
  roles: string[];
  project_count: number | string;
  recent_covers: string[] | null;
  created_at: string;
  open_to_work?: boolean;
  is_pro?: boolean;
}
