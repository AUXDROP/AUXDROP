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
  /** Creator Pro (set only where discovery shows the Pro marker: search, directory, studios). */
  isPro?: boolean;
}

export interface AudioSource {
  id: string;
  variant: AudioVariant;
  label: string;
  url: string;
  mimeType: string;
  durationSeconds: number;
  /** Waveform peaks (0..100) computed at publish time; absent on older uploads. */
  peaks?: number[] | null;
  /** Loop region in seconds from the WAV smpl chunk; absent = loop the whole file. */
  loop?: { start: number; end: number } | null;
  /**
   * Loudness-normalized audition streams from the FFmpeg worker, when processed.
   * The single-track player prefers these; loops, stems, and the lab keep `url`
   * (the original file, sample-accurate).
   */
  stream?: { mp3: string; opus: string | null } | null;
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
  /** Project id for anonymous play counts (Creator Pro analytics); unset for challenge entries. */
  statsProjectId?: string;
  /** Set where the creator is open to work: the player bar shows the "Hire" drawer. */
  hire?: HireContext;
}

/** What the player's hire drawer needs to open a pre-filled Scout Desk request. */
export interface HireContext {
  username: string;
  displayName: string;
  signedIn: boolean;
  isSelf: boolean;
  /** The creator's hourly rate (USD), when they set one. */
  hourlyRateUsd?: number | null;
  projectTitle?: string | null;
  projectSlug?: string | null;
  packSlug?: string | null;
  packTitle?: string | null;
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
  /** Creator's own hourly rate in whole US dollars (1..1000); null/absent = not set. */
  hourlyRateUsd?: number | null;
  /** Creator Pro (set only where discovery shows the Pro marker). */
  isPro?: boolean;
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

// ---------------------------------------------------------------------------
// Stage 3: packs (listings that link out to the creator's own store)
// ---------------------------------------------------------------------------

export const LICENSE_TYPES = ["royalty_free_unlimited", "royalty_free_single_title", "custom"] as const;
export type LicenseType = (typeof LICENSE_TYPES)[number];
export const LICENSE_LABELS: Record<LicenseType, { label: string; hint: string }> = {
  royalty_free_unlimited: { label: "Royalty-free, unlimited commercial games", hint: "Use in any number of commercial games; no redistribution of the raw files." },
  royalty_free_single_title: { label: "Royalty-free, one game title", hint: "Use in one commercial game; a new license per extra title." },
  custom: { label: "Custom terms", hint: "Describe the terms below (at least 10 characters)." },
};

export const PACK_FILE_FORMATS = ["wav", "flac", "ogg", "mp3", "aiff"] as const;
export type PackFileFormat = (typeof PACK_FILE_FORMATS)[number];

/** Engines / middleware a creator can say they tested a pack's files in. */
export const ENGINE_TARGETS = ["unity", "unreal", "godot", "fmod", "wwise"] as const;
export type EngineTarget = (typeof ENGINE_TARGETS)[number];
export const ENGINE_LABELS: Record<EngineTarget, string> = {
  unity: "Unity",
  unreal: "Unreal Engine",
  godot: "Godot",
  fmod: "FMOD",
  wwise: "Wwise",
};

export const MAX_PACK_ITEMS = 12;

/** A creator-tested label. AUXDROP does not test files itself. */
export interface PackDeliverable {
  id: string;
  target: EngineTarget;
  engineVersion: string;
  includes: string;
  /** YYYY-MM-DD */
  testedOn: string;
}

export interface PackSummary {
  id: string;
  slug: string;
  title: string;
  summary: string;
  category: ProjectCategory;
  coverImageUrl: string;
  /** Creator's own store (https), or null when the pack is only sold on AUXDROP. */
  storeUrl: string | null;
  priceLabel: string | null;
  /** AUXDROP price in US cents: null = not sold here, 0 = free download. */
  priceCents: number | null;
  licenseType: LicenseType;
  aiDisclosure: AiDisclosure;
  fileCount: number | null;
  fileFormats: PackFileFormat[];
  sampleRateHz: number | null;
  bitDepth: number | null;
  loopable: boolean | null;
  ucsNamed: boolean;
  createdAt: string;
  creator: CreatorSummary;
  /** Number of preview projects. */
  itemCount: number;
  deliverables: PackDeliverable[];
}

export interface PackDetail extends PackSummary {
  description: string;
  licenseNotes: string;
  /** Preview projects in order (only the visible ones). */
  items: ProjectDetail[];
  /** Raw preview project ids in order (for the edit form). */
  itemIds: string[];
  /** project-artwork path of the cover (for the edit form). */
  coverImagePath: string;
  creatorOpenToWork: boolean;
}

// ---------------------------------------------------------------------------
// Stage 4: studio inquiries (contact only)
// ---------------------------------------------------------------------------

export const INQUIRY_KINDS = ["commission", "license", "question"] as const;
export type InquiryKind = (typeof INQUIRY_KINDS)[number];
export const INQUIRY_KIND_LABELS: Record<InquiryKind, string> = {
  commission: "Hire for a project",
  license: "License a pack or sound",
  question: "Question",
};

export type InquiryEmailStatus = "pending" | "sent" | "failed" | "not_configured";

export interface Inquiry {
  id: string;
  kind: InquiryKind;
  subject: string;
  message: string;
  studioName: string | null;
  projectUrl: string | null;
  /** Shown to the recipient only. */
  replyEmail: string;
  emailStatus: InquiryEmailStatus;
  readAt: string | null;
  createdAt: string;
  sender: { id: string; username: string; displayName: string };
  recipient: { id: string; username: string; displayName: string };
  pack: { slug: string; title: string } | null;
}

// ---------------------------------------------------------------------------
// Stage 5: selling on AUXDROP (hosted files, orders, payouts, Pro, Scout Desk)
// ---------------------------------------------------------------------------

/** A hosted WAV in a pack (public facts; the bucket itself is private). */
export interface PackFile {
  id: string;
  packId: string;
  originalName: string;
  displayName: string;
  /** Sub-folder inside the pack ("" = pack root). */
  folder: string;
  /** UCS category id (e.g. "UIClick"), used for UCS file names. */
  ucsCatId: string | null;
  fileSizeBytes: number;
  durationSeconds: number;
  sampleRateHz: number;
  bitDepth: number;
  channels: number;
  loopable: boolean;
  /** Loop points in samples, read from the WAV's smpl chunk. */
  loopStartSample: number | null;
  loopEndSample: number | null;
  sortOrder: number;
  /** Creator-declared (bulk metadata import); null/empty when unset. */
  bpm?: number | null;
  musicalKey?: string | null;
  tags?: string[];
}

export interface PackSale {
  priceCents: number | null;
  fileCount: number;
  totalBytes: number;
  loopCount: number;
  /** The creator's Stripe account can take payments. */
  sellerReady: boolean;
  feeBps: number;
}

export type OrderStatus = "pending" | "paid" | "refunded" | "failed" | "expired" | "disputed";
/** Stripe dispute statuses that close a dispute. Anything but "lost" restores access. */
export type DisputeOutcome = "won" | "lost" | "warning_closed" | "prevented";
export type OrderKind = "pack" | "commission";

export interface Order {
  id: string;
  kind: OrderKind;
  title: string;
  amountCents: number;
  feeBps: number;
  platformFeeCents: number;
  creatorPayoutCents: number;
  status: OrderStatus;
  /** Buyer only. */
  licenseKey: string;
  createdAt: string;
  paidAt: string | null;
  pack: { id: string; slug: string; title: string } | null;
  commissionId: string | null;
  buyer: { username: string; displayName: string } | null;
  creator: { username: string; displayName: string } | null;
}

export interface PayoutStatus {
  connected: boolean;
  chargesEnabled: boolean;
  payoutsEnabled: boolean;
  detailsSubmitted: boolean;
}

export type PlanStatus = "active" | "trialing" | "past_due" | "canceled" | "inactive";
export interface CreatorPlan {
  plan: "free" | "pro";
  status: PlanStatus;
  currentPeriodEnd: string | null;
  isPro: boolean;
  hasBillingAccount: boolean;
}

export const COMMISSION_STATUSES = ["requested", "quoted", "active", "delivered", "completed", "declined", "cancelled"] as const;
export type CommissionStatus = (typeof COMMISSION_STATUSES)[number];
export const COMMISSION_STATUS_LABELS: Record<CommissionStatus, string> = {
  requested: "Requested",
  quoted: "Quoted",
  active: "In progress",
  delivered: "Delivered",
  completed: "Completed",
  declined: "Declined",
  cancelled: "Cancelled",
};
export const COMMISSION_ACTIONS = ["quote", "decline", "cancel", "accept", "deliver", "request_changes", "complete"] as const;
export type CommissionAction = (typeof COMMISSION_ACTIONS)[number];
export type PaymentMode = "auxdrop" | "direct";

export interface CommissionMessage {
  id: string;
  authorId: string;
  authorName: string;
  body: string;
  createdAt: string;
}

export interface Commission {
  id: string;
  studio: { id: string; username: string; displayName: string };
  creator: { id: string; username: string; displayName: string };
  sourcePack: { slug: string; title: string } | null;
  title: string;
  brief: string;
  studioName: string | null;
  projectUrl: string | null;
  budgetMinCents: number | null;
  budgetMaxCents: number | null;
  deadline: string | null;
  status: CommissionStatus;
  quoteCents: number | null;
  quoteNote: string;
  quoteDue: string | null;
  paymentMode: PaymentMode | null;
  paidAt: string | null;
  deliveryNote: string;
  deliveryUrl: string | null;
  createdAt: string;
  updatedAt: string;
  messages: CommissionMessage[];
}
