import "server-only";
import { getSiteUrl } from "../../env";
import { getBackendMode, hasSupabaseSecretKey } from "../../backend";
import { createSupabaseAdminClient } from "../../supabase/admin";
import { createSupabaseServerClient } from "../../supabase/server";
import { serverMarketingBackend } from "../backend";
import { claudeDraft } from "./claude";
import type { CronJob } from "./config";
import { createLocalCronRunLog, createSupabaseCronRunLog } from "./run-log";
import { runCronJob, type CronRun, type CronRunLog, type RunResult, type RunTrigger } from "./runs";

/** Secret-key run log for the jobs (null when the database isn't connected). */
export function serverCronRunLog(): CronRunLog | null {
  const mode = getBackendMode();
  if (mode === "local") return createLocalCronRunLog();
  if (mode === "supabase" && hasSupabaseSecretKey()) return createSupabaseCronRunLog(createSupabaseAdminClient());
  return null;
}

/** Runs one job with the real fetch, Claude and Discord. Null when the database isn't connected. */
export async function runJobOnServer(job: CronJob, trigger: RunTrigger): Promise<RunResult | null> {
  const backend = serverMarketingBackend();
  const log = serverCronRunLog();
  if (!backend || !log) return null;
  return runCronJob(job, trigger, { backend, fetch, env: process.env, now: Date.now, claude: (p) => claudeDraft(p), site: getSiteUrl() }, log);
}

/** Recent runs for /admin/leads, read as the signed-in admin (RLS: is_admin()). */
export async function recentRunsForAdmin(limit = 12): Promise<CronRun[]> {
  if (getBackendMode() === "local") return createLocalCronRunLog().recent({ limit });
  const client = await createSupabaseServerClient();
  if (!client) return [];
  return createSupabaseCronRunLog(client).recent({ limit });
}
