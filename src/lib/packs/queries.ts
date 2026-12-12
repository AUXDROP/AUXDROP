import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import {
  ENGINE_TARGETS,
  LICENSE_TYPES,
  PACK_FILE_FORMATS,
  type AiDisclosure,
  type CreatorRole,
  type EngineTarget,
  type LicenseType,
  type PackDeliverable,
  type PackDetail,
  type PackFileFormat,
  type PackSummary,
} from "../types";
import { getBackendMode } from "../backend";
import { createSupabasePublicClient, createSupabaseServerClient } from "../supabase/server";
import { publicStorageUrl } from "../storage-url";
import { normalizeCategory } from "../projects/categories";
import { getProjectDetailsByIds } from "../projects/queries";
import { filterPacks, type PackFilters } from "./filters";
import { getLocalPackDetails, toPackSummary } from "./local-source";
import { localStore } from "../local/store";

export type PackSource = "supabase" | "seed" | "local";
export type PackListItem = PackSummary & { creatorOpenToWork: boolean };

const PACK_COLUMNS = `*,
  creator:profiles!packs_creator_id_fkey ( id, username, display_name, roles, open_to_work ),
  items:pack_items ( project_id, sort_order ),
  deliverables:pack_deliverables ( id, target, engine_version, includes, tested_on )`;

interface PackRow {
  id: string;
  slug: string;
  title: string;
  summary: string;
  description: string;
  category: string;
  cover_image_path: string;
  store_url: string | null;
  price_label: string | null;
  price_cents?: number | null;
  license_type: string;
  license_notes: string;
  ai_disclosure: AiDisclosure;
  file_count: number | null;
  file_formats: string[];
  sample_rate_hz: number | null;
  bit_depth: number | null;
  loopable: boolean | null;
  ucs_named: boolean;
  created_at: string;
  creator: { id: string; username: string; display_name: string; roles: CreatorRole[]; open_to_work: boolean };
  items: { project_id: string; sort_order: number }[];
  deliverables: { id: string; target: string; engine_version: string; includes: string; tested_on: string }[];
}

function rowToSummary(r: PackRow): PackListItem & { itemIds: string[]; coverImagePath: string; description: string; licenseNotes: string } {
  const itemIds = [...r.items].sort((a, b) => a.sort_order - b.sort_order).map((i) => i.project_id);
  return {
    id: r.id,
    slug: r.slug,
    title: r.title,
    summary: r.summary,
    description: r.description,
    category: normalizeCategory(r.category),
    coverImageUrl: publicStorageUrl("project-artwork", r.cover_image_path),
    coverImagePath: r.cover_image_path,
    storeUrl: r.store_url,
    priceLabel: r.price_label,
    priceCents: r.price_cents ?? null,
    licenseType: (LICENSE_TYPES as readonly string[]).includes(r.license_type) ? (r.license_type as LicenseType) : "custom",
    licenseNotes: r.license_notes,
    aiDisclosure: r.ai_disclosure,
    fileCount: r.file_count,
    fileFormats: (r.file_formats ?? []).filter((f): f is PackFileFormat => (PACK_FILE_FORMATS as readonly string[]).includes(f)),
    sampleRateHz: r.sample_rate_hz,
    bitDepth: r.bit_depth,
    loopable: r.loopable,
    ucsNamed: r.ucs_named,
    createdAt: r.created_at,
    creator: { id: r.creator.id, username: r.creator.username, displayName: r.creator.display_name, roles: r.creator.roles },
    creatorOpenToWork: r.creator.open_to_work === true,
    itemCount: itemIds.length,
    itemIds,
    deliverables: (r.deliverables ?? [])
      .filter((d) => (ENGINE_TARGETS as readonly string[]).includes(d.target))
      .map((d): PackDeliverable => ({
        id: d.id,
        target: d.target as EngineTarget,
        engineVersion: d.engine_version,
        includes: d.includes,
        testedOn: d.tested_on,
      }))
      .sort((a, b) => a.target.localeCompare(b.target)),
  };
}

function localMode() {
  return getBackendMode() === "local";
}

function seedFallback(): { packs: PackListItem[]; source: PackSource } {
  return { packs: getLocalPackDetails(false).map(toPackSummary), source: "seed" };
}

/** Public packs with filters. Falls back to sample packs if the packs table isn't there yet. */
export async function listPacks(filters: PackFilters): Promise<{ packs: PackListItem[]; source: PackSource }> {
  const supabase = await createSupabasePublicClient();
  if (!supabase) {
    const local = localMode();
    return { packs: filterPacks(getLocalPackDetails(local).map(toPackSummary), filters), source: local ? "local" : "seed" };
  }
  let q = supabase.from("packs").select(PACK_COLUMNS).eq("is_published", true).order("created_at", { ascending: false }).limit(96);
  if (filters.category) q = q.eq("category", filters.category);
  const { data, error } = await q;
  if (error || !data) {
    console.error("[packs] Supabase query failed, serving sample packs:", error?.message);
    const s = seedFallback();
    return { packs: filterPacks(s.packs, filters), source: s.source };
  }
  const packs = (data as unknown as PackRow[]).map(rowToSummary).filter((p) => p.itemCount > 0);
  return { packs: filterPacks(packs, filters), source: "supabase" };
}

async function withItems(base: ReturnType<typeof rowToSummary>): Promise<PackDetail> {
  const items = await getProjectDetailsByIds(base.itemIds);
  return { ...base, items, itemCount: items.length };
}

/** One public pack by slug, with its preview projects. */
export async function getPackBySlug(slug: string): Promise<PackDetail | null> {
  const supabase = await createSupabasePublicClient();
  if (!supabase) return getLocalPackDetails(localMode()).find((p) => p.slug === slug) ?? null;
  const { data, error } = await supabase.from("packs").select(PACK_COLUMNS).eq("slug", slug).eq("is_published", true).maybeSingle();
  if (error) {
    console.error("[pack] Supabase query failed:", error.message);
    return getLocalPackDetails(false).find((p) => p.slug === slug) ?? null;
  }
  if (!data) return null;
  const pack = await withItems(rowToSummary(data as unknown as PackRow));
  return pack.items.length > 0 ? pack : null;
}

/** A creator's public packs, newest first. */
export async function getPacksByCreator(creatorId: string): Promise<PackListItem[]> {
  const supabase = await createSupabasePublicClient();
  if (!supabase) {
    return getLocalPackDetails(localMode())
      .filter((p) => p.creator.id === creatorId)
      .map(toPackSummary)
      .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  }
  const { data, error } = await supabase
    .from("packs")
    .select(PACK_COLUMNS)
    .eq("creator_id", creatorId)
    .eq("is_published", true)
    .order("created_at", { ascending: false })
    .limit(48);
  if (error || !data) {
    if (error) console.error("[packs] creator packs failed:", error.message);
    return seedFallback().packs.filter((p) => p.creator.id === creatorId);
  }
  return (data as unknown as PackRow[]).map(rowToSummary).filter((p) => p.itemCount > 0);
}

/** Packs that include a project as a preview (project page "In packs"). */
export async function getPacksWithProject(projectId: string): Promise<PackListItem[]> {
  const supabase = await createSupabasePublicClient();
  if (!supabase) {
    return getLocalPackDetails(localMode())
      .filter((p) => p.itemIds.includes(projectId))
      .map(toPackSummary);
  }
  const { data: links, error } = await supabase.from("pack_items").select("pack_id").eq("project_id", projectId).limit(12);
  if (error || !links?.length) return [];
  const { data } = await supabase.from("packs").select(PACK_COLUMNS).in("id", links.map((l) => l.pack_id)).eq("is_published", true);
  return ((data ?? []) as unknown as PackRow[]).map(rowToSummary);
}

/** Public packs by id, in the order given (search). */
export async function getPacksByIds(ids: string[]): Promise<PackListItem[]> {
  if (ids.length === 0) return [];
  const supabase = await createSupabasePublicClient();
  let all: PackListItem[];
  if (!supabase) {
    all = getLocalPackDetails(localMode()).map(toPackSummary);
  } else {
    const { data, error } = await supabase.from("packs").select(PACK_COLUMNS).in("id", ids).eq("is_published", true);
    if (error) console.error("[search] pack lookup failed:", error.message);
    all = ((data ?? []) as unknown as PackRow[]).map(rowToSummary);
  }
  const byId = new Map(all.map((p) => [p.id, p]));
  return ids.map((id) => byId.get(id)).filter((p): p is PackListItem => !!p);
}

/** The signed-in user's own pack for the edit form (RLS: owners see their own, even hidden). */
export async function getOwnPack(userId: string, slug: string): Promise<(PackListItem & { itemIds: string[]; description: string; licenseNotes: string; coverImagePath: string }) | null> {
  const mode = getBackendMode();
  if (mode === "local") {
    const p = [...localStore().packs.values()].find((x) => x.slug === slug && x.creatorId === userId);
    if (!p) return null;
    const detail = getLocalPackDetails(true).find((d) => d.id === p.id);
    if (detail) return { ...toPackSummary(detail), itemIds: p.itemIds, description: p.description, licenseNotes: p.licenseNotes, coverImagePath: p.coverImagePath };
    return null;
  }
  if (mode !== "supabase") return null;
  const client = (await createSupabaseServerClient()) as SupabaseClient | null;
  if (!client) return null;
  const { data } = await client.from("packs").select(PACK_COLUMNS).eq("slug", slug).eq("creator_id", userId).maybeSingle();
  return data ? rowToSummary(data as unknown as PackRow) : null;
}
