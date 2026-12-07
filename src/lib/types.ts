/**
 * Domain types shared by UI, seed data, and Supabase queries.
 * Column names in supabase/migrations/0001_init_auxdrop.sql map onto these
 * (snake_case in Postgres, camelCase here).
 */

export const PROJECT_CATEGORIES = [
  "beat_production",
  "mixing_mastering",
  "sound_design",
  "film_game_audio",
  "vocals",
  "session",
] as const;
export type ProjectCategory = (typeof PROJECT_CATEGORIES)[number];

export const CATEGORY_LABELS: Record<ProjectCategory, string> = {
  beat_production: "Beat Production",
  mixing_mastering: "Mixing & Mastering",
  sound_design: "Sound Design",
  film_game_audio: "Film & Game Audio",
  vocals: "Vocals",
  session: "Session",
};

export const AI_DISCLOSURES = ["Human-Performed", "AI-Assisted", "AI-Generated"] as const;
export type AiDisclosure = (typeof AI_DISCLOSURES)[number];

export const CREATOR_ROLES = [
  "producer",
  "mixing_engineer",
  "sound_designer",
  "composer",
  "vocalist",
  "session_musician",
  "songwriter",
] as const;
export type CreatorRole = (typeof CREATOR_ROLES)[number];

export const ROLE_LABELS: Record<CreatorRole, string> = {
  producer: "Producer",
  mixing_engineer: "Mixing Engineer",
  sound_designer: "Sound Designer",
  composer: "Composer",
  vocalist: "Vocalist",
  session_musician: "Session Musician",
  songwriter: "Songwriter",
};

export const AUDIO_VARIANTS = ["primary", "comparison_a", "comparison_b"] as const;
export type AudioVariant = (typeof AUDIO_VARIANTS)[number];

export const SORT_OPTIONS = ["trending", "latest"] as const;
export type SortOption = (typeof SORT_OPTIONS)[number];

export interface CreatorSummary {
  id: string;
  username: string;
  displayName: string;
  roles: CreatorRole[];
}

export interface AudioSource {
  id: string;
  variant: AudioVariant;
  label: string;
  url: string;
  mimeType: string;
  durationSeconds: number;
}

export interface ProjectCredit {
  creditedName: string;
  roleLabel: string;
  creditedUsername?: string;
}

export interface ExploreProject {
  id: string;
  slug: string;
  title: string;
  description: string;
  category: ProjectCategory;
  genres: string[];
  bpm: number | null;
  aiDisclosure: AiDisclosure;
  coverImageUrl: string;
  createdAt: string;
  playsCount: number;
  creator: CreatorSummary;
  audio: AudioSource[];
  credits: ProjectCredit[];
}

/** The track the audio player loads: a project plus its playable sources. */
export interface PlayableTrack {
  id: string;
  title: string;
  creatorName: string;
  coverImageUrl: string;
  sources: AudioSource[];
}

export interface ExternalLink {
  label: string;
  url: string;
}

/** Everything the project detail page shows. */
export interface ProjectDetail extends ExploreProject {
  productionNotes: string;
  daw: string | null;
  externalLinks: ExternalLink[];
}

export interface CreatorProfile {
  id: string;
  username: string;
  displayName: string;
  bio: string;
  location: string | null;
  avatarUrl: string | null;
  bannerUrl: string | null;
  roles: CreatorRole[];
  externalLinks: ExternalLink[];
}

/** A row in the /creators directory. */
export interface CreatorDirectoryEntry extends CreatorProfile {
  projectCount: number;
  /** Profile creation time (for the "Newest" sort). */
  createdAt: string;
  recentCoverUrls: string[];
}

export type ChallengeStatus = "upcoming" | "open" | "closed";

export interface Challenge {
  id: string;
  slug: string;
  title: string;
  prompt: string;
  rules: string;
  category: ProjectCategory;
  coverImageUrl: string | null;
  startsAt: string;
  endsAt: string;
  allowPortfolioPromotion: boolean;
  entryCount: number;
}

export interface ChallengeEntry {
  id: string;
  challengeId: string;
  title: string;
  notes: string;
  aiDisclosure: AiDisclosure;
  createdAt: string;
  creator: CreatorSummary & { avatarUrl: string | null };
  audio: AudioSource;
  /** Slug of the portfolio project made from this entry, if any. */
  promotedProjectSlug: string | null;
  /** Present when listing a creator's entries across challenges. */
  challenge?: { slug: string; title: string };
}

/** One result row on /search. */
export type SearchHit =
  | { kind: "project"; score: number; project: ExploreProject }
  | { kind: "creator"; score: number; creator: CreatorProfile };

/** The signed-in user as the app sees them (from Supabase Auth or the local demo backend). */
export interface SessionUser {
  id: string;
  email: string;
  username: string;
  displayName: string;
}
