/**
 * Reporting + admin moderation rules, independent of the backend (Supabase in
 * production, the in-memory backend in dev/tests). The database repeats every
 * rule (RLS, triggers, SECURITY DEFINER functions in migration 4), so these
 * checks are for clear messages, not the only line of defence.
 *
 * Admins: Supabase = rows in public.admin_users (added with SQL only);
 * local demo = usernames in AUXDROP_LOCAL_ADMINS (see local-backend.ts).
 */
import { randomBytes } from "node:crypto";
import { fieldErrors } from "../auth/schemas";
import { slugify } from "../validation/project";
import { storagePaths, validateImageFile } from "../validation/audio";
import {
  hideSchema,
  prepareCoverSchema,
  reportSchema,
  reviewSchema,
  saveChallengeSchema,
  type ChallengeInput,
  type ReportReason,
  type ReportStatus,
  type ReportTarget,
} from "../validation/moderation";
import { ARTWORK_BUCKET, verifyStoredImage, type PublishBackend, type Result, type UploadTarget } from "../publish/service";
import type { ProjectCategory } from "../types";

export interface ReportTargetSummary {
  label: string;
  /** Public page for the content (null when it no longer exists). */
  href: string | null;
  ownerUsername: string | null;
  hidden: boolean;
}

export interface AdminReport {
  id: string;
  targetType: ReportTarget;
  targetId: string;
  reason: ReportReason;
  details: string;
  status: ReportStatus;
  resolutionNote: string;
  createdAt: string;
  reviewedAt: string | null;
  reporterUsername: string | null;
  /** null when the content has been deleted since. */
  target: ReportTargetSummary | null;
}

export interface AdminChallenge {
  id: string;
  slug: string;
  title: string;
  prompt: string;
  rules: string;
  category: ProjectCategory;
  /** Raw project-artwork (or /seed/) path. */
  coverImagePath: string | null;
  coverImageUrl: string | null;
  startsAt: string;
  endsAt: string;
  allowPortfolioPromotion: boolean;
  entryCount: number;
}

export interface ChallengeRow {
  slug: string;
  title: string;
  prompt: string;
  rules: string;
  category: ProjectCategory;
  cover_image_path: string | null;
  starts_at: string;
  ends_at: string;
  allow_portfolio_promotion: boolean;
}

export interface ModerationBackend {
  userId: string;
  isAdmin(): Promise<boolean>;
  /** App-level limiter (20/hour, like the DB trigger). */
  checkReportRateLimit(): boolean;
  insertReport(row: { target_type: ReportTarget; target_id: string; reason: ReportReason; details: string }): Promise<Result<{ id: string }>>;
  listReports(status: ReportStatus | "all"): Promise<AdminReport[]>;
  reviewReport(id: string, status: ReportStatus, note: string): Promise<Result<object>>;
  setHidden(targetType: ReportTarget, targetId: string, hidden: boolean, reportId: string | null, note: string): Promise<Result<object>>;
  listChallenges(): Promise<AdminChallenge[]>;
  getChallenge(id: string): Promise<AdminChallenge | null>;
  /** Another challenge already uses this slug. */
  slugTaken(slug: string, exceptId?: string | null): Promise<boolean>;
  insertChallenge(row: ChallengeRow): Promise<Result<{ id: string; slug: string }>>;
  updateChallenge(id: string, row: ChallengeRow): Promise<Result<{ id: string; slug: string }>>;
  deleteChallenge(id: string): Promise<Result<object>>;
  /** Removes a creator-tested engine label (remove_pack_label(), logged). */
  removePackLabel(deliverableId: string, note: string): Promise<Result<object>>;
}

const NOT_ADMIN = { ok: false as const, error: "Admins only." };

function parseFail(error: Parameters<typeof fieldErrors>[0], fallback: string) {
  const fe = fieldErrors(error);
  return { ok: false as const, error: Object.values(fe)[0] ?? fallback, fieldErrors: fe };
}

// ---------------------------------------------------------------------------
// Reporting (any signed-in user)
// ---------------------------------------------------------------------------

export async function fileReport(backend: ModerationBackend, raw: unknown): Promise<Result<{ id: string }>> {
  const parsed = reportSchema.safeParse(raw);
  if (!parsed.success) return parseFail(parsed.error, "Check the form.");
  if (!backend.checkReportRateLimit()) {
    return { ok: false, error: "You've sent a lot of reports this hour. Try again later." };
  }
  const r = parsed.data;
  return backend.insertReport({ target_type: r.targetType, target_id: r.targetId, reason: r.reason, details: r.details });
}

/** Maps database errors from the report insert onto plain messages. */
export function friendlyReportError(message: string, code?: string): string {
  if (/Rate limit/i.test(message)) return "You've sent a lot of reports this hour. Try again later.";
  if (code === "23505" || /duplicate key|one_open_per_target/i.test(message)) {
    return "You've already reported this. We'll review it soon.";
  }
  if (/own content/i.test(message)) return "You can't report your own work.";
  if (/target not found/i.test(message)) return "That content no longer exists.";
  return "Couldn't send the report. Please try again.";
}

// ---------------------------------------------------------------------------
// Admin: reports
// ---------------------------------------------------------------------------

export async function reviewReport(backend: ModerationBackend, raw: unknown): Promise<Result<object>> {
  if (!(await backend.isAdmin())) return NOT_ADMIN;
  const parsed = reviewSchema.safeParse(raw);
  if (!parsed.success) return parseFail(parsed.error, "Check the form.");
  const { reportId, status, note } = parsed.data;
  return backend.reviewReport(reportId, status, note);
}

export async function setContentHidden(backend: ModerationBackend, raw: unknown): Promise<Result<object>> {
  if (!(await backend.isAdmin())) return NOT_ADMIN;
  const parsed = hideSchema.safeParse(raw);
  if (!parsed.success) return parseFail(parsed.error, "Check the form.");
  const { targetType, targetId, hidden, reportId, note } = parsed.data;
  return backend.setHidden(targetType, targetId, hidden, reportId, note);
}

// ---------------------------------------------------------------------------
// Admin: challenges
// ---------------------------------------------------------------------------

/** Cover images live in the admin's own project-artwork folder: <uid>/challenge-<random>-<file>. */
export async function prepareChallengeCover(
  mod: ModerationBackend,
  files: PublishBackend,
  raw: unknown,
): Promise<Result<{ target: UploadTarget }>> {
  if (!(await mod.isAdmin())) return NOT_ADMIN;
  const parsed = prepareCoverSchema.safeParse(raw);
  if (!parsed.success) return parseFail(parsed.error, "Check your artwork.");
  const { artwork } = parsed.data;
  const v = validateImageFile(artwork);
  if (!v.ok) return { ok: false, error: v.error, fieldErrors: { cover: v.error } };
  if (!files.checkRateLimit()) return { ok: false, error: "You've hit the hourly upload limit. Try again later." };
  const entry = {
    slot: "cover",
    bucket: ARTWORK_BUCKET,
    path: storagePaths.artwork(files.userId, `challenge-${randomBytes(4).toString("hex")}-${artwork.name}`),
  };
  const logged = await files.logUploads([entry]);
  if (!logged.ok) return logged;
  const [target] = await files.createUploadTargets([entry], [artwork.type]);
  return { ok: true, target: target! };
}

function toChallengeRow(c: ChallengeInput, slug: string, cover: string | null): ChallengeRow {
  return {
    slug,
    title: c.title,
    prompt: c.prompt,
    rules: c.rules,
    category: c.category,
    cover_image_path: cover,
    starts_at: new Date(c.startsAt).toISOString(),
    ends_at: new Date(c.endsAt).toISOString(),
    allow_portfolio_promotion: c.allowPortfolioPromotion,
  };
}

/** Create (id null) or edit a challenge. A new cover upload is verified from its file header. */
export async function saveChallenge(
  mod: ModerationBackend,
  files: PublishBackend | null,
  raw: unknown,
): Promise<Result<{ id: string; slug: string }>> {
  if (!(await mod.isAdmin())) return NOT_ADMIN;
  const parsed = saveChallengeSchema.safeParse(raw);
  if (!parsed.success) {
    const fe = fieldErrors(parsed.error);
    const flat = Object.fromEntries(Object.entries(fe).map(([k, v]) => [k.replace(/^challenge\./, ""), v]));
    return { ok: false, error: Object.values(flat)[0] ?? "Check the form.", fieldErrors: flat };
  }
  const { id, challenge, coverPath } = parsed.data;

  const existing = id ? await mod.getChallenge(id) : null;
  if (id && !existing) return { ok: false, error: "Challenge not found." };

  let cover = existing?.coverImagePath ?? null;
  if (coverPath === null) cover = null;
  if (typeof coverPath === "string" && coverPath !== existing?.coverImagePath) {
    const prefix = `${mod.userId}/challenge-`;
    if (!files || !coverPath.startsWith(prefix) || coverPath.includes("..") || coverPath.slice(mod.userId.length + 1).includes("/")) {
      return { ok: false, error: "Cover upload not found. Please try again.", fieldErrors: { cover: "Cover upload not found." } };
    }
    const img = await verifyStoredImage(files, coverPath, "Cover");
    if (!img.ok) {
      await files.remove(ARTWORK_BUCKET, [coverPath]).catch(() => {});
      return { ok: false, error: img.error, fieldErrors: { cover: img.error } };
    }
    cover = coverPath;
  }

  let slug = challenge.slug || slugify(challenge.title);
  if (await mod.slugTaken(slug, id)) {
    if (challenge.slug) return { ok: false, error: "Another challenge uses that URL.", fieldErrors: { slug: "Already in use" } };
    slug = slugify(challenge.title, randomBytes(2).toString("hex"));
  }

  const row = toChallengeRow(challenge, slug, cover);
  return id ? mod.updateChallenge(id, row) : mod.insertChallenge(row);
}

export async function deleteChallenge(mod: ModerationBackend, id: string): Promise<Result<object>> {
  if (!(await mod.isAdmin())) return NOT_ADMIN;
  const c = await mod.getChallenge(id);
  if (!c) return { ok: false, error: "Challenge not found." };
  if (c.entryCount > 0) return { ok: false, error: "This challenge has entries, so it can't be deleted. Edit its dates to close it instead." };
  return mod.deleteChallenge(id);
}

/** Admin: remove a misleading creator-tested label from a pack. */
export async function removePackLabel(mod: ModerationBackend, raw: unknown): Promise<Result<object>> {
  if (!(await mod.isAdmin())) return NOT_ADMIN;
  const r = raw as { deliverableId?: unknown; note?: unknown } | null;
  const id = typeof r?.deliverableId === "string" ? r.deliverableId : "";
  const note = typeof r?.note === "string" ? r.note.trim().slice(0, 900) : "";
  if (!id || id.length > 80) return { ok: false, error: "Label not found." };
  return mod.removePackLabel(id, note);
}
