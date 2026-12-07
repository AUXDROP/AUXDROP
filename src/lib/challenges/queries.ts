import "server-only";
import type { AiDisclosure, Challenge, ChallengeEntry, CreatorProfile, CreatorRole, ProjectCategory } from "../types";
import { getBackendMode } from "../backend";
import { createSupabasePublicClient } from "../supabase/server";
import { publicStorageUrl } from "../storage-url";
import { getLocalCreatorProfiles, getLocalProjectDetails } from "../projects/local-source";
import { profileImageUrl } from "../projects/queries";
import { localEntryRows, localChallengeRows, toChallengeEntry } from "./local-source";
import { sortChallenges } from "./status";

const CHALLENGE_COLUMNS = `id, slug, title, prompt, rules, category, cover_image_path, starts_at, ends_at,
  allow_portfolio_promotion, entries:challenge_submissions ( count )`;

const ENTRY_COLUMNS = `id, challenge_id, title, notes, ai_disclosure, audio_storage_path, mime_type, duration_seconds, audio_label,
  promoted_project_id, created_at,
  creator:profiles!challenge_submissions_creator_id_fkey ( id, username, display_name, roles, avatar_url ),
  project:projects!challenge_submissions_promoted_project_id_fkey ( slug ),
  challenge:challenges ( slug, title )`;

const MAX_ENTRIES = 200;

interface ChallengeRow {
  id: string;
  slug: string;
  title: string;
  prompt: string;
  rules: string;
  category: ProjectCategory;
  cover_image_path: string | null;
  starts_at: string;
  ends_at: string;
  allow_portfolio_promotion: boolean;
  entries: { count: number }[];
}

interface EntryRow {
  id: string;
  challenge_id: string;
  title: string;
  notes: string;
  ai_disclosure: AiDisclosure;
  audio_storage_path: string;
  mime_type: string;
  duration_seconds: number;
  audio_label: string | null;
  promoted_project_id: string | null;
  created_at: string;
  creator: { id: string; username: string; display_name: string; roles: CreatorRole[]; avatar_url: string | null };
  project: { slug: string } | null;
  challenge: { slug: string; title: string } | null;
}

const toChallenge = (r: ChallengeRow): Challenge => ({
  id: r.id,
  slug: r.slug,
  title: r.title,
  prompt: r.prompt,
  rules: r.rules,
  category: r.category,
  coverImageUrl: r.cover_image_path ? publicStorageUrl("project-artwork", r.cover_image_path) : null,
  startsAt: r.starts_at,
  endsAt: r.ends_at,
  allowPortfolioPromotion: r.allow_portfolio_promotion,
  entryCount: r.entries?.[0]?.count ?? 0,
});

const toEntry = (r: EntryRow): ChallengeEntry => ({
  id: r.id,
  challengeId: r.challenge_id,
  title: r.title,
  notes: r.notes,
  aiDisclosure: r.ai_disclosure,
  createdAt: r.created_at,
  creator: {
    id: r.creator.id,
    username: r.creator.username,
    displayName: r.creator.display_name,
    roles: r.creator.roles,
    avatarUrl: profileImageUrl(r.creator.avatar_url),
  },
  audio: {
    id: `${r.id}:entry`,
    variant: "primary",
    label: r.audio_label ?? "Entry",
    url: publicStorageUrl("challenge-audio", r.audio_storage_path),
    mimeType: r.mime_type,
    durationSeconds: r.duration_seconds,
  },
  promotedProjectSlug: r.project?.slug ?? null,
  challenge: r.challenge ?? undefined,
});

// ---------------------------------------------------------------------------
// Local (no Supabase) read model
// ---------------------------------------------------------------------------

function localModel() {
  const includeLocal = getBackendMode() === "local";
  const rows = localEntryRows(includeLocal);
  const creators = new Map<string, CreatorProfile>(getLocalCreatorProfiles(includeLocal).map((c) => [c.id, c]));
  const slugs = new Map(getLocalProjectDetails(includeLocal).map((p) => [p.id, p.slug]));
  const challenges = localChallengeRows().map((c) => ({ ...c, entryCount: rows.filter((r) => r.challengeId === c.id).length }));
  const bySlugId = new Map(challenges.map((c) => [c.id, { slug: c.slug, title: c.title }]));
  const entries = rows
    .map((r) => toChallengeEntry(r, creators, slugs))
    .filter((e): e is ChallengeEntry => e !== null)
    .map((e) => ({ ...e, challenge: bySlugId.get(e.challengeId) }))
    .sort((a, b) => b.createdAt.localeCompare(a.createdAt));
  return { challenges, entries };
}

// ---------------------------------------------------------------------------

/** All challenges in spotlight order (open → upcoming → closed). */
export async function listChallenges(): Promise<Challenge[]> {
  const supabase = await createSupabasePublicClient();
  if (!supabase) return sortChallenges(localModel().challenges);
  const { data, error } = await supabase.from("challenges").select(CHALLENGE_COLUMNS).order("ends_at", { ascending: false }).limit(100);
  if (error || !data) {
    // Like Explore: an unreachable or not-yet-migrated database serves seed data.
    console.error("[challenges] Supabase query failed, serving seed data:", error?.message);
    return sortChallenges(localModel().challenges);
  }
  return sortChallenges((data as unknown as ChallengeRow[]).map(toChallenge));
}

/** One challenge with its entries (newest first). */
export async function getChallengeBySlug(slug: string): Promise<{ challenge: Challenge; entries: ChallengeEntry[] } | null> {
  const supabase = await createSupabasePublicClient();
  if (!supabase) return localChallenge(slug);
  const { data, error } = await supabase.from("challenges").select(CHALLENGE_COLUMNS).eq("slug", slug).maybeSingle();
  if (error) {
    console.error("[challenge] Supabase query failed, serving seed data:", error.message);
    return localChallenge(slug);
  }
  if (!data) return null;
  const challenge = toChallenge(data as unknown as ChallengeRow);
  const { data: rows, error: e2 } = await supabase
    .from("challenge_submissions")
    .select(ENTRY_COLUMNS)
    .eq("challenge_id", challenge.id)
    .order("created_at", { ascending: false })
    .limit(MAX_ENTRIES);
  if (e2) console.error("[challenge] entries query failed:", e2.message);
  return { challenge, entries: ((rows ?? []) as unknown as EntryRow[]).map(toEntry) };
}

function localChallenge(slug: string): { challenge: Challenge; entries: ChallengeEntry[] } | null {
  const m = localModel();
  const challenge = m.challenges.find((c) => c.slug === slug);
  if (!challenge) return null;
  return { challenge, entries: m.entries.filter((e) => e.challengeId === challenge.id).slice(0, MAX_ENTRIES) };
}

/** A creator's challenge entries across all challenges, newest first. */
export async function getEntriesByCreator(creatorId: string): Promise<ChallengeEntry[]> {
  const supabase = await createSupabasePublicClient();
  if (!supabase) return localModel().entries.filter((e) => e.creator.id === creatorId);
  const { data, error } = await supabase
    .from("challenge_submissions")
    .select(ENTRY_COLUMNS)
    .eq("creator_id", creatorId)
    .order("created_at", { ascending: false })
    .limit(48);
  if (error) {
    console.error("[profile] entries query failed, serving seed data:", error.message);
    return localModel().entries.filter((e) => e.creator.id === creatorId);
  }
  return ((data ?? []) as unknown as EntryRow[]).map(toEntry);
}
