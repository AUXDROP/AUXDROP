import "server-only";
import { getBackendMode } from "../backend";
import { createSupabasePublicClient } from "../supabase/server";
import { isLocalPro } from "../commerce/local-store";

/** Which of these creators are on Creator Pro (public, like the profile PRO badge). */
export async function getProCreatorIds(ids: string[]): Promise<Set<string>> {
  const unique = [...new Set(ids)].slice(0, 200);
  if (unique.length === 0) return new Set();
  if (getBackendMode() === "local") return new Set(unique.filter(isLocalPro));
  const client = await createSupabasePublicClient();
  if (!client) return new Set();
  const { data, error } = await client.rpc("pro_creator_ids", { p_ids: unique });
  if (error || !Array.isArray(data)) {
    // Before the migration is applied the function doesn't exist: no boost, same order as before.
    if (error) console.error("[pro] pro_creator_ids failed:", error.message);
    return new Set();
  }
  return new Set((data as (string | { pro_creator_ids: string })[]).map((r) => (typeof r === "string" ? r : r.pro_creator_ids)));
}
