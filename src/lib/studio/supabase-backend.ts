import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { createSupabaseAdminClient } from "../supabase/admin";
import { profileImageUrl } from "../projects/queries";
import type { PlanStatus } from "../types";
import { isActiveStudio } from "./plan";
import type { SavedSearch, StoredStudioPlan, StudioBackend, StudioPlanStore } from "./service";

const NOT_STUDIO = "Shortlists and saved searches are part of AUXDROP Studio.";

function friendly(message: string | undefined): string {
  const m = message ?? "";
  if (/row-level security|permission denied/i.test(m)) return NOT_STUDIO;
  if (/Shortlist limit/i.test(m)) return "Your shortlist is full.";
  if (/Saved search limit/i.test(m)) return "Saved search limit reached.";
  if (/studio_saved_searches_name|duplicate key/i.test(m)) return "You already have that one saved.";
  if (/not_self/i.test(m)) return "You can't shortlist yourself.";
  if (/not found/i.test(m)) return "Creator not found.";
  return "That didn't save. Please try again.";
}

/** Plans are written only with the secret key (webhook / checkout). */
export function createSupabaseStudioPlanStore(admin: SupabaseClient = createSupabaseAdminClient()): StudioPlanStore {
  return {
    async getStudioPlan(userId) {
      const { data, error } = await admin.from("studio_plans").select("*").eq("user_id", userId).maybeSingle();
      if (error) throw new Error(`[studio] read plan: ${error.message}`);
      if (!data) return null;
      const status = ((data.status as PlanStatus | undefined) ?? "inactive") as PlanStatus;
      const plan = (data.plan as "free" | "studio" | undefined) ?? "free";
      return {
        plan,
        status,
        currentPeriodEnd: (data.current_period_end as string | null) ?? null,
        isStudio: isActiveStudio(plan, status),
        hasBillingAccount: !!data.stripe_customer_id,
        stripeCustomerId: (data.stripe_customer_id as string | null) ?? null,
        stripeSubscriptionId: (data.stripe_subscription_id as string | null) ?? null,
      } satisfies StoredStudioPlan;
    },
    async saveStudioPlan(userId, patch) {
      const row: Record<string, unknown> = { user_id: userId, updated_at: new Date().toISOString() };
      if (patch.plan !== undefined) row.plan = patch.plan;
      if (patch.status !== undefined) row.status = patch.status;
      if (patch.stripeCustomerId !== undefined) row.stripe_customer_id = patch.stripeCustomerId;
      if (patch.stripeSubscriptionId !== undefined) row.stripe_subscription_id = patch.stripeSubscriptionId;
      if (patch.currentPeriodEnd !== undefined) row.current_period_end = patch.currentPeriodEnd;
      const { error } = await admin.from("studio_plans").upsert(row);
      if (error) throw new Error(`[studio] save plan: ${error.message}`);
    },
    async getCreatorCustomerId(userId) {
      const { data } = await admin.from("creator_plans").select("stripe_customer_id").eq("user_id", userId).maybeSingle();
      return (data?.stripe_customer_id as string | null | undefined) ?? null;
    },
  };
}

interface ShortRow {
  note: string;
  created_at: string;
  creator: { id: string; username: string; display_name: string; avatar_url: string | null; open_to_work: boolean | null; roles: string[] | null } | null;
}

/** As the signed-in user: RLS limits every read and write to their own rows, and writes to Studio members. */
export function createSupabaseStudioBackend(client: SupabaseClient, userId: string): StudioBackend {
  return {
    userId,
    async isStudio() {
      const { data } = await client.rpc("is_studio", { p_user_id: userId });
      return data === true;
    },
    async findCreator(username) {
      const { data } = await client.from("profiles").select("id").eq("username", username).maybeSingle();
      return data ? { id: data.id as string } : null;
    },
    async listShortlist() {
      const { data, error } = await client
        .from("studio_shortlist")
        .select("note, created_at, creator:profiles!studio_shortlist_creator_id_fkey ( id, username, display_name, avatar_url, open_to_work, roles )")
        .eq("studio_id", userId)
        .order("created_at", { ascending: false });
      if (error) throw new Error(`[studio] shortlist: ${error.message}`);
      return ((data ?? []) as unknown as ShortRow[]).flatMap((r) =>
        r.creator
          ? [
              {
                creator: {
                  id: r.creator.id,
                  username: r.creator.username,
                  displayName: r.creator.display_name,
                  avatarUrl: profileImageUrl(r.creator.avatar_url),
                  openToWork: !!r.creator.open_to_work,
                  roles: r.creator.roles ?? [],
                },
                note: r.note,
                createdAt: r.created_at,
              },
            ]
          : [],
      );
    },
    async isShortlisted(creatorId) {
      const { data } = await client.from("studio_shortlist").select("creator_id").eq("studio_id", userId).eq("creator_id", creatorId).maybeSingle();
      return !!data;
    },
    async countShortlist() {
      const { count } = await client.from("studio_shortlist").select("creator_id", { count: "exact", head: true }).eq("studio_id", userId);
      return count ?? 0;
    },
    async addToShortlist(creatorId, note) {
      const { error } = await client.from("studio_shortlist").insert({ studio_id: userId, creator_id: creatorId, note });
      return error ? { ok: false, error: friendly(error.message) } : { ok: true };
    },
    async updateNote(creatorId, note) {
      const { data, error } = await client.from("studio_shortlist").update({ note }).eq("studio_id", userId).eq("creator_id", creatorId).select("creator_id");
      if (error) return { ok: false, error: friendly(error.message) };
      return data?.length ? { ok: true } : { ok: false, error: NOT_STUDIO };
    },
    async removeFromShortlist(creatorId) {
      const { error } = await client.from("studio_shortlist").delete().eq("studio_id", userId).eq("creator_id", creatorId);
      return error ? { ok: false, error: friendly(error.message) } : { ok: true };
    },
    async listSavedSearches() {
      const { data, error } = await client
        .from("studio_saved_searches")
        .select("id, name, scope, query, created_at")
        .eq("studio_id", userId)
        .order("created_at", { ascending: false });
      if (error) throw new Error(`[studio] saved searches: ${error.message}`);
      return (data ?? []).map((r) => ({ id: r.id, name: r.name, scope: r.scope, query: r.query, createdAt: r.created_at }) as SavedSearch);
    },
    async countSavedSearches() {
      const { count } = await client.from("studio_saved_searches").select("id", { count: "exact", head: true }).eq("studio_id", userId);
      return count ?? 0;
    },
    async saveSearch(row) {
      const { data, error } = await client.from("studio_saved_searches").insert({ studio_id: userId, ...row }).select("id").single();
      return error || !data ? { ok: false, error: friendly(error?.message) } : { ok: true, id: data.id as string };
    },
    async deleteSavedSearch(id) {
      const { error } = await client.from("studio_saved_searches").delete().eq("id", id).eq("studio_id", userId);
      return error ? { ok: false, error: friendly(error.message) } : { ok: true };
    },
  };
}
