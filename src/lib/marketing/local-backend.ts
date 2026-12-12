/**
 * In-memory MarketingBackend (BackendMode "local": dev + Playwright). Mirrors
 * migration 20261219040000_marketing_leads.sql: dedupe on (source, external_id),
 * opted-out authors refused, authors contacted in the last 30 days skipped,
 * contact guards (opted out, 30-day rule, 25 per 24 h), opt-outs clear drafts,
 * retention purge.
 */
import { randomUUID } from "node:crypto";
import { normalizeHandle } from "./signals";
import {
  CONTACTS_PER_DAY,
  CONTACT_COOLDOWN_DAYS,
  emptyCounts,
  type LeadCounts,
  type LeadPatch,
  type MarketingBackend,
} from "./service";
import type { Lead, LeadInsert, OptOutSource } from "./types";

interface Store {
  leads: Map<string, Lead & { updatedAt: string }>;
  optOuts: Map<string, { source: OptOutSource; handle: string; reason: string; createdAt: string }>;
}

const KEY = "__auxdropMarketingStore";
type G = typeof globalThis & { [KEY]?: Store };

export function localMarketingStore(): Store {
  const g = globalThis as G;
  g[KEY] ??= { leads: new Map(), optOuts: new Map() };
  return g[KEY];
}

export function resetLocalMarketing() {
  (globalThis as G)[KEY] = undefined;
}

const DAY = 24 * 60 * 60 * 1000;

function optedOut(s: Store, source: string, handle: string | null): boolean {
  const h = normalizeHandle(handle);
  if (!h) return false;
  return s.optOuts.has(`any:${h}`) || s.optOuts.has(`${source}:${h}`);
}

function contactedRecently(s: Store, source: string, handle: string | null, exceptId?: string, now = Date.now()): boolean {
  const h = normalizeHandle(handle);
  if (!h) return false;
  for (const l of s.leads.values()) {
    if (l.id === exceptId || l.source !== source || normalizeHandle(l.authorHandle) !== h) continue;
    if (l.contactedAt && now - Date.parse(l.contactedAt) < CONTACT_COOLDOWN_DAYS * DAY) return true;
  }
  return false;
}

export function createLocalMarketingBackend(now: () => number = Date.now): MarketingBackend {
  return {
    async ingest(lead: LeadInsert) {
      const s = localMarketingStore();
      if (optedOut(s, lead.source, lead.authorHandle)) return { result: "opted_out", id: null };
      if (contactedRecently(s, lead.source, lead.authorHandle, undefined, now())) return { result: "duplicate", id: null };
      for (const l of s.leads.values()) {
        if (l.source === lead.source && l.externalId === lead.externalId) return { result: "duplicate", id: null };
      }
      const id = randomUUID();
      const ts = new Date(now()).toISOString();
      s.leads.set(id, {
        ...lead,
        id,
        status: "new",
        draft: null,
        draftChannel: null,
        draftSource: null,
        draftedAt: null,
        contactedAt: null,
        notes: "",
        createdAt: ts,
        updatedAt: ts,
      });
      return { result: "created", id };
    },

    async listLeads({ status, needsDraft, limit }) {
      const s = localMarketingStore();
      return [...s.leads.values()]
        .filter((l) => (status === "all" || l.status === status) && (!needsDraft || !l.draft))
        // Draft queue: best leads first. Lists: newest first.
        .sort((a, b) => (needsDraft ? b.score - a.score : 0) || b.createdAt.localeCompare(a.createdAt))
        .slice(0, limit)
        .map(strip);
    },

    async getLead(id) {
      const l = localMarketingStore().leads.get(id);
      return l ? strip(l) : null;
    },

    async updateLead(id, patch: LeadPatch, actorId) {
      const s = localMarketingStore();
      const l = s.leads.get(id);
      if (!l) throw new Error("not found");
      if (l.status === "opted_out" && patch.status && patch.status !== "opted_out") throw new Error("this person opted out");
      const next = { ...l };
      if (patch.status === "contacted" && l.status !== "contacted") {
        if (optedOut(s, l.source, l.authorHandle)) throw new Error("this person opted out");
        if (contactedRecently(s, l.source, l.authorHandle, l.id, now())) throw new Error("already contacted this person in the last 30 days");
        const recent = [...s.leads.values()].filter((x) => x.contactedAt && now() - Date.parse(x.contactedAt) < DAY).length;
        if (recent >= CONTACTS_PER_DAY) throw new Error(`outreach limit: ${CONTACTS_PER_DAY} contacts per 24 hours`);
        next.contactedAt = new Date(now()).toISOString();
        void actorId;
      }
      if (patch.status !== undefined) next.status = patch.status;
      if (patch.draft !== undefined) {
        if (patch.draft !== l.draft) next.draftedAt = new Date(now()).toISOString();
        next.draft = patch.draft;
      }
      if (patch.draftChannel !== undefined) next.draftChannel = patch.draftChannel;
      if (patch.draftSource !== undefined) next.draftSource = patch.draftSource;
      if (patch.notes !== undefined) next.notes = patch.notes;
      next.updatedAt = new Date(now()).toISOString();
      s.leads.set(id, next);
    },

    async addOptOut(source, handle, reason) {
      const s = localMarketingStore();
      const h = normalizeHandle(handle);
      if (!h) return;
      const key = `${source}:${h}`;
      if (s.optOuts.has(key)) return;
      s.optOuts.set(key, { source, handle: h, reason: reason.slice(0, 500), createdAt: new Date(now()).toISOString() });
      for (const l of s.leads.values()) {
        if (l.status === "opted_out" || normalizeHandle(l.authorHandle) !== h) continue;
        if (source !== "any" && l.source !== source) continue;
        s.leads.set(l.id, { ...l, status: "opted_out", draft: null, draftChannel: null, draftSource: null, updatedAt: new Date(now()).toISOString() });
      }
    },

    async counts(): Promise<LeadCounts> {
      const c = emptyCounts();
      for (const l of localMarketingStore().leads.values()) {
        c[l.status] += 1;
        if (now() - Date.parse(l.createdAt) < DAY) c.last24h += 1;
      }
      return c;
    },

    async purge() {
      const s = localMarketingStore();
      let n = 0;
      for (const l of [...s.leads.values()]) {
        const age = now() - Date.parse(l.createdAt);
        const idle = now() - Date.parse(l.updatedAt);
        if ((["new", "drafted", "dismissed"].includes(l.status) && age > 90 * DAY) || (l.status === "opted_out" && idle > 30 * DAY)) {
          s.leads.delete(l.id);
          n += 1;
        }
      }
      return n;
    },
  };
}

function strip(l: Lead & { updatedAt: string }): Lead {
  const { updatedAt: _u, ...rest } = l;
  void _u;
  return rest;
}
