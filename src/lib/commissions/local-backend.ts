/** In-memory CommissionBackend (local demo + tests). Mirrors check_commission() and commission_action(). */
import { randomUUID } from "node:crypto";
import { limiter } from "../rate-limit";
import { isLocalStudio } from "../studio/local-backend";
import { commissionDailyLimit } from "../studio/plan";
import { isLocallyHidden, localStore, type LocalCommission } from "../local/store";
import type { Commission } from "../types";
import { TRANSITIONS, type CommissionBackend } from "./service";

const DAY = 24 * 3600_000;

export function localCommissionToView(c: LocalCommission): Commission {
  const s = localStore();
  const person = (id: string) => {
    const p = s.profiles.get(id);
    return p ? { id, username: p.username, displayName: p.displayName } : { id, username: "", displayName: "Deleted account" };
  };
  const pack = c.sourcePackId ? s.packs.get(c.sourcePackId) : undefined;
  return {
    id: c.id,
    studio: person(c.studioId),
    creator: person(c.creatorId),
    sourcePack: pack ? { slug: pack.slug, title: pack.title } : null,
    title: c.title,
    brief: c.brief,
    studioName: c.studioName,
    projectUrl: c.projectUrl,
    budgetMinCents: c.budgetMinCents,
    budgetMaxCents: c.budgetMaxCents,
    deadline: c.deadline,
    status: c.status,
    quoteCents: c.quoteCents,
    quoteNote: c.quoteNote,
    quoteDue: c.quoteDue,
    paymentMode: c.paymentMode,
    paidAt: c.paidAt,
    deliveryNote: c.deliveryNote,
    deliveryUrl: c.deliveryUrl,
    createdAt: c.createdAt,
    updatedAt: c.updatedAt,
    messages: c.messages.map((m) => ({ ...m, authorName: person(m.authorId).displayName })),
  };
}

export function createLocalCommissionBackend(userId: string): CommissionBackend {
  const s = localStore();
  return {
    userId,
    checkRateLimit: () => limiter(isLocalStudio(userId) ? "commissionStudio" : "commission").check(`commission:${userId}`).allowed,
    dailyLimit: async () => commissionDailyLimit(isLocalStudio(userId)),
    checkMessageRateLimit: () => limiter("commissionMessage").check(`commissionMessage:${userId}`).allowed,
    async findCreator(username) {
      const p = [...s.profiles.values()].find((x) => x.username === username);
      if (!p || isLocallyHidden("profile", p.id)) return null;
      return { id: p.id, username: p.username, displayName: p.displayName, openToWork: p.openToWork };
    },
    async findPack(slug) {
      const p = [...s.packs.values()].find((x) => x.slug === slug);
      return p && !isLocallyHidden("pack", p.id, p.creatorId) ? { id: p.id, creatorId: p.creatorId, slug: p.slug, title: p.title } : null;
    },
    async canReceivePayments(uid) {
      return !!s.payouts.get(uid)?.chargesEnabled;
    },
    async insert(row) {
      const creator = s.profiles.get(row.creator_id);
      if (!creator || isLocallyHidden("profile", creator.id)) return { ok: false, error: "Creator not found." };
      if (row.creator_id === userId) return { ok: false, error: "You can't hire yourself." };
      if (!creator.openToWork && !row.source_pack_id) return { ok: false, error: "This creator isn't taking commissions right now." };
      if (s.inquiryBlocks.has(`${row.creator_id}:${userId}`)) return { ok: false, error: "This creator isn't taking commissions right now." };
      const since = Date.now() - DAY;
      const mine = [...s.commissions.values()].filter((c) => c.studioId === userId && Date.parse(c.createdAt) > since);
      if (mine.length >= commissionDailyLimit(isLocalStudio(userId))) return { ok: false, error: "You've hit today's limit. Try again tomorrow." };
      if (mine.filter((c) => c.creatorId === row.creator_id).length >= 2) return { ok: false, error: "You've already sent this creator 2 requests today." };
      const id = randomUUID();
      const now = new Date().toISOString();
      s.commissions.set(id, {
        id,
        studioId: userId,
        creatorId: row.creator_id,
        sourcePackId: row.source_pack_id,
        title: row.title,
        brief: row.brief,
        studioName: row.studio_name,
        projectUrl: row.project_url,
        budgetMinCents: row.budget_min_cents,
        budgetMaxCents: row.budget_max_cents,
        deadline: row.deadline,
        status: "requested",
        quoteCents: null,
        quoteNote: "",
        quoteDue: null,
        paymentMode: null,
        paidAt: null,
        deliveryNote: "",
        deliveryUrl: null,
        createdAt: now,
        updatedAt: now,
        messages: [],
      });
      return { ok: true, id };
    },
    async act(id, action, p) {
      const c = s.commissions.get(id);
      if (!c || (c.studioId !== userId && c.creatorId !== userId)) return { ok: false, error: "Commission not found." };
      const t = TRANSITIONS[action];
      const role = c.studioId === userId ? "studio" : "creator";
      if (t.by !== role || !t.from.includes(c.status)) return { ok: false, error: "That step isn't available right now." };
      if (action === "accept" && c.paymentMode === "auxdrop" && (c.quoteCents ?? 0) > 0) return { ok: false, error: "Pay through checkout to accept this quote." };
      if (action === "quote") {
        const mode = p.payment_mode as "auxdrop" | "direct";
        const q = p.quote_cents as number;
        if (mode === "auxdrop" && (q < 100 || !s.payouts.get(userId)?.chargesEnabled)) return { ok: false, error: "Connect payouts before taking payment on AUXDROP." };
        c.quoteCents = q;
        c.paymentMode = mode;
        c.quoteNote = String(p.quote_note ?? "").slice(0, 2000);
        c.quoteDue = (p.quote_due as string) || null;
      }
      if (action === "deliver") {
        c.deliveryNote = String(p.delivery_note ?? "").slice(0, 4000);
        c.deliveryUrl = (p.delivery_url as string) || null;
      }
      c.status = t.to;
      c.updatedAt = new Date().toISOString();
      return { ok: true, status: c.status };
    },
    async list() {
      return [...s.commissions.values()]
        .filter((c) => c.studioId === userId || c.creatorId === userId)
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
        .map(localCommissionToView);
    },
    async get(id) {
      const c = s.commissions.get(id);
      return c && (c.studioId === userId || c.creatorId === userId) ? localCommissionToView(c) : null;
    },
    async addMessage(id, body) {
      const c = s.commissions.get(id);
      if (!c || (c.studioId !== userId && c.creatorId !== userId) || c.status === "declined" || c.status === "cancelled") {
        return { ok: false, error: "Commission not found." };
      }
      c.messages.push({ id: randomUUID(), authorId: userId, body, createdAt: new Date().toISOString() });
      return { ok: true };
    },
  };
}
