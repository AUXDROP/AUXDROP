import "server-only";
import type { CreatorProfile, CreatorRole, ExploreProject, GameAudioDetails, PackSummary, SearchHit } from "../types";
import { ROLE_LABELS } from "../types";
import { getBackendMode } from "../backend";
import { createSupabasePublicClient } from "../supabase/server";
import { getLocalCreatorProfiles, getLocalProjectDetails, toExploreProject } from "../projects/local-source";
import { getProjectsByIds, profileImageUrl } from "../projects/queries";
import { MIN_QUERY_LENGTH, SEARCH_THRESHOLD, normalizeQuery, scoreFields } from "./fuzzy";
import { getLocalPackDetails, toPackSummary } from "../packs/local-source";
import { getPacksByIds, type PackListItem } from "../packs/queries";

/** Same weights as the packs branch of search_catalog() (migration 7). */
export function scorePack(q: string, p: PackSummary): number {
  const nq = normalizeQuery(q);
  return Math.max(
    scoreFields(q, [[p.title, 1], [p.creator.displayName, 0.8]]),
    p.creator.username.includes(nq) ? 0.8 : 0,
    p.summary.toLowerCase().includes(nq) ? 0.7 : 0,
    p.deliverables.some((d) => d.target.includes(nq)) ? 0.75 : 0,
  );
}

const LIMIT = 24;

/** Same weights as search_catalog() (migration 3, game fields added in migration 5). */
export function scoreProject(q: string, p: ExploreProject): number {
  return scoreFields(q, [
    [p.title, 1],
    [p.creator.displayName, 0.8],
    [p.creator.username, 0.8],
    [p.genres.join(" "), 0.85],
    [p.description, 0.6],
  ]);
}

export function scoreCreator(q: string, c: CreatorProfile): number {
  return scoreFields(q, [
    [c.displayName, 1],
    [c.username, 1],
    [c.location, 0.7],
    [c.roles.map((r) => ROLE_LABELS[r]).join(" "), 0.7],
  ]);
}

/** Game title / studio (0.85, substring or fuzzy on the title) and tools (0.75, substring). */
function gameFieldScore(nq: string, q: string, g: GameAudioDetails | undefined): number {
  if (!g) return 0;
  const gameStudio = `${g.gameTitle ?? ""} ${g.studioName ?? ""}`.toLowerCase();
  return Math.max(
    gameStudio.includes(nq) ? 0.85 : 0,
    g.toolsUsed.join(" ").toLowerCase().includes(nq) ? 0.75 : 0,
    g.gameTitle ? scoreFields(q, [[g.gameTitle, 0.85]]) : 0,
  );
}

/** In-memory fuzzy search (local/seed data). Description only counts as a substring hit, like the SQL. */
export function searchLocal(
  q: string,
  projects: ExploreProject[],
  creators: CreatorProfile[],
) {
  const top = <T>(xs: { score: number; item: T }[]) =>
    xs.filter((x) => x.score > SEARCH_THRESHOLD).sort((a, b) => b.score - a.score).slice(0, LIMIT);
  const nq = normalizeQuery(q);
  return {
    projects: top(
      projects.map((p) => ({
        item: p,
        score: Math.max(
          scoreFields(q, [[p.title, 1], [p.creator.displayName, 0.8], [p.creator.username, 0.8], [p.genres.join(" "), 0.85]]),
          p.description.toLowerCase().includes(nq) ? 0.6 : 0,
          gameFieldScore(nq, q, p.gameAudio),
        ),
      })),
    ),
    creators: top(creators.map((c) => ({ item: c, score: scoreCreator(q, c) }))),
  };
}

/** Fuzzy search across published projects and creators. */
export async function searchCatalog(raw: string): Promise<{ projects: SearchHit[]; creators: SearchHit[]; packs: PackListItem[] }> {
  const q = normalizeQuery(raw);
  if (q.length < MIN_QUERY_LENGTH) return { projects: [], creators: [], packs: [] };

  const supabase = await createSupabasePublicClient();
  if (!supabase) {
    const includeLocal = getBackendMode() === "local";
    const details = getLocalProjectDetails(includeLocal).map(toExploreProject);
    const r = searchLocal(q, details, getLocalCreatorProfiles(includeLocal));
    const packs = getLocalPackDetails(includeLocal)
      .map(toPackSummary)
      .map((p) => ({ p, score: scorePack(q, p) }))
      .filter((x) => x.score > SEARCH_THRESHOLD)
      .sort((a, b) => b.score - a.score)
      .slice(0, LIMIT)
      .map((x) => x.p);
    return {
      packs,
      projects: r.projects.map((x) => ({ kind: "project", score: x.score, project: x.item })),
      creators: r.creators.map((x) => ({ kind: "creator", score: x.score, creator: x.item })),
    };
  }

  const { data, error } = await supabase.rpc("search_catalog", { p_query: q, p_limit: LIMIT });
  if (error || !data) {
    console.error("[search] search_catalog failed:", error?.message);
    return { projects: [], creators: [], packs: [] };
  }
  const rows = data as { kind: "project" | "creator" | "pack"; id: string; score: number }[];
  const score = new Map(rows.map((r) => [r.id, r.score]));
  const projectIds = rows.filter((r) => r.kind === "project").map((r) => r.id);
  const creatorIds = rows.filter((r) => r.kind === "creator").map((r) => r.id);

  const packIds = rows.filter((r) => r.kind === "pack").map((r) => r.id);
  const [projects, creatorRows, packs] = await Promise.all([
    getProjectsByIds(projectIds),
    creatorIds.length
      ? supabase.from("profiles").select("*").in("id", creatorIds)
      : Promise.resolve({ data: [] as never[] }),
    getPacksByIds(packIds),
  ]);
  const creatorsById = new Map<string, CreatorProfile>(
    ((creatorRows.data ?? []) as {
      id: string; username: string; display_name: string; bio: string; location: string | null;
      avatar_url: string | null; banner_url: string | null; roles: CreatorRole[]; open_to_work?: boolean;
    }[]).map((c) => [
      c.id,
      {
        id: c.id,
        username: c.username,
        displayName: c.display_name,
        bio: c.bio ?? "",
        location: c.location,
        avatarUrl: profileImageUrl(c.avatar_url),
        bannerUrl: profileImageUrl(c.banner_url),
        roles: c.roles,
        externalLinks: [],
        openToWork: c.open_to_work === true,
      },
    ]),
  );
  return {
    packs,
    projects: projects.map((p) => ({ kind: "project", score: score.get(p.id) ?? 0, project: p })),
    creators: creatorIds
      .map((id) => creatorsById.get(id))
      .filter((c): c is CreatorProfile => !!c)
      .map((c) => ({ kind: "creator", score: score.get(c.id) ?? 0, creator: c })),
  };
}
