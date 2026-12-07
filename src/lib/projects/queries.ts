import "server-only";
import type { AiDisclosure, AudioVariant, CreatorRole, ExploreProject, ProjectCategory } from "../types";
import type { ExploreParams } from "../validation/project";
import { createSupabasePublicClient } from "../supabase/server";
import { getSeedExploreProjects } from "../seed/to-explore";
import { filterAndSortProjects } from "./explore";

export type ProjectSource = "supabase" | "seed";

const PAGE_SIZE = 48;

/**
 * Explore feed. Reads Supabase when configured, otherwise local seed data.
 * Falls back to seed data (and logs) if the database query fails, so a
 * misconfigured preview never renders a blank page.
 */
export async function getExploreProjects(
  params: ExploreParams,
): Promise<{ projects: ExploreProject[]; source: ProjectSource }> {
  const supabase = await createSupabasePublicClient();
  if (!supabase) {
    return { projects: filterAndSortProjects(getSeedExploreProjects(), params), source: "seed" };
  }

  let query = supabase
    .from("projects")
    .select(
      `id, slug, title, description, category, genres, bpm, ai_disclosure, cover_image_path, created_at, plays_count,
       creator:profiles!projects_creator_id_fkey ( id, username, display_name, roles ),
       audio:audio_media ( id, variant, label, storage_path, mime_type, duration_seconds ),
       credits:project_credits ( credited_name, role_label, sort_order, profile:profiles ( username ) )`,
    )
    .eq("is_published", true)
    .limit(PAGE_SIZE);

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
    return { projects: filterAndSortProjects(getSeedExploreProjects(), params), source: "seed" };
  }

  return { projects: (data as unknown as ProjectRow[]).map(toExploreProject), source: "supabase" };
}

interface ProjectRow {
  id: string;
  slug: string;
  title: string;
  description: string;
  category: ProjectCategory;
  genres: string[];
  bpm: number | null;
  ai_disclosure: AiDisclosure;
  cover_image_path: string;
  created_at: string;
  plays_count: number;
  creator: { id: string; username: string; display_name: string; roles: CreatorRole[] };
  audio: { id: string; variant: AudioVariant; label: string; storage_path: string; mime_type: string; duration_seconds: number }[];
  credits: { credited_name: string; role_label: string; sort_order: number; profile: { username: string } | null }[];
}

/** Paths starting with "/" are app-served (seed); anything else is a Storage object key. */
export function publicStorageUrl(bucket: string, path: string): string {
  if (path.startsWith("/") || /^https?:\/\//.test(path)) return path;
  const base = process.env.NEXT_PUBLIC_SUPABASE_URL;
  return `${base}/storage/v1/object/public/${bucket}/${path.split("/").map(encodeURIComponent).join("/")}`;
}

function toExploreProject(r: ProjectRow): ExploreProject {
  return {
    id: r.id,
    slug: r.slug,
    title: r.title,
    description: r.description,
    category: r.category,
    genres: r.genres,
    bpm: r.bpm,
    aiDisclosure: r.ai_disclosure,
    coverImageUrl: publicStorageUrl("project-artwork", r.cover_image_path),
    createdAt: r.created_at,
    playsCount: r.plays_count,
    creator: { id: r.creator.id, username: r.creator.username, displayName: r.creator.display_name, roles: r.creator.roles },
    audio: r.audio.map((a) => ({
      id: a.id,
      variant: a.variant,
      label: a.label,
      url: publicStorageUrl("project-audio", a.storage_path),
      mimeType: a.mime_type,
      durationSeconds: a.duration_seconds,
    })),
    credits: [...r.credits]
      .sort((a, b) => a.sort_order - b.sort_order)
      .map((c) => ({ creditedName: c.credited_name, roleLabel: c.role_label, creditedUsername: c.profile?.username })),
  };
}
