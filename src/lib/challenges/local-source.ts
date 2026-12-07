/**
 * Challenges for the no-Supabase backends: the seed challenges (windows
 * relative to server start, like seed.sql uses now()) plus entries from the
 * seed and, in "local" mode, the in-memory store.
 */
import type { Challenge, ChallengeEntry, CreatorProfile } from "../types";
import {
  SEED_CHALLENGES,
  SEED_CHALLENGE_ENTRIES,
  SEED_CREATORS,
  seedChallengeCoverPath,
  seedEntryAudioPath,
} from "../seed/data";
import { localStore } from "../local/store";
import { publicStorageUrl } from "../storage-url";

const DAY = 24 * 60 * 60 * 1000;
const HOUR = 60 * 60 * 1000;
/** Captured once per server process so windows don't drift while it runs. */
const BASE = Date.now();

export function seedChallengeRows(): Omit<Challenge, "entryCount">[] {
  return SEED_CHALLENGES.map((c) => ({
    id: c.id,
    slug: c.slug,
    title: c.title,
    prompt: c.prompt,
    rules: c.rules,
    category: c.category,
    coverImageUrl: seedChallengeCoverPath(c),
    startsAt: new Date(BASE + c.startsInDays * DAY).toISOString(),
    endsAt: new Date(BASE + c.endsInDays * DAY).toISOString(),
    allowPortfolioPromotion: c.allowPortfolioPromotion,
  }));
}

export interface LocalEntryRow {
  id: string;
  challengeId: string;
  creatorId: string;
  title: string;
  notes: string;
  aiDisclosure: ChallengeEntry["aiDisclosure"];
  audioUrl: string;
  mimeType: string;
  durationSeconds: number;
  audioLabel: string | null;
  promotedProjectId: string | null;
  createdAt: string;
}

export function localEntryRows(includeLocal: boolean): LocalEntryRow[] {
  const start = new Map(SEED_CHALLENGES.map((c) => [c.id, c.startsInDays]));
  const seed: LocalEntryRow[] = SEED_CHALLENGE_ENTRIES.map((e) => ({
    id: e.id,
    challengeId: e.challengeId,
    creatorId: e.creatorId,
    title: e.title,
    notes: e.notes,
    aiDisclosure: e.aiDisclosure,
    audioUrl: seedEntryAudioPath(e),
    mimeType: "audio/mpeg",
    durationSeconds: e.durationSeconds,
    audioLabel: null,
    promotedProjectId: null,
    createdAt: new Date(BASE + (start.get(e.challengeId) ?? 0) * DAY + e.enteredAfterHours * HOUR).toISOString(),
  }));
  if (!includeLocal) return seed;
  const local = [...localStore().submissions.values()].map((s) => ({
    id: s.id,
    challengeId: s.challengeId,
    creatorId: s.creatorId,
    title: s.title,
    notes: s.notes,
    aiDisclosure: s.aiDisclosure,
    audioUrl: publicStorageUrl("challenge-audio", s.audioStoragePath),
    mimeType: s.mimeType,
    durationSeconds: s.durationSeconds,
    audioLabel: s.audioLabel,
    promotedProjectId: s.promotedProjectId,
    createdAt: s.createdAt,
  }));
  return [...local, ...seed];
}

export function toChallengeEntry(
  r: LocalEntryRow,
  creators: Map<string, CreatorProfile>,
  projectSlugs: Map<string, string>,
): ChallengeEntry | null {
  const c = creators.get(r.creatorId);
  if (!c) return null;
  return {
    id: r.id,
    challengeId: r.challengeId,
    title: r.title,
    notes: r.notes,
    aiDisclosure: r.aiDisclosure,
    createdAt: r.createdAt,
    creator: { id: c.id, username: c.username, displayName: c.displayName, roles: c.roles, avatarUrl: c.avatarUrl },
    audio: {
      id: `${r.id}:entry`,
      variant: "primary",
      label: r.audioLabel ?? "Entry",
      url: r.audioUrl,
      mimeType: r.mimeType,
      durationSeconds: r.durationSeconds,
    },
    promotedProjectSlug: r.promotedProjectId ? (projectSlugs.get(r.promotedProjectId) ?? null) : null,
  };
}

export const SEED_CREATOR_IDS = new Set(SEED_CREATORS.map((c) => c.id));
