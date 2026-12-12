import type { SupabaseClient } from "@supabase/supabase-js";
import type { CronJob } from "./config";
import type { CronRun, CronRunLog } from "./runs";

/** In-memory run log (local demo backend + tests). */
const KEY = "__auxdropCronRuns";
type G = typeof globalThis & { [KEY]?: CronRun[] };

export function resetLocalCronRuns() {
  (globalThis as G)[KEY] = undefined;
}

export function createLocalCronRunLog(now: () => number = Date.now): CronRunLog {
  const rows = () => ((globalThis as G)[KEY] ??= []);
  let seq = 0;
  return {
    async start(job, trigger) {
      const id = `${now()}-${++seq}-${Math.random().toString(36).slice(2, 8)}`;
      rows().unshift({ id, job, trigger, status: "running", startedAt: new Date(now()).toISOString(), finishedAt: null, stats: {}, error: null });
      return id;
    },
    async finish(id, status, stats, error = null) {
      const r = rows().find((x) => x.id === id);
      if (r) Object.assign(r, { status, stats, error, finishedAt: new Date(now()).toISOString() });
    },
    async recent({ job, limit }) {
      return rows()
        .filter((r) => !job || r.job === job)
        .slice(0, limit)
        .map((r) => ({ ...r }));
    },
    async purge(days) {
      const cutoff = now() - days * 86_400_000;
      (globalThis as G)[KEY] = rows().filter((r) => Date.parse(r.startedAt) >= cutoff);
    },
  };
}

/**
 * Supabase run log. Writes need the secret-key client; reads work for admins
 * through RLS. Every call swallows errors (e.g. before the migration is applied).
 */
export function createSupabaseCronRunLog(db: SupabaseClient): CronRunLog {
  const warn = (what: string, msg: string) => console.warn(`[cron] run log ${what} skipped: ${msg}`);
  return {
    async start(job, trigger) {
      const { data, error } = await db.from("marketing_cron_runs").insert({ job, trigger }).select("id").single();
      if (error) {
        warn("start", error.message);
        return null;
      }
      return String((data as { id: number | string }).id);
    },
    async finish(id, status, stats, error = null) {
      if (!id) return;
      const res = await db
        .from("marketing_cron_runs")
        .update({ status, stats, error: error ? error.slice(0, 1000) : null, finished_at: new Date().toISOString() })
        .eq("id", id);
      if (res.error) warn("finish", res.error.message);
    },
    async recent({ job, limit }) {
      let q = db.from("marketing_cron_runs").select("*").order("started_at", { ascending: false }).limit(limit);
      if (job) q = q.eq("job", job);
      const { data, error } = await q;
      if (error) return [];
      return (data ?? []).map((r: Record<string, unknown>) => ({
        id: String(r.id),
        job: r.job as CronJob,
        trigger: r.trigger as CronRun["trigger"],
        status: r.status as CronRun["status"],
        startedAt: r.started_at as string,
        finishedAt: (r.finished_at as string | null) ?? null,
        stats: (r.stats as CronRun["stats"]) ?? {},
        error: (r.error as string | null) ?? null,
      }));
    },
    async purge(days) {
      const cutoff = new Date(Date.now() - days * 86_400_000).toISOString();
      const { error } = await db.from("marketing_cron_runs").delete().lt("started_at", cutoff);
      if (error) warn("purge", error.message);
    },
  };
}
