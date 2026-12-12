/**
 * In-memory backend used when Supabase is not configured (BackendMode "local").
 * Lets the full auth → publish → project → profile flow run in local dev and in
 * the Playwright suite without credentials. Data lives in server memory and is
 * lost on restart. Never used when Supabase keys are present.
 */
import { randomBytes } from "node:crypto";
import type {
  AiDisclosure,
  AudioVariant,
  CommissionStatus,
  OrderKind,
  OrderStatus,
  DisputeOutcome,
  PaymentMode,
  PlanStatus,
  CreatorRole,
  EngineTarget,
  ExternalLink,
  GameAudioDetails,
  InquiryEmailStatus,
  InquiryKind,
  LicenseType,
  PackFileFormat,
  ProjectCategory,
} from "../types";

export interface LocalUser {
  id: string;
  email: string;
  passwordHash: string;
  createdAt: string;
}

export interface LocalProfile {
  id: string;
  username: string;
  displayName: string;
  bio: string;
  location: string | null;
  roles: CreatorRole[];
  externalLinks: ExternalLink[];
  /** Storage paths in project-artwork (same rule as profiles.avatar_url / banner_url). */
  avatarPath?: string | null;
  bannerPath?: string | null;
  openToWork: boolean;
  hourlyRateUsd?: number | null;
  createdAt: string;
}

export interface LocalAudio {
  id: string;
  /** Defaults to project-audio; promoted challenge entries reuse challenge-audio. */
  bucket?: "project-audio" | "challenge-audio";
  variant: AudioVariant;
  label: string;
  storagePath: string;
  mimeType: string;
  fileSizeBytes: number;
  durationSeconds: number;
  peaks?: number[] | null;
  loop?: { start: number; end: number } | null;
}

/** A mixer stem (audio_media variant 'stem'). */
export interface LocalStem extends Omit<LocalAudio, "variant" | "bucket" | "peaks" | "loop"> {
  sortOrder: number;
  defaultGain: number | null;
}

export interface LocalProject {
  id: string;
  creatorId: string;
  slug: string;
  title: string;
  description: string;
  productionNotes: string;
  category: ProjectCategory;
  genres: string[];
  bpm: number | null;
  aiDisclosure: AiDisclosure;
  coverImagePath: string;
  externalLinks: ExternalLink[];
  daw: string | null;
  gameAudio: GameAudioDetails;
  createdAt: string;
  playsCount: number;
  sourceSubmissionId?: string | null;
  audio: LocalAudio[];
  stems?: LocalStem[];
  credits: { creditedName: string; roleLabel: string; creditedUsername?: string }[];
}

export interface LocalSubmission {
  id: string;
  challengeId: string;
  creatorId: string;
  title: string;
  notes: string;
  aiDisclosure: AiDisclosure;
  audioStoragePath: string;
  mimeType: string;
  fileSizeBytes: number;
  durationSeconds: number;
  audioLabel: string | null;
  promotedProjectId: string | null;
  createdAt: string;
}

export interface LocalObject {
  bytes: Uint8Array;
  contentType: string;
  ownerId: string;
  createdAt: number;
}

export interface LocalUploadLogEntry {
  userId: string;
  bucket: string;
  path: string;
  createdAt: number;
}

export interface LocalReport {
  id: string;
  reporterId: string | null;
  targetType: "project" | "profile" | "challenge_submission" | "pack";
  targetId: string;
  reason: string;
  details: string;
  status: "open" | "reviewing" | "resolved" | "dismissed";
  resolutionNote: string;
  reviewedBy: string | null;
  reviewedAt: string | null;
  createdAt: string;
}

/** Admin-created challenges, or admin edits of seed challenges (same id). */
export interface LocalChallenge {
  id: string;
  slug: string;
  title: string;
  prompt: string;
  rules: string;
  category: ProjectCategory;
  /** project-artwork path, or a /seed/ path; null = no cover. */
  coverImagePath: string | null;
  startsAt: string;
  endsAt: string;
  allowPortfolioPromotion: boolean;
}

export interface LocalModerationAction {
  adminId: string;
  action: string;
  targetType: string;
  targetId: string;
  detail: string;
  createdAt: string;
}

/** Mirrors public.packs + pack_items + pack_deliverables (migration 20261213000000). */
export interface LocalPack {
  id: string;
  creatorId: string;
  slug: string;
  title: string;
  summary: string;
  description: string;
  category: ProjectCategory;
  coverImagePath: string;
  storeUrl: string | null;
  priceLabel: string | null;
  /** AUXDROP price in cents (null = not sold here). */
  priceCents?: number | null;
  licenseType: LicenseType;
  licenseNotes: string;
  aiDisclosure: AiDisclosure;
  fileCount: number | null;
  fileFormats: PackFileFormat[];
  sampleRateHz: number | null;
  bitDepth: number | null;
  loopable: boolean | null;
  ucsNamed: boolean;
  itemIds: string[];
  deliverables: { id: string; target: EngineTarget; engineVersion: string; includes: string; testedOn: string }[];
  createdAt: string;
  updatedAt: string;
}

/** Mirrors public.inquiries. */
export interface LocalInquiry {
  id: string;
  senderId: string;
  recipientId: string;
  packId: string | null;
  kind: InquiryKind;
  studioName: string | null;
  projectUrl: string | null;
  subject: string;
  message: string;
  replyEmail: string;
  emailStatus: InquiryEmailStatus;
  readAt: string | null;
  createdAt: string;
}

/** Mirrors public.pack_files (migration 20261214000000). */
export interface LocalPackFile {
  id: string;
  packId: string;
  creatorId: string;
  storagePath: string;
  originalName: string;
  displayName: string;
  folder: string;
  ucsCatId: string | null;
  fileSizeBytes: number;
  durationSeconds: number;
  sampleRateHz: number;
  bitDepth: number;
  channels: number;
  loopable: boolean;
  loopStartSample: number | null;
  loopEndSample: number | null;
  sortOrder: number;
  bpm?: number | null;
  musicalKey?: string | null;
  tags?: string[];
  createdAt: string;
}

/** Mirrors public.orders. */
export interface LocalOrder {
  id: string;
  kind: OrderKind;
  buyerId: string | null;
  creatorId: string | null;
  packId: string | null;
  commissionId: string | null;
  title: string;
  amountCents: number;
  feeBps: number;
  platformFeeCents: number;
  creatorPayoutCents: number;
  status: OrderStatus;
  checkoutSessionId: string | null;
  paymentIntentId: string | null;
  licenseKey: string;
  createdAt: string;
  paidAt: string | null;
  /** Dispute (chargeback) fields, migration 20261215000000_order_disputes. */
  disputeId?: string | null;
  disputeStatus?: string | null;
  disputeOutcome?: DisputeOutcome | null;
  disputedAt?: string | null;
  disputeClosedAt?: string | null;
  transferReversedAt?: string | null;
}

/** Mirrors public.commissions (+ messages). */
export interface LocalCommission {
  id: string;
  studioId: string;
  creatorId: string;
  sourcePackId: string | null;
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
  messages: { id: string; authorId: string; body: string; createdAt: string }[];
}

export interface LocalStore {
  secret: string;
  users: Map<string, LocalUser>;
  profiles: Map<string, LocalProfile>;
  projects: Map<string, LocalProject>;
  submissions: Map<string, LocalSubmission>;
  objects: Map<string, LocalObject>;
  uploadLog: LocalUploadLogEntry[];
  // Slice 4 (mirrors migration 20261207120000_slice4_moderation_admin.sql)
  reports: Map<string, LocalReport>;
  /** Hidden content, keyed `${targetType}:${id}` (projects.hidden_at etc.). */
  hidden: Map<string, { hiddenAt: string; hiddenBy: string }>;
  challenges: Map<string, LocalChallenge>;
  deletedChallenges: Set<string>;
  moderationLog: LocalModerationAction[];
  // Stage 3 + 4
  packs: Map<string, LocalPack>;
  inquiries: Map<string, LocalInquiry>;
  /** `${blockerId}:${blockedId}` */
  inquiryBlocks: Set<string>;
  // Stage 5
  packFiles: Map<string, LocalPackFile>;
  orders: Map<string, LocalOrder>;
  payouts: Map<string, { stripeAccountId: string; chargesEnabled: boolean; payoutsEnabled: boolean; detailsSubmitted: boolean }>;
  plans: Map<string, { plan: "free" | "pro"; status: PlanStatus; stripeCustomerId: string | null; stripeSubscriptionId: string | null; currentPeriodEnd: string | null }>;
  commissions: Map<string, LocalCommission>;
  /** Mirrors public.creator_stats_daily, keyed `${subjectId}|${day}|${metric}`. No viewer identity. */
  stats: Map<string, LocalStatRow>;
  /** AUXDROP Studio (migration 20261219400000): plans, shortlist keyed `${studioId}:${creatorId}`, saved searches. */
  studioPlans: Map<string, { plan: "free" | "studio"; status: PlanStatus; stripeCustomerId: string | null; stripeSubscriptionId: string | null; currentPeriodEnd: string | null }>;
  studioShortlist: Map<string, { studioId: string; creatorId: string; note: string; createdAt: string }>;
  studioSavedSearches: Map<string, { id: string; studioId: string; name: string; scope: "creators" | "packs"; query: string; createdAt: string }>;
}

/** Mirrors a public.creator_stats_daily row (migration 20261216000000). */
export interface LocalStatRow {
  creatorId: string;
  day: string;
  metric: "play" | "audition" | "pack_view" | "store_click";
  subjectId: string;
  count: number;
}

/** Hard cap on bytes held in memory across all local uploads. */
export const LOCAL_STORAGE_BUDGET_BYTES = 512 * 1024 * 1024;

const KEY = Symbol.for("auxdrop.localStore");
type G = typeof globalThis & { [KEY]?: LocalStore };

export function localStore(): LocalStore {
  const g = globalThis as G;
  if (!g[KEY]) {
    g[KEY] = {
      secret: process.env.AUXDROP_LOCAL_SESSION_SECRET || randomBytes(32).toString("hex"),
      users: new Map(),
      profiles: new Map(),
      projects: new Map(),
      submissions: new Map(),
      objects: new Map(),
      uploadLog: [],
      reports: new Map(),
      hidden: new Map(),
      challenges: new Map(),
      deletedChallenges: new Set(),
      moderationLog: [],
      packs: new Map(),
      inquiries: new Map(),
      inquiryBlocks: new Set(),
      packFiles: new Map(),
      orders: new Map(),
      payouts: new Map(),
      plans: new Map(),
      commissions: new Map(),
      stats: new Map(),
      studioPlans: new Map(),
      studioShortlist: new Map(),
      studioSavedSearches: new Map(),
    };
  }
  // A dev server that started before Slice 4 keeps its old store across hot reloads.
  const st = g[KEY]!;
  st.reports ??= new Map();
  st.hidden ??= new Map();
  st.challenges ??= new Map();
  st.deletedChallenges ??= new Set();
  st.moderationLog ??= [];
  st.packs ??= new Map();
  st.inquiries ??= new Map();
  st.inquiryBlocks ??= new Set();
  st.packFiles ??= new Map();
  st.orders ??= new Map();
  st.payouts ??= new Map();
  st.plans ??= new Map();
  st.commissions ??= new Map();
  st.stats ??= new Map();
  st.studioPlans ??= new Map();
  st.studioShortlist ??= new Map();
  st.studioSavedSearches ??= new Map();
  return st;
}

/** Test helper: wipe all local data (keeps the session secret). */
export function resetLocalStore(): void {
  const s = localStore();
  s.users.clear();
  s.profiles.clear();
  s.projects.clear();
  s.submissions.clear();
  s.objects.clear();
  s.uploadLog.length = 0;
  s.reports.clear();
  s.hidden.clear();
  s.challenges.clear();
  s.deletedChallenges.clear();
  s.moderationLog.length = 0;
  s.packs.clear();
  s.inquiries.clear();
  s.inquiryBlocks.clear();
  s.packFiles.clear();
  s.orders.clear();
  s.payouts.clear();
  s.plans.clear();
  s.commissions.clear();
  s.stats.clear();
  s.studioPlans.clear();
  s.studioShortlist.clear();
  s.studioSavedSearches.clear();
}

export const hiddenKey = (targetType: string, id: string) => `${targetType}:${id}`;

/** Local mirror of the RLS rule: hidden rows (and anything by a hidden creator) are not public. */
export function isLocallyHidden(targetType: "project" | "profile" | "challenge_submission" | "pack", id: string, creatorId?: string): boolean {
  const h = localStore().hidden;
  if (h.size === 0) return false;
  if (h.has(hiddenKey(targetType, id))) return true;
  return !!creatorId && h.has(hiddenKey("profile", creatorId));
}

export const objectKey = (bucket: string, path: string) => `${bucket}:${path}`;

export function localObjectUrl(bucket: string, path: string): string {
  return `/api/local-media/${bucket}/${path.split("/").map(encodeURIComponent).join("/")}`;
}

export function localBytesUsed(): number {
  let total = 0;
  for (const o of localStore().objects.values()) total += o.bytes.byteLength;
  return total;
}
