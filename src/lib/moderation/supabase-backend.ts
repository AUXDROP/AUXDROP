import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { limiter } from "../rate-limit";
import { publicStorageUrl } from "../storage-url";
import type { ReportReason, ReportStatus, ReportTarget } from "../validation/moderation";
import type { ProjectCategory } from "../types";
import { friendlyReportError, type AdminChallenge, type AdminReport, type ModerationBackend, type ReportTargetSummary } from "./service";

/**
 * Supabase ModerationBackend. Everything runs as the signed-in user, so RLS,
 * the report triggers, and the admin checks inside review_report() /
 * set_content_hidden() apply. No secret key is needed.
 */
export function createSupabaseModerationBackend(client: SupabaseClient, userId: string): ModerationBackend {
  let adminCache: boolean | null = null;

  const CHALLENGE_COLUMNS = `id, slug, title, prompt, rules, category, cover_image_path, starts_at, ends_at,
    allow_portfolio_promotion, entries:challenge_submissions ( count )`;
  interface Row {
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
  const toAdminChallenge = (r: Row): AdminChallenge => ({
    id: r.id,
    slug: r.slug,
    title: r.title,
    prompt: r.prompt,
    rules: r.rules,
    category: r.category,
    coverImagePath: r.cover_image_path,
    coverImageUrl: r.cover_image_path ? publicStorageUrl("project-artwork", r.cover_image_path) : null,
    startsAt: r.starts_at,
    endsAt: r.ends_at,
    allowPortfolioPromotion: r.allow_portfolio_promotion,
    entryCount: r.entries?.[0]?.count ?? 0,
  });

  const backend: ModerationBackend = {
    userId,
    async isAdmin() {
      if (adminCache !== null) return adminCache;
      const { data, error } = await client.rpc("is_admin");
      // Before migration 4 is applied the function doesn't exist: nobody is an admin.
      adminCache = !error && data === true;
      return adminCache;
    },
    checkReportRateLimit: () => limiter("report").check(`report:${userId}`).allowed,

    async insertReport(row) {
      const { data, error } = await client
        .from("moderation_reports")
        .insert({ ...row, reporter_id: userId })
        .select("id")
        .single();
      if (error || !data) {
        if (error) console.error("[report] insert failed:", error.message);
        return { ok: false, error: friendlyReportError(error?.message ?? "", error?.code) };
      }
      return { ok: true, id: data.id as string };
    },

    async listReports(status) {
      let q = client
        .from("moderation_reports")
        .select(
          "id, target_type, target_id, reason, details, status, resolution_note, created_at, reviewed_at, reporter:profiles!moderation_reports_reporter_id_fkey ( username )",
        )
        .order("created_at", { ascending: false })
        .limit(200);
      if (status !== "all") q = q.eq("status", status);
      const { data, error } = await q;
      if (error || !data) {
        if (error) console.error("[admin] reports query failed:", error.message);
        return [];
      }
      type R = {
        id: string;
        target_type: ReportTarget;
        target_id: string;
        reason: ReportReason;
        details: string;
        status: ReportStatus;
        resolution_note: string;
        created_at: string;
        reviewed_at: string | null;
        reporter: { username: string } | null;
      };
      const rows = data as unknown as R[];
      const ids = (t: ReportTarget) => [...new Set(rows.filter((r) => r.target_type === t).map((r) => r.target_id))];
      const targets = new Map<string, ReportTargetSummary>();

      const projectIds = ids("project");
      if (projectIds.length) {
        const { data: ps } = await client
          .from("projects")
          .select("id, slug, title, hidden_at, creator:profiles!projects_creator_id_fkey ( username )")
          .in("id", projectIds);
        for (const p of (ps ?? []) as unknown as { id: string; slug: string; title: string; hidden_at: string | null; creator: { username: string } | null }[]) {
          targets.set(`project:${p.id}`, { label: p.title, href: `/projects/${p.slug}`, ownerUsername: p.creator?.username ?? null, hidden: !!p.hidden_at });
        }
      }
      const profileIds = ids("profile");
      if (profileIds.length) {
        const { data: ps } = await client.from("profiles").select("id, username, display_name, hidden_at").in("id", profileIds);
        for (const p of (ps ?? []) as { id: string; username: string; display_name: string; hidden_at: string | null }[]) {
          targets.set(`profile:${p.id}`, { label: `${p.display_name} (@${p.username})`, href: `/u/${p.username}`, ownerUsername: p.username, hidden: !!p.hidden_at });
        }
      }
      const entryIds = ids("challenge_submission");
      if (entryIds.length) {
        const { data: es } = await client
          .from("challenge_submissions")
          .select("id, title, hidden_at, creator:profiles!challenge_submissions_creator_id_fkey ( username ), challenge:challenges ( slug )")
          .in("id", entryIds);
        for (const e of (es ?? []) as unknown as {
          id: string;
          title: string;
          hidden_at: string | null;
          creator: { username: string } | null;
          challenge: { slug: string } | null;
        }[]) {
          targets.set(`challenge_submission:${e.id}`, {
            label: e.title,
            href: e.challenge ? `/challenges/${e.challenge.slug}` : null,
            ownerUsername: e.creator?.username ?? null,
            hidden: !!e.hidden_at,
          });
        }
      }

      const packIds = ids("pack");
      if (packIds.length) {
        const { data: ks } = await client
          .from("packs")
          .select("id, slug, title, hidden_at, creator:profiles!packs_creator_id_fkey ( username )")
          .in("id", packIds);
        for (const k of (ks ?? []) as unknown as { id: string; slug: string; title: string; hidden_at: string | null; creator: { username: string } | null }[]) {
          targets.set(`pack:${k.id}`, { label: k.title, href: `/packs/${k.slug}`, ownerUsername: k.creator?.username ?? null, hidden: !!k.hidden_at });
        }
      }

      return rows.map(
        (r): AdminReport => ({
          id: r.id,
          targetType: r.target_type,
          targetId: r.target_id,
          reason: r.reason,
          details: r.details,
          status: r.status,
          resolutionNote: r.resolution_note ?? "",
          createdAt: r.created_at,
          reviewedAt: r.reviewed_at,
          reporterUsername: r.reporter?.username ?? null,
          target: targets.get(`${r.target_type}:${r.target_id}`) ?? null,
        }),
      );
    },

    async reviewReport(id, status, note) {
      const { error } = await client.rpc("review_report", { p_report_id: id, p_status: status, p_note: note });
      if (error) {
        console.error("[admin] review_report failed:", error.message);
        return { ok: false, error: /Admins only/.test(error.message) ? "Admins only." : "Couldn't update the report." };
      }
      return { ok: true };
    },

    async setHidden(targetType, targetId, hidden, reportId, note) {
      const { error } = await client.rpc("set_content_hidden", {
        p_target_type: targetType,
        p_target_id: targetId,
        p_hidden: hidden,
        p_report_id: reportId,
        p_note: note,
      });
      if (error) {
        console.error("[admin] set_content_hidden failed:", error.message);
        if (/Admins only/.test(error.message)) return { ok: false, error: "Admins only." };
        if (/not found/i.test(error.message)) return { ok: false, error: "Content not found." };
        return { ok: false, error: "Couldn't update the content." };
      }
      return { ok: true };
    },

    async listChallenges() {
      const { data, error } = await client.from("challenges").select(CHALLENGE_COLUMNS).order("ends_at", { ascending: false }).limit(200);
      if (error || !data) {
        if (error) console.error("[admin] challenges query failed:", error.message);
        return [];
      }
      return (data as unknown as Row[]).map(toAdminChallenge);
    },
    async getChallenge(id) {
      const { data } = await client.from("challenges").select(CHALLENGE_COLUMNS).eq("id", id).maybeSingle();
      return data ? toAdminChallenge(data as unknown as Row) : null;
    },
    async slugTaken(slug, exceptId) {
      let q = client.from("challenges").select("id").eq("slug", slug);
      if (exceptId) q = q.neq("id", exceptId);
      const { data } = await q.limit(1);
      return (data?.length ?? 0) > 0;
    },
    async insertChallenge(row) {
      const { data, error } = await client.from("challenges").insert(row).select("id, slug").single();
      if (error || !data) return { ok: false, error: challengeError(error?.message ?? "", error?.code) };
      return { ok: true, id: data.id as string, slug: data.slug as string };
    },
    async updateChallenge(id, row) {
      const { data, error } = await client.from("challenges").update(row).eq("id", id).select("id, slug").maybeSingle();
      if (error) return { ok: false, error: challengeError(error.message, error.code) };
      if (!data) return { ok: false, error: "Admins only." };
      return { ok: true, id: data.id as string, slug: data.slug as string };
    },
    async deleteChallenge(id) {
      const { data, error } = await client.from("challenges").delete().eq("id", id).select("id");
      if (error) return { ok: false, error: "Couldn't delete the challenge." };
      if (!data?.length) return { ok: false, error: "This challenge has entries, so it can't be deleted." };
      return { ok: true };
    },
    async removePackLabel(deliverableId, note) {
      const { error } = await client.rpc("remove_pack_label", { p_deliverable_id: deliverableId, p_note: note });
      if (error) {
        console.error("[admin] remove_pack_label failed:", error.message);
        if (/Admins only/.test(error.message)) return { ok: false, error: "Admins only." };
        return { ok: false, error: /not found|uuid/i.test(error.message) ? "Label not found." : "Couldn't remove the label." };
      }
      return { ok: true };
    },
  };
  return backend;
}

function challengeError(message: string, code?: string): string {
  console.error("[admin] challenge write failed:", message);
  if (code === "23505") return "Another challenge uses that URL.";
  if (/row-level security/i.test(message)) return "Admins only.";
  if (code === "23514") return "Check the dates and text lengths.";
  return "Couldn't save the challenge.";
}
