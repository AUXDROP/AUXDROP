import "server-only";
import { getBackendMode, hasSupabaseSecretKey } from "../backend";
import { createSupabaseServerClient } from "../supabase/server";
import { createSupabaseAdminClient } from "../supabase/admin";
import { localStore } from "../local/store";
import { getLocalProjectDetails } from "../projects/local-source";
import { getLocalPackDetails } from "../packs/local-source";
import { getCreatorPlan } from "../commerce/queries";
import {
  METRIC_SUBJECT,
  buildAnalytics,
  type AnalyticsRange,
  type CreatorAnalytics,
  type InquiryPoint,
  type StatEvent,
  type StatMetric,
  type StatRow,
} from "./metrics";

const utcToday = () => new Date().toISOString().slice(0, 10);

/**
 * Adds one to a project's or pack's counter for today. Only published,
 * visible subjects count, and never the creator's own plays or views.
 * Stores no viewer identity. Returns whether a count was added.
 */
export async function recordStat(event: StatEvent, viewerId: string | null): Promise<boolean> {
  const mode = getBackendMode();
  if (mode === "local") return recordLocalStat(event, viewerId);
  if (mode !== "supabase" || !hasSupabaseSecretKey()) return false;
  const { data, error } = await createSupabaseAdminClient().rpc("record_creator_stat", {
    p_metric: event.metric,
    p_subject_id: event.id,
    p_viewer: viewerId,
  });
  if (error) {
    console.error("[analytics] record_creator_stat failed:", error.message);
    return false;
  }
  return data === true;
}

/** Local mirror of record_creator_stat(). */
export function recordLocalStat(event: StatEvent, viewerId: string | null, day = utcToday()): boolean {
  const owner =
    METRIC_SUBJECT[event.metric] === "project"
      ? getLocalProjectDetails(true).find((p) => p.id === event.id)?.creator.id
      : getLocalPackDetails(true).find((p) => p.id === event.id)?.creator.id;
  if (!owner || owner === viewerId) return false;
  const s = localStore().stats;
  const key = `${event.id}|${day}|${event.metric}`;
  const row = s.get(key) ?? { creatorId: owner, day, metric: event.metric, subjectId: event.id, count: 0 };
  row.count = Math.min(row.count + 1, 100_000);
  s.set(key, row);
  return true;
}

/**
 * The signed-in creator's analytics, or null when they aren't on Creator Pro
 * (server-side check; RLS on creator_stats_daily checks again).
 */
export async function getCreatorAnalytics(userId: string, range: AnalyticsRange, now = new Date()): Promise<CreatorAnalytics | null> {
  const plan = await getCreatorPlan(userId);
  if (!plan.isPro) return null;
  const since = new Date(now.getTime() - (range - 1) * 86_400_000).toISOString().slice(0, 10);
  const mode = getBackendMode();

  if (mode === "local") {
    const s = localStore();
    const rows: StatRow[] = [...s.stats.values()]
      .filter((r) => r.creatorId === userId && r.day >= since)
      .map(({ day, metric, subjectId, count }) => ({ day, metric, subjectId, count }));
    const inquiries: InquiryPoint[] = [...s.inquiries.values()]
      .filter((q) => q.recipientId === userId && q.createdAt.slice(0, 10) >= since)
      .map((q) => ({ day: q.createdAt.slice(0, 10), packId: q.packId }));
    const projects = getLocalProjectDetails(true)
      .filter((p) => p.creator.id === userId)
      .map((p) => ({ id: p.id, title: p.title, slug: p.slug }));
    const packs = getLocalPackDetails(true)
      .filter((p) => p.creator.id === userId)
      .map((p) => ({ id: p.id, title: p.title, slug: p.slug }));
    return buildAnalytics({ rows, inquiries, projects, packs }, range, now);
  }

  const client = mode === "supabase" ? await createSupabaseServerClient() : null;
  if (!client) return buildAnalytics({ rows: [], inquiries: [], projects: [], packs: [] }, range, now);
  const [stats, inquiries, projects, packs] = await Promise.all([
    client
      .from("creator_stats_daily")
      .select("day, metric, subject_id, count")
      .eq("creator_id", userId)
      .gte("day", since)
      .limit(20000),
    client
      .from("inquiries")
      .select("created_at, pack_id")
      .eq("recipient_id", userId)
      .gte("created_at", `${since}T00:00:00Z`)
      .limit(5000),
    client.from("projects").select("id, title, slug").eq("creator_id", userId).order("created_at", { ascending: false }).limit(500),
    client.from("packs").select("id, title, slug").eq("creator_id", userId).order("created_at", { ascending: false }).limit(200),
  ]);
  for (const r of [stats, inquiries, projects, packs]) if (r.error) console.error("[analytics] read failed:", r.error.message);
  return buildAnalytics(
    {
      rows: ((stats.data ?? []) as { day: string; metric: StatMetric; subject_id: string; count: number }[]).map((r) => ({
        day: r.day,
        metric: r.metric,
        subjectId: r.subject_id,
        count: Number(r.count),
      })),
      inquiries: ((inquiries.data ?? []) as { created_at: string; pack_id: string | null }[]).map((q) => ({
        day: new Date(q.created_at).toISOString().slice(0, 10),
        packId: q.pack_id,
      })),
      projects: (projects.data ?? []) as { id: string; title: string; slug: string }[],
      packs: (packs.data ?? []) as { id: string; title: string; slug: string }[],
    },
    range,
    now,
  );
}
