/**
 * Scout Desk: direct-hire commissions (Stage 5), independent of the backend.
 *   requested -> quoted (creator: price + pay on AUXDROP or directly)
 *   quoted -> active (studio accepts a direct quote, or pays an AUXDROP quote
 *             through Stripe Checkout; the webhook activates it)
 *   active -> delivered (creator: note and/or https link)
 *   delivered -> completed | active (studio: complete, or ask for changes)
 *   requested/quoted -> declined (creator) | cancelled (studio)
 * The database repeats every rule (check_commission(), commission_action()).
 */
import { z } from "zod";
import { fieldErrors } from "../auth/schemas";
import { MAX_COMMISSION_CENTS, MIN_PRICE_CENTS, dollarsToCents } from "../commerce/fees";
import { httpsUrlSchema } from "../validation/project";
import type { Commission, CommissionAction, CommissionStatus, PaymentMode } from "../types";
import type { Result } from "../publish/service";

export interface CommissionRow {
  creator_id: string;
  source_pack_id: string | null;
  title: string;
  brief: string;
  studio_name: string | null;
  project_url: string | null;
  budget_min_cents: number | null;
  budget_max_cents: number | null;
  deadline: string | null;
}

export interface CommissionBackend {
  userId: string;
  /** 5 requests/day, 15 for AUXDROP Studio (check_commission() repeats it). */
  checkRateLimit(): boolean | Promise<boolean>;
  dailyLimit?(): Promise<number>;
  checkMessageRateLimit(): boolean;
  findCreator(username: string): Promise<{ id: string; username: string; displayName: string; openToWork: boolean } | null>;
  findPack(slug: string): Promise<{ id: string; creatorId: string; slug: string; title: string } | null>;
  canReceivePayments(userId: string): Promise<boolean>;
  insert(row: CommissionRow): Promise<Result<{ id: string }>>;
  act(id: string, action: CommissionAction, payload: Record<string, unknown>): Promise<Result<{ status: CommissionStatus }>>;
  list(): Promise<Commission[]>;
  get(id: string): Promise<Commission | null>;
  addMessage(id: string, body: string): Promise<Result<object>>;
}

/** Emails the other party about a step (server-only; never exposes addresses to the browser). */
export interface CommissionNotifier {
  notify(args: { toUserId: string; replyToUserId: string | null; subject: string; text: string }): Promise<void>;
}

const optText = (max: number) =>
  z
    .string()
    .trim()
    .max(max)
    .nullable()
    .default(null)
    .transform((v) => (v ? v : null));

const moneyInput = z
  .union([z.string(), z.number()])
  .nullable()
  .default(null)
  .transform((v, ctx) => {
    if (v === null || v === "") return null;
    const c = dollarsToCents(v);
    if (c === null || c > MAX_COMMISSION_CENTS) {
      ctx.addIssue({ code: "custom", message: "Enter an amount up to $50,000" });
      return z.NEVER;
    }
    return c;
  });

const ISO_DATE = /^\d{4}-\d{2}-\d{2}$/;

export const commissionRequestSchema = z
  .object({
    creatorUsername: z.string().trim().toLowerCase().min(1).max(40),
    packSlug: optText(100),
    title: z.string().trim().min(3, "Add a short title").max(120),
    brief: z.string().trim().min(20, "Describe the work (at least 20 characters)").max(6000),
    studioName: optText(80),
    projectUrl: z
      .union([z.literal(""), httpsUrlSchema.pipe(z.string().max(500))])
      .nullable()
      .default(null)
      .transform((v) => (v ? v : null)),
    budgetMin: moneyInput,
    budgetMax: moneyInput,
    deadline: z
      .string()
      .trim()
      .nullable()
      .default(null)
      .transform((v) => (v ? v : null))
      .refine((v) => v === null || ISO_DATE.test(v), "Pick a date"),
  })
  .refine((v) => v.budgetMin === null || v.budgetMax === null || v.budgetMax >= v.budgetMin, {
    path: ["budgetMax"],
    message: "Max budget must be at least the min",
  });

export const quoteSchema = z.object({
  quote: z
    .union([z.string(), z.number()])
    .transform((v, ctx) => {
      const c = dollarsToCents(v);
      if (c === null || (c !== 0 && (c < MIN_PRICE_CENTS || c > MAX_COMMISSION_CENTS))) {
        ctx.addIssue({ code: "custom", message: "Quote $0, or $1 to $50,000" });
        return z.NEVER;
      }
      return c;
    }),
  paymentMode: z.enum(["auxdrop", "direct"]),
  note: z.string().trim().max(2000).default(""),
  due: z
    .string()
    .trim()
    .default("")
    .refine((v) => v === "" || ISO_DATE.test(v), "Pick a date"),
});

export const deliverSchema = z
  .object({
    note: z.string().trim().max(4000).default(""),
    url: z
      .union([z.literal(""), httpsUrlSchema.pipe(z.string().max(500))])
      .default("")
      .transform((v) => v || ""),
  })
  .refine((v) => v.note.length >= 5 || v.url, { path: ["note"], message: "Add a delivery link or a note" });

export const messageSchema = z.object({ body: z.string().trim().min(1, "Write a message").max(4000) });

/** Who may take which step from which status (mirrors commission_action()). */
export const TRANSITIONS: Record<CommissionAction, { by: "studio" | "creator"; from: CommissionStatus[]; to: CommissionStatus }> = {
  quote: { by: "creator", from: ["requested", "quoted"], to: "quoted" },
  decline: { by: "creator", from: ["requested", "quoted"], to: "declined" },
  cancel: { by: "studio", from: ["requested", "quoted"], to: "cancelled" },
  accept: { by: "studio", from: ["quoted"], to: "active" },
  deliver: { by: "creator", from: ["active"], to: "delivered" },
  request_changes: { by: "studio", from: ["delivered"], to: "active" },
  complete: { by: "studio", from: ["delivered"], to: "completed" },
};

export function allowedActions(c: Pick<Commission, "status" | "paymentMode" | "quoteCents" | "studio" | "creator">, userId: string): CommissionAction[] {
  const role = userId === c.studio.id ? "studio" : userId === c.creator.id ? "creator" : null;
  if (!role) return [];
  return (Object.keys(TRANSITIONS) as CommissionAction[]).filter((a) => {
    const t = TRANSITIONS[a];
    if (t.by !== role || !t.from.includes(c.status)) return false;
    // A paid quote is accepted by paying (checkout), not by this button.
    if (a === "accept" && c.paymentMode === "auxdrop" && (c.quoteCents ?? 0) > 0) return false;
    return true;
  });
}

const fail = (e: z.ZodError) => {
  const fe = fieldErrors(e);
  return { ok: false as const, error: Object.values(fe)[0] ?? "Check the form.", fieldErrors: fe };
};

export async function requestCommission(
  backend: CommissionBackend,
  notifier: CommissionNotifier,
  studio: { username: string; displayName: string },
  raw: unknown,
  siteUrl: string,
): Promise<Result<{ id: string }>> {
  const parsed = commissionRequestSchema.safeParse(raw);
  if (!parsed.success) return fail(parsed.error);
  const v = parsed.data;
  const creator = await backend.findCreator(v.creatorUsername);
  if (!creator) return { ok: false, error: "Creator not found." };
  if (creator.id === backend.userId) return { ok: false, error: "You can't hire yourself." };
  let pack: { id: string; title: string } | null = null;
  if (v.packSlug) {
    const p = await backend.findPack(v.packSlug);
    if (!p || p.creatorId !== creator.id) return { ok: false, error: "Pack not found." };
    pack = p;
  }
  if (!creator.openToWork && !pack) return { ok: false, error: `${creator.displayName} isn't taking commissions right now.` };
  if (!(await backend.checkRateLimit())) {
    const limit = (await backend.dailyLimit?.()) ?? 5;
    return { ok: false, error: `You've sent ${limit} commission requests today. Try again tomorrow.` };
  }

  const res = await backend.insert({
    creator_id: creator.id,
    source_pack_id: pack?.id ?? null,
    title: v.title,
    brief: v.brief,
    studio_name: v.studioName,
    project_url: v.projectUrl,
    budget_min_cents: v.budgetMin,
    budget_max_cents: v.budgetMax,
    deadline: v.deadline,
  });
  if (!res.ok) return res;
  await safeNotify(notifier, {
    toUserId: creator.id,
    replyToUserId: backend.userId,
    subject: `[AUXDROP] Commission request: ${v.title}`,
    text: [
      `${studio.displayName} (@${studio.username}) wants to hire you on AUXDROP.`,
      "",
      v.title,
      v.studioName ? `Studio: ${v.studioName}` : null,
      pack ? `About your pack: ${pack.title}` : null,
      "",
      v.brief,
      "",
      `Quote, decline, or message them: ${siteUrl}/account/commissions/${res.id}`,
    ]
      .filter((l) => l !== null)
      .join("\n"),
  });
  return res;
}

export async function takeCommissionAction(
  backend: CommissionBackend,
  notifier: CommissionNotifier,
  id: string,
  action: CommissionAction,
  raw: unknown,
  siteUrl: string,
): Promise<Result<{ status: CommissionStatus }>> {
  const c = await backend.get(id);
  if (!c) return { ok: false, error: "Commission not found." };
  if (!allowedActions(c, backend.userId).includes(action)) return { ok: false, error: "That step isn't available right now." };

  let payload: Record<string, unknown> = {};
  if (action === "quote") {
    const q = quoteSchema.safeParse(raw);
    if (!q.success) return fail(q.error);
    const mode: PaymentMode = q.data.quote === 0 ? "direct" : q.data.paymentMode;
    if (mode === "auxdrop" && !(await backend.canReceivePayments(backend.userId))) {
      return { ok: false, error: "Connect payouts (Account → Selling) before taking payment on AUXDROP, or choose to invoice directly." };
    }
    payload = { quote_cents: q.data.quote, payment_mode: mode, quote_note: q.data.note, quote_due: q.data.due };
  } else if (action === "deliver") {
    const d = deliverSchema.safeParse(raw);
    if (!d.success) return fail(d.error);
    payload = { delivery_note: d.data.note, delivery_url: d.data.url };
  }
  const res = await backend.act(id, action, payload);
  if (!res.ok) return res;

  const studioSide = backend.userId === c.studio.id;
  const other = studioSide ? c.creator : c.studio;
  const me = studioSide ? c.studio : c.creator;
  const what: Partial<Record<CommissionAction, string>> = {
    quote: "sent you a quote",
    decline: "declined your request",
    cancel: "cancelled the request",
    accept: "accepted your quote. Work can start",
    deliver: "delivered the work",
    request_changes: "asked for changes",
    complete: "marked the commission complete",
  };
  await safeNotify(notifier, {
    toUserId: other.id,
    replyToUserId: null,
    subject: `[AUXDROP] ${me.displayName} ${what[action]?.split(".")[0] ?? "updated"}: ${c.title}`,
    text: `${me.displayName} (@${me.username}) ${what[action]}.\n\n${c.title}\n\nOpen it: ${siteUrl}/account/commissions/${c.id}`,
  });
  return res;
}

export async function postCommissionMessage(backend: CommissionBackend, id: string, raw: unknown): Promise<Result<object>> {
  const m = messageSchema.safeParse(raw);
  if (!m.success) return fail(m.error);
  if (!backend.checkMessageRateLimit()) return { ok: false, error: "You're sending messages too fast. Try again later." };
  return backend.addMessage(id, m.data.body);
}

async function safeNotify(n: CommissionNotifier, args: Parameters<CommissionNotifier["notify"]>[0]) {
  try {
    await n.notify(args);
  } catch (e) {
    console.error("[commission] email failed:", e instanceof Error ? e.message : e);
  }
}

export function friendlyCommissionError(message: string | undefined): string {
  const m = message ?? "";
  if (/same creator/i.test(m)) return "You've already sent this creator 2 requests today.";
  if (/Rate limit/i.test(m)) return "You've hit today's limit. Try again tomorrow.";
  if (/not taking commissions/i.test(m)) return "This creator isn't taking commissions right now.";
  if (/Connect payouts/i.test(m)) return "Connect payouts before taking payment on AUXDROP.";
  if (/checkout/i.test(m)) return "Pay through checkout to accept this quote.";
  if (/not found/i.test(m)) return "Commission not found.";
  if (/Only the/i.test(m)) return "That step isn't available right now.";
  if (/not_to_self/i.test(m)) return "You can't hire yourself.";
  return "That didn't work. Please try again.";
}
