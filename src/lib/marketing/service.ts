/**
 * Lead pipeline rules (backend-agnostic). Called by the n8n endpoints under
 * /api/automation/* (token-authenticated), the admin leads page, and the
 * public /opt-out page.
 */
import { getSiteUrl } from "../env";
import { classifyLead, normalizeHandle, toExcerpt } from "./signals";
import { claudePrompt, defaultChannel, finalizeDraft, templateDraft } from "./drafts";
import {
  LEAD_SIGNAL_LABELS,
  LEAD_STATUSES,
  draftBodySchema,
  ingestBodySchema,
  leadDraftUpdateSchema,
  leadStatusUpdateSchema,
  optOutRequestSchema,
  rawLeadSchema,
  type DraftChannel,
  type DraftSource,
  type IngestResult,
  type Lead,
  type LeadInsert,
  type LeadStatus,
  type OptOutSource,
} from "./types";

export type Result<T extends object = object> = ({ ok: true } & T) | { ok: false; error: string };

export interface LeadPatch {
  status?: LeadStatus;
  draft?: string | null;
  draftChannel?: DraftChannel | null;
  draftSource?: DraftSource | null;
  notes?: string;
}

export type LeadCounts = Record<LeadStatus, number> & { last24h: number };

export interface MarketingBackend {
  ingest(lead: LeadInsert): Promise<{ result: "created" | "duplicate" | "opted_out"; id: string | null }>;
  listLeads(opts: { status: LeadStatus | "all"; needsDraft?: boolean; limit: number }): Promise<Lead[]>;
  getLead(id: string): Promise<Lead | null>;
  /** Throws with the database's message when a guard refuses (opted out, 30-day rule, daily cap). */
  updateLead(id: string, patch: LeadPatch, actorId: string | null): Promise<void>;
  /** Idempotent. Marks the person's leads opted_out and clears their drafts. */
  addOptOut(source: OptOutSource, handle: string, reason: string): Promise<void>;
  counts(): Promise<LeadCounts>;
  purge(): Promise<number>;
}

export const MIN_SCORE = 25;
export const DRAFT_QUEUE_MAX = 20;
/** Mirrors guard_marketing_lead(): the same author at most once per 30 days, 25 contacts per 24 h. */
export const CONTACT_COOLDOWN_DAYS = 30;
export const CONTACTS_PER_DAY = 25;

export interface IngestItemResult {
  externalId: string | null;
  result: IngestResult;
  id?: string;
  signal?: string;
  score?: number;
}

/** Classify, dedupe and store a batch from a workflow. Irrelevant posts are never stored. */
export async function ingestLeads(
  backend: MarketingBackend,
  body: unknown,
): Promise<Result<{ results: IngestItemResult[]; created: number; alert: string | null }>> {
  const parsed = ingestBodySchema.safeParse(body);
  if (!parsed.success) return { ok: false, error: "Send { leads: [...] } with 1 to 50 items." };
  const results: IngestItemResult[] = [];
  const created: LeadInsert[] = [];
  const seen = new Set<string>();
  for (const item of parsed.data.leads) {
    const raw = rawLeadSchema.safeParse(item);
    if (!raw.success) {
      const id = (item as { externalId?: unknown })?.externalId;
      results.push({ externalId: typeof id === "string" ? id.slice(0, 200) : null, result: "invalid" });
      continue;
    }
    const r = raw.data;
    const key = `${r.source}:${r.externalId}`;
    if (seen.has(key)) {
      results.push({ externalId: r.externalId, result: "duplicate" });
      continue;
    }
    seen.add(key);
    const cls = classifyLead(r.source, r.title, r.text);
    if (!cls || cls.score < MIN_SCORE) {
      results.push({ externalId: r.externalId, result: "irrelevant" });
      continue;
    }
    const insert: LeadInsert = {
      source: r.source,
      externalId: r.externalId,
      url: r.url,
      title: toExcerpt(r.title, 300),
      excerpt: toExcerpt(r.text, 1000),
      authorHandle: r.author ? r.author.replace(/^(@|\/?u\/)/i, "").slice(0, 100) || null : null,
      authorUrl: r.authorUrl ?? null,
      community: r.community ?? null,
      audience: cls.audience,
      signal: cls.signal,
      matchedKeywords: cls.matchedKeywords,
      score: cls.score,
      postedAt: r.postedAt ?? null,
    };
    const res = await backend.ingest(insert);
    results.push({ externalId: r.externalId, result: res.result, ...(res.id ? { id: res.id } : {}), signal: cls.signal, score: cls.score });
    if (res.result === "created") created.push(insert);
  }
  return { ok: true, results, created: created.length, alert: created.length ? newLeadsAlert(created) : null };
}

/** Leads waiting for a draft, with everything the n8n outreach flow needs (template + optional Claude prompt). */
export async function draftQueue(backend: MarketingBackend, limit: number) {
  const n = Math.max(1, Math.min(DRAFT_QUEUE_MAX, Math.floor(limit) || 10));
  const leads = await backend.listLeads({ status: "new", needsDraft: true, limit: n });
  return leads.map((lead) => {
    const t = templateDraft(lead);
    return {
      id: lead.id,
      source: lead.source,
      signal: lead.signal,
      url: lead.url,
      title: lead.title,
      channel: t.channel,
      templateDraft: t.text,
      prompt: claudePrompt(lead),
    };
  });
}

/** Store a workflow's draft (Claude or template). Only for new leads without one; falls back to the template if the draft fails the checks. */
export async function saveAutomationDraft(
  backend: MarketingBackend,
  id: string,
  body: unknown,
): Promise<Result<{ usedTemplate: boolean; problems: string[] }>> {
  const parsed = draftBodySchema.safeParse(body ?? {});
  if (!parsed.success) return { ok: false, error: "Invalid draft." };
  const lead = await backend.getLead(id);
  if (!lead) return { ok: false, error: "Lead not found." };
  if (lead.status !== "new" || lead.draft) return { ok: false, error: "This lead already has a draft or was handled." };
  const channel = defaultChannel(lead.source);
  let problems: string[] = [];
  if (parsed.data.draft && parsed.data.source === "claude") {
    const check = finalizeDraft(parsed.data.draft, channel);
    if (check.ok) {
      await backend.updateLead(id, { draft: check.text, draftChannel: channel, draftSource: "claude", status: "drafted" }, null);
      return { ok: true, usedTemplate: false, problems: [] };
    }
    problems = check.problems;
  }
  const t = templateDraft(lead);
  await backend.updateLead(id, { draft: t.text, draftChannel: t.channel, draftSource: "template", status: "drafted" }, null);
  return { ok: true, usedTemplate: true, problems };
}

// ---------------------------------------------------------------------------
// Admin actions (the admin page re-checks is_admin(); RLS checks again)
// ---------------------------------------------------------------------------

export async function saveLeadDraft(backend: MarketingBackend, input: unknown): Promise<Result<{ draft: string }>> {
  const parsed = leadDraftUpdateSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Invalid draft." };
  const lead = await backend.getLead(parsed.data.id);
  if (!lead) return { ok: false, error: "Lead not found." };
  if (lead.status === "opted_out") return { ok: false, error: "This person opted out." };
  const channel = lead.draftChannel ?? defaultChannel(lead.source);
  const check = finalizeDraft(parsed.data.draft, channel);
  if (!check.ok) return { ok: false, error: check.problems.join(" ") };
  await backend.updateLead(
    lead.id,
    {
      draft: check.text,
      draftChannel: channel,
      draftSource: "admin",
      ...(lead.status === "new" ? { status: "drafted" as const } : {}),
      ...(parsed.data.notes !== undefined ? { notes: parsed.data.notes } : {}),
    },
    null,
  );
  return { ok: true, draft: check.text };
}

export async function generateTemplateDraft(backend: MarketingBackend, id: string): Promise<Result<{ draft: string }>> {
  const lead = await backend.getLead(id);
  if (!lead) return { ok: false, error: "Lead not found." };
  if (lead.status === "opted_out") return { ok: false, error: "This person opted out." };
  const t = templateDraft(lead);
  await backend.updateLead(
    id,
    { draft: t.text, draftChannel: t.channel, draftSource: "template", ...(lead.status === "new" ? { status: "drafted" as const } : {}) },
    null,
  );
  return { ok: true, draft: t.text };
}

export async function setLeadStatus(backend: MarketingBackend, input: unknown, actorId: string): Promise<Result> {
  const parsed = leadStatusUpdateSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: "Invalid status." };
  const lead = await backend.getLead(parsed.data.id);
  if (!lead) return { ok: false, error: "Lead not found." };
  if (lead.status === "opted_out") return { ok: false, error: "This person opted out." };
  try {
    await backend.updateLead(lead.id, { status: parsed.data.status }, actorId);
  } catch (e) {
    return { ok: false, error: friendlyGuardError((e as Error).message) };
  }
  return { ok: true };
}

/** Admin: the person asked not to be contacted (in a reply, DM, or comment). */
export async function optOutLeadAuthor(backend: MarketingBackend, id: string): Promise<Result> {
  const lead = await backend.getLead(id);
  if (!lead) return { ok: false, error: "Lead not found." };
  const handle = normalizeHandle(lead.authorHandle);
  if (!handle) {
    await backend.updateLead(id, { status: "opted_out", draft: null, draftChannel: null, draftSource: null }, null);
    return { ok: true };
  }
  await backend.addOptOut(lead.source === "manual" ? "any" : lead.source, handle, "Marked by an admin");
  return { ok: true };
}

/** Public opt-out form. Always answers the same way so it can't be used to check who is on the list. */
export async function requestOptOut(backend: MarketingBackend, input: unknown): Promise<Result> {
  const parsed = optOutRequestSchema.safeParse(input);
  if (!parsed.success) return { ok: false, error: parsed.error.issues[0]?.message ?? "Check the form." };
  const handle = normalizeHandle(parsed.data.handle);
  if (!handle) return { ok: false, error: "Enter your username or profile link." };
  await backend.addOptOut(parsed.data.source, handle, parsed.data.reason ?? "");
  return { ok: true };
}

export function friendlyGuardError(message: string): string {
  if (/opted out/i.test(message)) return "This person opted out.";
  if (/30 days/i.test(message)) return `You already contacted this person in the last ${CONTACT_COOLDOWN_DAYS} days.`;
  if (/outreach limit/i.test(message)) return `Outreach limit reached: ${CONTACTS_PER_DAY} contacts per 24 hours.`;
  return "Something went wrong. Please try again.";
}

// ---------------------------------------------------------------------------
// Alerts + digest (Discord text; the n8n flows only forward it)
// ---------------------------------------------------------------------------

/** Neutralise mentions and markdown links in untrusted text (the webhook also sends allowed_mentions: none). */
export function discordSafe(s: string, max = 140): string {
  const t = s.replace(/@(everyone|here)/gi, "@​$1").replace(/<@[!&]?\d+>/g, "@user").replace(/[`*_~|>[\]]/g, "").replace(/\s+/g, " ").trim();
  return t.length > max ? `${t.slice(0, max - 1)}…` : t;
}

export function newLeadsAlert(leads: Pick<LeadInsert, "source" | "title" | "url" | "signal" | "score" | "community">[], site = getSiteUrl()): string {
  const lines = leads.slice(0, 10).map((l) => {
    const where = l.community ? ` · ${discordSafe(l.community, 40)}` : "";
    return `• [${l.source}${where}] ${discordSafe(l.title || "(untitled)")} · ${LEAD_SIGNAL_LABELS[l.signal]} · score ${l.score}\n  <${l.url}>`;
  });
  const more = leads.length > 10 ? `\n…and ${leads.length - 10} more.` : "";
  const msg = `**${leads.length} new lead${leads.length === 1 ? "" : "s"}** for review (nothing is sent automatically):\n${lines.join("\n")}${more}\nReview: <${site}/admin/leads>`;
  return msg.slice(0, 1900);
}

export async function dailyDigest(backend: MarketingBackend, site = getSiteUrl()) {
  const purged = await backend.purge();
  const counts = await backend.counts();
  const top = await backend.listLeads({ status: "drafted", limit: 5 });
  const lines = top.map((l) => `• ${discordSafe(l.title || "(untitled)", 100)} (${l.source}, score ${l.score})`);
  const message = [
    `**AUXDROP leads, daily digest**`,
    `New in the last 24 h: ${counts.last24h} · waiting for a draft: ${counts.new} · drafted, ready to review: ${counts.drafted} · contacted: ${counts.contacted} · replied: ${counts.replied}`,
    lines.length ? `Top drafts to review:\n${lines.join("\n")}` : "No drafts waiting.",
    `Review: <${site}/admin/leads>`,
  ].join("\n");
  return { counts, purged, message: message.slice(0, 1900) };
}

export function emptyCounts(): LeadCounts {
  return { ...(Object.fromEntries(LEAD_STATUSES.map((s) => [s, 0])) as Record<LeadStatus, number>), last24h: 0 };
}
