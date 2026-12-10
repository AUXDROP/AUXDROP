/**
 * Domain types shared by UI, seed data, and Supabase queries.
 * Column names in supabase/migrations/0001_init_auxdrop.sql map onto these
 * (snake_case in Postgres, camelCase here).
 */

export const PROJECT_CATEGORIES = [
  "sfx",
  "ui_audio",
  "ambience",
  "foley",
  "game_music",
  "adaptive_music",
  "implementation",
] as const;
export type ProjectCategory = (typeof PROJECT_CATEGORIES)[number];

export const CATEGORY_LABELS: Record<ProjectCategory, string> = {
  sfx: "SFX",
  ui_audio: "UI Audio",
  ambience: "Ambience",
  foley: "Foley",
  game_music: "Game Music",
  adaptive_music: "Adaptive Music",
  implementation: "Implementation",
};

export const AI_DISCLOSURES = ["Human-Performed", "AI-Assisted", "AI-Generated"] as const;
export type AiDisclosure = (typeof AI_DISCLOSURES)[number];

/** Game-audio roles first; the music roles stay selectable for existing profiles. */
export const CREATOR_ROLES = [
  "sound_designer",
  "composer",
  "audio_implementer",
  "foley_artist",
  "dialogue_editor",
  "mixing_engineer",
  "producer",
  "vocalist",
  "session_musician",
  "songwriter",
] as const;
export type CreatorRole = (typeof CREATOR_ROLES)[number];

export const ROLE_LABELS: Record<CreatorRole, string> = {
  audio_implementer: "Audio Implementer",
  foley_artist: "Foley Artist",
  dialogue_editor: "Dialogue Editor",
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

/** Technical facts a creator can declare about a project's audio (all optional). */
export const SAMPLE_RATES = [22050, 32000, 44100, 48000, 88200, 96000, 192000] as const;
export const BIT_DEPTHS = [16, 24, 32] as const;
export const CHANNEL_LAYOUTS = ["mono", "stereo", "quad", "5.1", "7.1", "ambisonic"] as const;
export type ChannelLayout = (typeof CHANNEL_LAYOUTS)[number];
export const CHANNEL_LABELS: Record<ChannelLayout, string> = {
  mono: "Mono",
  stereo: "Stereo",
  quad: "Quad",
  "5.1": "5.1 surround",
  "7.1": "7.1 surround",
  ambisonic: "Ambisonic",
};

/** Optional game credit + technical specs on a project (creator-declared, never verified by AUXDROP). */
export interface GameAudioDetails {
  gameTitle: string | null;
  studioName: string | null;
  gameUrl: string | null;
  toolsUsed: string[];
  loopable: boolean | null;
  sampleRateHz: number | null;
  bitDepth: number | null;
  channelLayout: ChannelLayout | null;
}

export const EMPTY_GAME_AUDIO: GameAudioDetails = {
  gameTitle: null,
  studioName: null,
  gameUrl: null,
  toolsUsed: [],
  loopable: null,
  sampleRateHz: null,
  bitDepth: null,
  channelLayout: null,
};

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

/**
 * One layer of a stem set (Stage 2 mixer). Stems are stored as audio_media
 * rows with variant 'stem' and are never part of the single-track player's
 * sources; the mixer loads them only when someone opens it.
 */
export interface StemSource {
  id: string;
  label: string;
  url: string;
  mimeType: string;
  durationSeconds: number;
  /** Layer order, 0-based. The intensity slider brings layers in by this order. */
  sortOrder: number;
  /** Starting level 0..1 (null = full). */
  defaultGain: number | null;
}

export const MAX_STEMS = 6;
export const MAX_STEM_SECONDS = 120;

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
  /** Creator-declared game credit + technical facts (shown "as described by the creator"). */
  gameAudio: GameAudioDetails;
  /** Number of mixer stems (0 = none). The stems themselves load on the project page only. */
  stemCount: number;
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
  stems: StemSource[];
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
  openToWork: boolean;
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
