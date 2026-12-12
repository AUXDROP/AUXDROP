import type { SupabaseClient } from "@supabase/supabase-js";
import { emptyCounts, type LeadCounts, type LeadPatch, type MarketingBackend } from "./service";
import type { Lead, LeadInsert, LeadStatus } from "./types";

/**
 * Supabase MarketingBackend. With the secret-key client (automation endpoints,
 * public opt-out) RLS is bypassed and ingest goes through
 * ingest_marketing_lead(); with the signed-in admin's client RLS applies
 * (is_admin()) and the guard trigger enforces the contact rules.
 */
export function createSupabaseMarketingBackend(db: SupabaseClient): MarketingBackend {
  return {
    async ingest(lead: LeadInsert) {
      const { data, error } = await db.rpc("ingest_marketing_lead", {
        p: {
          source: lead.source,
          external_id: lead.externalId,
          url: lead.url,
          title: lead.title,
          excerpt: lead.excerpt,
          author_handle: lead.authorHandle,
          author_url: lead.authorUrl,
          community: lead.community,
          audience: lead.audience,
          signal: lead.signal,
          matched_keywords: lead.matchedKeywords,
          score: lead.score,
          posted_at: lead.postedAt,
        },
      });
      if (error) throw new Error(error.message);
      const row = (Array.isArray(data) ? data[0] : data) as { result: "created" | "duplicate" | "opted_out"; lead_id: string | null };
      return { result: row.result, id: row.lead_id };
    },

    async listLeads({ status, needsDraft, limit }) {
      let q = db.from("marketing_leads").select("*");
      if (status !== "all") q = q.eq("status", status);
      if (needsDraft) q = q.is("draft", null).order("score", { ascending: false });
      const { data, error } = await q.order("created_at", { ascending: false }).limit(limit);
      if (error) throw new Error(error.message);
      return (data ?? []).map(toLead);
    },

    async getLead(id) {
      const { data, error } = await db.from("marketing_leads").select("*").eq("id", id).maybeSingle();
      if (error) throw new Error(error.message);
      return data ? toLead(data) : null;
    },

    async updateLead(id, patch: LeadPatch, actorId) {
      const row: Record<string, unknown> = {};
      if (patch.status !== undefined) row.status = patch.status;
      if (patch.draft !== undefined) row.draft = patch.draft;
      if (patch.draftChannel !== undefined) row.draft_channel = patch.draftChannel;
      if (patch.draftSource !== undefined) row.draft_source = patch.draftSource;
      if (patch.notes !== undefined) row.notes = patch.notes;
      if (patch.status === "contacted" && actorId) row.contacted_by = actorId;
      const { error } = await db.from("marketing_leads").update(row).eq("id", id);
      if (error) throw new Error(error.message);
    },

    async addOptOut(source, handle, reason) {
      const { error } = await db
        .from("marketing_opt_outs")
        .upsert({ source, handle, reason }, { onConflict: "source,handle", ignoreDuplicates: true });
      if (error) throw new Error(error.message);
    },

    async counts(): Promise<LeadCounts> {
      const c = emptyCounts();
      const since = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString();
      const statuses = Object.keys(c).filter((k) => k !== "last24h") as LeadStatus[];
      const runs = await Promise.all([
        ...statuses.map((s) => db.from("marketing_leads").select("id", { count: "exact", head: true }).eq("status", s)),
        db.from("marketing_leads").select("id", { count: "exact", head: true }).gte("created_at", since),
      ]);
      statuses.forEach((s, i) => (c[s] = runs[i]?.count ?? 0));
      c.last24h = runs[statuses.length]?.count ?? 0;
      return c;
    },

    async purge() {
      const { data, error } = await db.rpc("purge_marketing_leads");
      if (error) throw new Error(error.message);
      return Number(data ?? 0);
    },
  };
}

type Row = Record<string, unknown>;

function toLead(r: Row): Lead {
  return {
    id: r.id as string,
    source: r.source as Lead["source"],
    externalId: r.external_id as string,
    url: r.url as string,
    title: (r.title as string) ?? "",
    excerpt: (r.excerpt as string) ?? "",
    authorHandle: (r.author_handle as string | null) ?? null,
    authorUrl: (r.author_url as string | null) ?? null,
    community: (r.community as string | null) ?? null,
    audience: r.audience as Lead["audience"],
    signal: r.signal as Lead["signal"],
    matchedKeywords: (r.matched_keywords as string[]) ?? [],
    score: Number(r.score ?? 0),
    postedAt: (r.posted_at as string | null) ?? null,
    status: r.status as LeadStatus,
    draft: (r.draft as string | null) ?? null,
    draftChannel: (r.draft_channel as Lead["draftChannel"]) ?? null,
    draftSource: (r.draft_source as Lead["draftSource"]) ?? null,
    draftedAt: (r.drafted_at as string | null) ?? null,
    contactedAt: (r.contacted_at as string | null) ?? null,
    notes: (r.notes as string) ?? "",
    createdAt: r.created_at as string,
  };
}
