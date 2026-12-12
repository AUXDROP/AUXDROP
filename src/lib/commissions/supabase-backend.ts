import "server-only";
import type { SupabaseClient } from "@supabase/supabase-js";
import { limiter } from "../rate-limit";
import { commissionDailyLimit } from "../studio/plan";
import { COMMISSION_STATUSES, type Commission, type CommissionStatus, type PaymentMode } from "../types";
import { friendlyCommissionError, type CommissionBackend } from "./service";

const COLUMNS = `*,
  studio:profiles!commissions_studio_id_fkey ( id, username, display_name ),
  creator:profiles!commissions_creator_id_fkey ( id, username, display_name ),
  pack:packs ( slug, title ),
  messages:commission_messages ( id, author_id, body, created_at )`;

interface Row {
  id: string;
  title: string;
  brief: string;
  studio_name: string | null;
  project_url: string | null;
  budget_min_cents: number | null;
  budget_max_cents: number | null;
  deadline: string | null;
  status: string;
  quote_cents: number | null;
  quote_note: string;
  quote_due: string | null;
  payment_mode: string | null;
  paid_at: string | null;
  delivery_note: string;
  delivery_url: string | null;
  created_at: string;
  updated_at: string;
  studio: { id: string; username: string; display_name: string } | null;
  creator: { id: string; username: string; display_name: string } | null;
  pack: { slug: string; title: string } | null;
  messages: { id: string; author_id: string; body: string; created_at: string }[] | null;
}

const person = (p: Row["studio"]) => (p ? { id: p.id, username: p.username, displayName: p.display_name } : { id: "", username: "", displayName: "Deleted account" });

export function rowToCommission(r: Row): Commission {
  const studio = person(r.studio);
  const creator = person(r.creator);
  const names = new Map([
    [studio.id, studio.displayName],
    [creator.id, creator.displayName],
  ]);
  return {
    id: r.id,
    studio,
    creator,
    sourcePack: r.pack,
    title: r.title,
    brief: r.brief,
    studioName: r.studio_name,
    projectUrl: r.project_url,
    budgetMinCents: r.budget_min_cents,
    budgetMaxCents: r.budget_max_cents,
    deadline: r.deadline,
    status: ((COMMISSION_STATUSES as readonly string[]).includes(r.status) ? r.status : "requested") as CommissionStatus,
    quoteCents: r.quote_cents,
    quoteNote: r.quote_note,
    quoteDue: r.quote_due,
    paymentMode: (r.payment_mode as PaymentMode | null) ?? null,
    paidAt: r.paid_at,
    deliveryNote: r.delivery_note,
    deliveryUrl: r.delivery_url,
    createdAt: r.created_at,
    updatedAt: r.updated_at,
    messages: [...(r.messages ?? [])]
      .sort((a, b) => a.created_at.localeCompare(b.created_at))
      .map((m) => ({ id: m.id, authorId: m.author_id, authorName: names.get(m.author_id) ?? "Deleted account", body: m.body, createdAt: m.created_at })),
  };
}

/** Supabase CommissionBackend: runs as the signed-in user (RLS, check_commission(), commission_action()). */
export function createSupabaseCommissionBackend(client: SupabaseClient, userId: string): CommissionBackend {
  let studio: Promise<boolean> | null = null;
  const isStudio = () =>
    (studio ??= Promise.resolve(client.rpc("is_studio", { p_user_id: userId })).then((r) => r.data === true, () => false));
  return {
    userId,
    checkRateLimit: async () => limiter((await isStudio()) ? "commissionStudio" : "commission").check(`commission:${userId}`).allowed,
    dailyLimit: async () => commissionDailyLimit(await isStudio()),
    checkMessageRateLimit: () => limiter("commissionMessage").check(`commissionMessage:${userId}`).allowed,
    async findCreator(username) {
      const { data } = await client.from("profiles").select("id, username, display_name, open_to_work").eq("username", username).maybeSingle();
      return data ? { id: data.id as string, username: data.username as string, displayName: data.display_name as string, openToWork: data.open_to_work === true } : null;
    },
    async findPack(slug) {
      const { data } = await client.from("packs").select("id, creator_id, slug, title").eq("slug", slug).eq("is_published", true).maybeSingle();
      return data ? { id: data.id as string, creatorId: data.creator_id as string, slug: data.slug as string, title: data.title as string } : null;
    },
    async canReceivePayments(uid) {
      const { data } = await client.rpc("can_receive_payments", { p_user_id: uid });
      return data === true;
    },
    async insert(row) {
      const { data, error } = await client.from("commissions").insert({ ...row, studio_id: userId }).select("id").single();
      if (error || !data) {
        if (error) console.error("[commission] insert failed:", error.message);
        return { ok: false, error: friendlyCommissionError(error?.message) };
      }
      return { ok: true, id: data.id as string };
    },
    async act(id, action, payload) {
      const { data, error } = await client.rpc("commission_action", { p_id: id, p_action: action, p: payload });
      if (error || !data) return { ok: false, error: friendlyCommissionError(error?.message) };
      return { ok: true, status: (data as { status: CommissionStatus }).status };
    },
    async list() {
      const { data } = await client.from("commissions").select(COLUMNS).or(`studio_id.eq.${userId},creator_id.eq.${userId}`).order("updated_at", { ascending: false }).limit(100);
      return ((data ?? []) as unknown as Row[]).map(rowToCommission);
    },
    async get(id) {
      const { data } = await client.from("commissions").select(COLUMNS).eq("id", id).maybeSingle();
      return data ? rowToCommission(data as unknown as Row) : null;
    },
    async addMessage(id, body) {
      const { error } = await client.from("commission_messages").insert({ commission_id: id, author_id: userId, body });
      if (error) return { ok: false, error: /Rate limit/i.test(error.message) ? "You're sending messages too fast. Try again later." : "Commission not found." };
      return { ok: true };
    },
  };
}
