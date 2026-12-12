import "server-only";
import type {
  AiDisclosure,
  AudioVariant,
  CreatorProfile,
  CreatorRole,
  ExploreProject,
  ExternalLink,
  ProjectDetail,
} from "../types";
import { CHANNEL_LAYOUTS, type ChannelLayout } from "../types";
import { normalizeCategory } from "./categories";
import type { ExploreParams } from "../validation/project";
import { createSupabasePublicClient } from "../supabase/server";
import { getBackendMode } from "../backend";
import { previewStreamUrls, publicStorageUrl } from "../storage-url";
import { filterAndSortProjects } from "./explore";
import { getLocalCreatorProfiles, getLocalProjectDetails, toExploreProject } from "./local-source";

export type ProjectSource = "supabase" | "seed" | "local";

const PAGE_SIZE = 48;

function localSource(): { projects: ProjectDetail[]; source: ProjectSource } {
  const mode = getBackendMode();
  return { projects: getLocalProjectDetails(mode === "local"), source: mode === "local" ? "local" : "seed" };
}

// `*` (not a column list) so pages keep working if the code ships before the
// latest migration is applied; newer columns are read as optional.
const PROJECT_COLUMNS = `*,
  creator:profiles!projects_creator_id_fkey ( id, username, display_name, roles ),
  audio:audio_media ( * ),
  credits:project_credits ( credited_name, role_label, sort_order, profile:profiles ( username ) )`;

/**
 * Explore feed. Reads Supabase when configured, otherwise seed (+ local demo)
 * data. Falls back to seed data (and logs) if the database query fails, so a
 * misconfigured preview never renders a blank page.
 */
export async function getExploreProjects(
  params: ExploreParams,
): Promise<{ projects: ExploreProject[]; source: ProjectSource }> {
  const supabase = await createSupabasePublicClient();
  if (!supabase) {
    const { projects, source } = localSource();
    return { projects: filterAndSortProjects(projects.map(toExploreProject), params), source };
  }

  let query = supabase.from("projects").select(PROJECT_COLUMNS).eq("is_published", true).limit(PAGE_SIZE);

  if (params.category) query = query.eq("category", params.category);
  if (params.q) {
    // Keep only letters, numbers, spaces, hyphens, apostrophes: no PostgREST filter syntax or LIKE wildcards.
    const term = params.q.replace(/[^\p{L}\p{N}\s'-]/gu, " ").trim();
    query = query.or(`title.ilike.%${term}%,description.ilike.%${term}%`);
  }
  query =
    params.sort === "latest"
      ? query.order("created_at", { ascending: false })
      : query.order("plays_count", { ascending: false }).order("created_at", { ascending: false });

  const { data, error } = await query;
  if (error || !data) {
    console.error("[explore] Supabase query failed, serving seed data:", error?.message);
    const seed = getLocalProjectDetails(false).map(toExploreProject);
    return { projects: filterAndSortProjects(seed, params), source: "seed" };
  }

  return { projects: (data as unknown as ProjectRow[]).map((r) => toExploreProject(toProjectDetail(r))), source: "supabase" };
}

/** One published project by slug (null when missing or unpublished). */
export async function getProjectBySlug(slug: string): Promise<ProjectDetail | null> {
  const supabase = await createSupabasePublicClient();
  if (!supabase) return localSource().projects.find((p) => p.slug === slug) ?? null;

  const { data, error } = await supabase
    .from("projects")
    .select(PROJECT_COLUMNS)
    .eq("slug", slug)
    .eq("is_published", true)
    .maybeSingle();
  if (error) {
    console.error("[project] Supabase query failed:", error.message);
    return getLocalProjectDetails(false).find((p) => p.slug === slug) ?? null;
  }
  return data ? toProjectDetail(data as unknown as ProjectRow) : null;
}

/** A creator's profile and their published projects, newest first. */
export async function getCreatorPortfolio(
  username: string,
): Promise<{ profile: CreatorProfile; projects: ExploreProject[] } | null> {
  const handle = username.toLowerCase();
  const supabase = await createSupabasePublicClient();
  if (!supabase) {
    const mode = getBackendMode();
    const profile = getLocalCreatorProfiles(mode === "local").find((c) => c.username === handle);
    if (!profile) return null;
    const projects = localSource()
      .projects.filter((p) => p.creator.id === profile.id)
      .map(toExploreProject)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return { profile, projects };
  }

  const { data: p, error } = await supabase
    .from("profiles")
    .select("*")
    .eq("username", handle)
    .maybeSingle();
  if (error) {
    // Same fallback as Explore/project pages: if the database isn't reachable or
    // migrated yet, seed creators linked from seed cards must still resolve.
    console.error("[profile] Supabase query failed, serving seed data:", error.message);
    return seedPortfolio(handle);
  }
  if (!p) return null;
  const profile: CreatorProfile = {
    id: p.id,
    username: p.username,
    displayName: p.display_name,
    bio: p.bio ?? "",
    location: p.location,
    avatarUrl: profileImageUrl(p.avatar_url),
    bannerUrl: profileImageUrl(p.banner_url),
    roles: p.roles as CreatorRole[],
    externalLinks: (p.external_links ?? []) as ExternalLink[],
    openToWork: p.open_to_work === true,
    hourlyRateUsd: typeof p.hourly_rate_usd === "number" ? p.hourly_rate_usd : null,
  };
  const { data: rows } = await supabase
    .from("projects")
    .select(PROJECT_COLUMNS)
    .eq("creator_id", profile.id)
    .eq("is_published", true)
    .order("created_at", { ascending: false })
    .limit(PAGE_SIZE);
  return {
    profile,
    projects: ((rows ?? []) as unknown as ProjectRow[]).map((r) => toExploreProject(toProjectDetail(r))),
  };
}

function seedPortfolio(handle: string): { profile: CreatorProfile; projects: ExploreProject[] } | null {
  const profile = getLocalCreatorProfiles(false).find((c) => c.username === handle);
  if (!profile) return null;
  const projects = getLocalProjectDetails(false)
    .filter((p) => p.creator.id === profile.id)
    .map(toExploreProject)
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return { profile, projects };
}

/** Avatar/banner paths live in project-artwork (or /seed/...); null stays null. */
export function profileImageUrl(path: string | null | undefined): string | null {
  return path ? publicStorageUrl("project-artwork", path) : null;
}

/** Published projects by id, in the order given (used by search). */
export async function getProjectsByIds(ids: string[]): Promise<ExploreProject[]> {
  if (ids.length === 0) return [];
  const supabase = await createSupabasePublicClient();
  if (!supabase) {
    const byId = new Map(localSource().projects.map((p) => [p.id, p]));
    return ids.map((id) => byId.get(id)).filter((p): p is ProjectDetail => !!p).map(toExploreProject);
  }
  const { data, error } = await supabase.from("projects").select(PROJECT_COLUMNS).in("id", ids).eq("is_published", true);
  if (error || !data) {
    if (error) console.error("[search] project lookup failed:", error.message);
    return [];
  }
  const byId = new Map((data as unknown as ProjectRow[]).map((r) => [r.id, toExploreProject(toProjectDetail(r))]));
  return ids.map((id) => byId.get(id)).filter((p): p is ExploreProject => !!p);
}

/** Published projects by id with full detail (stems included), in the order given. Used by pack pages. */
export async function getProjectDetailsByIds(ids: string[]): Promise<ProjectDetail[]> {
  if (ids.length === 0) return [];
  const supabase = await createSupabasePublicClient();
  if (!supabase) {
    const byId = new Map(localSource().projects.map((p) => [p.id, p]));
    return ids.map((id) => byId.get(id)).filter((p): p is ProjectDetail => !!p);
  }
  const { data, error } = await supabase.from("projects").select(PROJECT_COLUMNS).in("id", ids).eq("is_published", true);
  if (error || !data) {
    if (error) console.error("[packs] project lookup failed:", error.message);
    // Seed packs (served when the packs table is missing) point at seed projects.
    const seed = new Map(getLocalProjectDetails(false).map((p) => [p.id, p]));
    return ids.map((id) => seed.get(id)).filter((p): p is ProjectDetail => !!p);
  }
  const byId = new Map((data as unknown as ProjectRow[]).map((r) => [r.id, toProjectDetail(r)]));
  return ids.map((id) => byId.get(id)).filter((p): p is ProjectDetail => !!p);
}

interface ProjectRow {
  id: string;
  slug: string;
  title: string;
  description: string;
  production_notes: string;
  daw: string | null;
  external_links: ExternalLink[] | null;
  category: string;
  genres: string[];
  bpm: number | null;
  ai_disclosure: AiDisclosure;
  cover_image_path: string;
  created_at: string;
  plays_count: number;
  game_title?: string | null;
  studio_name?: string | null;
  game_url?: string | null;
  tools_used?: string[] | null;
  loopable?: boolean | null;
  sample_rate_hz?: number | null;
  bit_depth?: number | null;
  channel_layout?: string | null;
  creator: { id: string; username: string; display_name: string; roles: CreatorRole[] };
  /** All audio_media columns (\`*\`), so reads keep working before and after the stem migration. */
  audio: {
    id: string;
    variant: AudioVariant | "stem";
    label: string;
    storage_path: string;
    bucket?: string | null;
    mime_type: string;
    duration_seconds: number;
    sort_order?: number | null;
    default_gain?: number | null;
    waveform_peaks?: number[] | null;
    loop_start_seconds?: number | null;
    loop_end_seconds?: number | null;
    preview_mp3_path?: string | null;
    preview_opus_path?: string | null;
    preview_storage?: string | null;
  }[];
  credits: { credited_name: string; role_label: string; sort_order: number; profile: { username: string } | null }[];
}

function toProjectDetail(r: ProjectRow): ProjectDetail {
  const stemRows = r.audio.filter((a) => a.variant === "stem").sort((a, b) => (a.sort_order ?? 0) - (b.sort_order ?? 0));
  return {
    id: r.id,
    slug: r.slug,
    title: r.title,
    description: r.description,
    category: normalizeCategory(r.category),
    genres: r.genres,
    bpm: r.bpm,
    aiDisclosure: r.ai_disclosure,
    coverImageUrl: publicStorageUrl("project-artwork", r.cover_image_path),
    createdAt: r.created_at,
    playsCount: r.plays_count,
    creator: { id: r.creator.id, username: r.creator.username, displayName: r.creator.display_name, roles: r.creator.roles },
    audio: r.audio.filter((a): a is typeof a & { variant: AudioVariant } => a.variant !== "stem").map((a) => ({
      id: a.id,
      variant: a.variant,
      label: a.label,
      url: publicStorageUrl(a.bucket ?? "project-audio", a.storage_path),
      mimeType: a.mime_type,
      durationSeconds: a.duration_seconds,
      peaks: a.waveform_peaks ?? null,
      loop: a.loop_start_seconds != null && a.loop_end_seconds != null ? { start: a.loop_start_seconds, end: a.loop_end_seconds } : null,
      stream: previewStreamUrls(a.preview_storage, a.preview_mp3_path, a.preview_opus_path),
    })),
    credits: [...r.credits]
      .sort((a, b) => a.sort_order - b.sort_order)
      .map((c) => ({ creditedName: c.credited_name, roleLabel: c.role_label, creditedUsername: c.profile?.username })),
    productionNotes: r.production_notes ?? "",
    daw: r.daw,
    externalLinks: r.external_links ?? [],
    stemCount: stemRows.length,
    stems: stemRows.map((a) => ({
      id: a.id,
      label: a.label,
      url: publicStorageUrl("project-audio", a.storage_path),
      mimeType: a.mime_type,
      durationSeconds: a.duration_seconds,
      sortOrder: a.sort_order ?? 0,
      defaultGain: a.default_gain ?? null,
    })),
    gameAudio: {
      gameTitle: r.game_title ?? null,
      studioName: r.studio_name ?? null,
      gameUrl: r.game_url ?? null,
      toolsUsed: r.tools_used ?? [],
      loopable: r.loopable ?? null,
      sampleRateHz: r.sample_rate_hz ?? null,
      bitDepth: r.bit_depth ?? null,
      channelLayout: (CHANNEL_LAYOUTS as readonly string[]).includes(r.channel_layout ?? "") ? (r.channel_layout as ChannelLayout) : null,
    },
  };
}

export { publicStorageUrl };

/** A creator's hourly rate (USD) for the hire drawer, or null when unset. Reads `*` so it works before the column exists. */
export async function getCreatorHourlyRate(username: string): Promise<number | null> {
  const handle = username.toLowerCase();
  const supabase = await createSupabasePublicClient();
  if (!supabase) {
    return getLocalCreatorProfiles(getBackendMode() === "local").find((c) => c.username === handle)?.hourlyRateUsd ?? null;
  }
  const { data } = await supabase.from("profiles").select("*").eq("username", handle).maybeSingle();
  const rate = (data as { hourly_rate_usd?: unknown } | null)?.hourly_rate_usd;
  return typeof rate === "number" ? rate : null;
}
