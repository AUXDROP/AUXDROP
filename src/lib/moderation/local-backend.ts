/**
 * In-memory ModerationBackend (BackendMode "local"). Mirrors migration 4:
 * target must exist, no self-reports, one open report per reporter + target,
 * 20 reports/hour, admin-only review / hide / challenge edits, empty-only
 * challenge deletes, and an audit log.
 *
 * Admins: usernames listed in AUXDROP_LOCAL_ADMINS (comma-separated; a
 * trailing * matches a prefix, e.g. "e2eadmin*" for the Playwright suite).
 */
import { randomUUID } from "node:crypto";
import { hiddenKey, localStore, type LocalReport } from "../local/store";
import { SEED_CHALLENGE_ENTRIES, SEED_CREATORS, SEED_PACKS, SEED_PROJECTS } from "../seed/data";
import { limiter } from "../rate-limit";
import { localChallengeRows } from "../challenges/local-source";
import type { ReportTarget } from "../validation/moderation";
import type { AdminChallenge, AdminReport, ModerationBackend, ReportTargetSummary } from "./service";

const HOUR = 60 * 60 * 1000;
export const LOCAL_REPORTS_PER_HOUR = 20;

export function localAdminPatterns(env: NodeJS.ProcessEnv = process.env): string[] {
  return (env.AUXDROP_LOCAL_ADMINS ?? "")
    .split(",")
    .map((s) => s.trim().toLowerCase())
    .filter(Boolean);
}

export function isLocalAdminUsername(username: string, patterns = localAdminPatterns()): boolean {
  return patterns.some((p) => (p.endsWith("*") ? username.startsWith(p.slice(0, -1)) : username === p));
}

function usernameOf(id: string | null): string | null {
  if (!id) return null;
  return localStore().profiles.get(id)?.username ?? SEED_CREATORS.find((c) => c.id === id)?.username ?? null;
}

/** Raw lookup (ignores hiding) used for report targets. */
function findTarget(type: ReportTarget, id: string): { ownerId: string; label: string; href: string } | null {
  const s = localStore();
  if (type === "project") {
    const p = s.projects.get(id) ?? SEED_PROJECTS.find((x) => x.id === id);
    return p ? { ownerId: p.creatorId, label: p.title, href: `/projects/${p.slug}` } : null;
  }
  if (type === "profile") {
    const p = s.profiles.get(id) ?? SEED_CREATORS.find((x) => x.id === id);
    return p ? { ownerId: p.id, label: `${p.displayName} (@${p.username})`, href: `/u/${p.username}` } : null;
  }
  if (type === "pack") {
    const p = s.packs.get(id) ?? SEED_PACKS.find((x) => x.id === id);
    return p ? { ownerId: p.creatorId, label: p.title, href: `/packs/${p.slug}` } : null;
  }
  const e = s.submissions.get(id) ?? SEED_CHALLENGE_ENTRIES.find((x) => x.id === id);
  if (!e) return null;
  const ch = localChallengeRows().find((c) => c.id === e.challengeId);
  return { ownerId: e.creatorId, label: e.title, href: ch ? `/challenges/${ch.slug}` : "/challenges" };
}

function entryCounts(): Map<string, number> {
  const counts = new Map<string, number>();
  // Hidden entries still count: deleting the challenge would remove them.
  const all = [...SEED_CHALLENGE_ENTRIES.map((e) => e.challengeId), ...[...localStore().submissions.values()].map((e) => e.challengeId)];
  for (const id of all) counts.set(id, (counts.get(id) ?? 0) + 1);
  return counts;
}

export function createLocalModerationBackend(userId: string): ModerationBackend {
  const s = localStore();
  const log = (action: string, targetType: string, targetId: string, detail = "") =>
    s.moderationLog.push({ adminId: userId, action, targetType, targetId, detail, createdAt: new Date().toISOString() });

  const backend: ModerationBackend = {
    userId,
    async isAdmin() {
      const u = usernameOf(userId);
      return !!u && s.users.has(userId) && isLocalAdminUsername(u);
    },
    checkReportRateLimit: () => limiter("report").check(`report:${userId}`).allowed,

    async insertReport(row) {
      const target = findTarget(row.target_type, row.target_id);
      if (!target) return { ok: false, error: "That content no longer exists." };
      if (target.ownerId === userId) return { ok: false, error: "You can't report your own work." };
      const mine = [...s.reports.values()].filter((r) => r.reporterId === userId);
      if (mine.some((r) => r.targetType === row.target_type && r.targetId === row.target_id && (r.status === "open" || r.status === "reviewing"))) {
        return { ok: false, error: "You've already reported this. We'll review it soon." };
      }
      const since = Date.now() - HOUR;
      if (mine.filter((r) => Date.parse(r.createdAt) > since).length >= LOCAL_REPORTS_PER_HOUR) {
        return { ok: false, error: "You've sent a lot of reports this hour. Try again later." };
      }
      const id = randomUUID();
      s.reports.set(id, {
        id,
        reporterId: userId,
        targetType: row.target_type,
        targetId: row.target_id,
        reason: row.reason,
        details: row.details,
        status: "open",
        resolutionNote: "",
        reviewedBy: null,
        reviewedAt: null,
        createdAt: new Date().toISOString(),
      });
      return { ok: true, id };
    },

    async listReports(status) {
      return [...s.reports.values()]
        .filter((r) => status === "all" || r.status === status)
        .sort((a, b) => b.createdAt.localeCompare(a.createdAt))
        .slice(0, 200)
        .map((r): AdminReport => {
          const t = findTarget(r.targetType, r.targetId);
          const target: ReportTargetSummary | null = t
            ? { label: t.label, href: t.href, ownerUsername: usernameOf(t.ownerId), hidden: s.hidden.has(hiddenKey(r.targetType, r.targetId)) }
            : null;
          return {
            id: r.id,
            targetType: r.targetType,
            targetId: r.targetId,
            reason: r.reason as AdminReport["reason"],
            details: r.details,
            status: r.status,
            resolutionNote: r.resolutionNote,
            createdAt: r.createdAt,
            reviewedAt: r.reviewedAt,
            reporterUsername: usernameOf(r.reporterId),
            target,
          };
        });
    },

    async reviewReport(id, status, note) {
      if (!(await backend.isAdmin())) return { ok: false, error: "Admins only." };
      const r = s.reports.get(id);
      if (!r) return { ok: false, error: "Report not found." };
      r.status = status;
      r.resolutionNote = note.slice(0, 1000);
      r.reviewedBy = status === "open" ? null : userId;
      r.reviewedAt = status === "open" ? null : new Date().toISOString();
      log("report_status", "report", id, note ? `${status}: ${note}` : status);
      return { ok: true };
    },

    async setHidden(targetType, targetId, hidden, _reportId, note) {
      if (!(await backend.isAdmin())) return { ok: false, error: "Admins only." };
      if (!findTarget(targetType, targetId)) return { ok: false, error: "Content not found." };
      const key = hiddenKey(targetType, targetId);
      if (hidden) {
        s.hidden.set(key, { hiddenAt: new Date().toISOString(), hiddenBy: userId });
        for (const r of s.reports.values()) {
          if (r.targetType === targetType && r.targetId === targetId && (r.status === "open" || r.status === "reviewing")) {
            Object.assign<LocalReport, Partial<LocalReport>>(r, {
              status: "resolved",
              reviewedBy: userId,
              reviewedAt: new Date().toISOString(),
              resolutionNote: r.resolutionNote || "Content hidden",
            });
          }
        }
      } else {
        s.hidden.delete(key);
      }
      log(hidden ? "hide" : "unhide", targetType, targetId, note);
      return { ok: true };
    },

    async listChallenges() {
      const counts = entryCounts();
      return localChallengeRows()
        .map((c): AdminChallenge => {
          const own = s.challenges.get(c.id);
          return {
            ...c,
            coverImagePath: own ? own.coverImagePath : c.coverImageUrl,
            entryCount: counts.get(c.id) ?? 0,
          };
        })
        .sort((a, b) => b.endsAt.localeCompare(a.endsAt));
    },
    async getChallenge(id) {
      return (await backend.listChallenges()).find((c) => c.id === id) ?? null;
    },
    async slugTaken(slug, exceptId) {
      return localChallengeRows().some((c) => c.slug === slug && c.id !== exceptId);
    },
    async insertChallenge(row) {
      if (!(await backend.isAdmin())) return { ok: false, error: "Admins only." };
      if (await backend.slugTaken(row.slug)) return { ok: false, error: "Another challenge uses that URL." };
      const id = randomUUID();
      s.challenges.set(id, {
        id,
        slug: row.slug,
        title: row.title,
        prompt: row.prompt,
        rules: row.rules,
        category: row.category,
        coverImagePath: row.cover_image_path,
        startsAt: row.starts_at,
        endsAt: row.ends_at,
        allowPortfolioPromotion: row.allow_portfolio_promotion,
      });
      log("challenge_create", "challenge", id, row.slug);
      return { ok: true, id, slug: row.slug };
    },
    async updateChallenge(id, row) {
      if (!(await backend.isAdmin())) return { ok: false, error: "Admins only." };
      if (!localChallengeRows().some((c) => c.id === id)) return { ok: false, error: "Challenge not found." };
      if (await backend.slugTaken(row.slug, id)) return { ok: false, error: "Another challenge uses that URL." };
      s.challenges.set(id, {
        id,
        slug: row.slug,
        title: row.title,
        prompt: row.prompt,
        rules: row.rules,
        category: row.category,
        coverImagePath: row.cover_image_path,
        startsAt: row.starts_at,
        endsAt: row.ends_at,
        allowPortfolioPromotion: row.allow_portfolio_promotion,
      });
      log("challenge_update", "challenge", id, row.slug);
      return { ok: true, id, slug: row.slug };
    },
    async deleteChallenge(id) {
      if (!(await backend.isAdmin())) return { ok: false, error: "Admins only." };
      if ((entryCounts().get(id) ?? 0) > 0) return { ok: false, error: "This challenge has entries, so it can't be deleted." };
      const c = localChallengeRows().find((x) => x.id === id);
      if (!c) return { ok: false, error: "Challenge not found." };
      s.challenges.delete(id);
      s.deletedChallenges.add(id);
      log("challenge_delete", "challenge", id, c.slug);
      return { ok: true };
    },
    async removePackLabel(deliverableId, note) {
      if (!(await backend.isAdmin())) return { ok: false, error: "Admins only." };
      for (const p of s.packs.values()) {
        const d = p.deliverables.find((x) => x.id === deliverableId);
        if (d) {
          p.deliverables = p.deliverables.filter((x) => x.id !== deliverableId);
          log("label_remove", "pack", p.id, `${d.target} ${d.engineVersion}${note ? `: ${note}` : ""}`);
          return { ok: true };
        }
      }
      return { ok: false, error: "Label not found." };
    },
  };
  return backend;
}

