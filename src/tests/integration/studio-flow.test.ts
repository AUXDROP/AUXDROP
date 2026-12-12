// @vitest-environment node
/**
 * AUXDROP Studio on the local backend (same service code as production;
 * database versions in schema-studio.test.ts): demo checkout + cancel,
 * Studio-only shortlist and saved searches, higher daily contact limits,
 * account export and deletion.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { localSignUp } from "@/lib/auth/local";
import { localStore, resetLocalStore, hiddenKey } from "@/lib/local/store";
import { limiter } from "@/lib/rate-limit";
import { createLocalInquiryBackend } from "@/lib/inquiries/local-backend";
import { sendInquiry, type InquiryMailer } from "@/lib/inquiries/service";
import { createLocalCommissionBackend } from "@/lib/commissions/local-backend";
import { requestCommission, type CommissionNotifier } from "@/lib/commissions/service";
import { deleteLocalAccount, exportLocalData } from "@/lib/account/local";
import { createLocalStudioBackend, createLocalStudioPlanStore, isLocalStudio } from "@/lib/studio/local-backend";
import {
  deleteSavedSearch,
  editShortlistNote,
  openStudioBilling,
  saveSearch,
  shortlistCreator,
  startStudioCheckout,
  unshortlistCreator,
  type StudioGateway,
} from "@/lib/studio/service";

const SITE = "https://auxdrop.test";
const DEMO: StudioGateway = {
  mode: "demo",
  available: true,
  createStudioCheckout: async (r) => ({ url: r.successUrl.replace(SITE, "") }),
  billingPortal: async (_c, u) => u,
};

function signUp(username: string) {
  const r = localSignUp({ displayName: username.toUpperCase(), username, email: `${username}@example.com`, password: "password1" });
  if (!r.ok) throw new Error(r.error);
  return r.user;
}
const openToWork = (id: string) => void (localStore().profiles.get(id)!.openToWork = true);
const makeStudio = (id: string) =>
  localStore().studioPlans.set(id, { plan: "studio", status: "active", stripeCustomerId: null, stripeSubscriptionId: null, currentPeriodEnd: null });

const mailer: InquiryMailer = { deliver: async () => "not_configured" };
const notifier = { notify: async () => {} } as CommissionNotifier;
const inquiry = (recipientUsername: string) => ({
  recipientUsername,
  kind: "commission",
  subject: "UI sounds for a roguelike",
  message: "We need about 40 UI sounds for a deckbuilder. Budget and timeline in the brief.",
  studioName: "Tiny Studio",
  projectUrl: "https://tiny.example/game",
});
const brief = { title: "UI set", brief: "Forty UI sounds: clicks, confirms, card draws, rare-card stingers.", budgetMin: "300", budgetMax: "600", deadline: "2027-02-01" };

beforeEach(() => {
  resetLocalStore();
  for (const k of ["inquiry", "inquiryStudio", "commission", "commissionStudio"] as const) limiter(k).reset();
});

describe("plan", () => {
  it("demo checkout turns Studio on, cancel turns it off; a second checkout is refused", async () => {
    const u = signUp("studio1");
    const store = createLocalStudioPlanStore();
    expect(await startStudioCheckout(store, DEMO, { id: u.id, email: u.email }, SITE)).toEqual({ ok: true, url: "/account/studio?upgraded=1" });
    expect(isLocalStudio(u.id)).toBe(true);
    expect(await startStudioCheckout(store, DEMO, { id: u.id, email: u.email }, SITE)).toMatchObject({ ok: false, error: /already/ });
    expect(await openStudioBilling(store, DEMO, u.id, SITE)).toEqual({ ok: true, url: "/account/studio" });
    expect(isLocalStudio(u.id)).toBe(false);
  });

  it("is refused when payments are off or the Studio price isn't set", async () => {
    const u = signUp("studio2");
    const store = createLocalStudioPlanStore();
    expect(await startStudioCheckout(store, { ...DEMO, mode: "off" }, { id: u.id, email: u.email }, SITE)).toMatchObject({ ok: false });
    expect(await startStudioCheckout(store, { ...DEMO, mode: "stripe", available: false }, { id: u.id, email: u.email }, SITE)).toMatchObject({ ok: false });
    expect(isLocalStudio(u.id)).toBe(false);
  });

  it("Creator Pro and Studio are separate: Pro alone gives no Studio perks", async () => {
    const u = signUp("both");
    localStore().plans.set(u.id, { plan: "pro", status: "active", stripeCustomerId: "cus_abc", stripeSubscriptionId: null, currentPeriodEnd: null });
    expect(isLocalStudio(u.id)).toBe(false);
    // The Studio checkout reuses the Pro Stripe customer.
    let seen: string | null = null;
    await startStudioCheckout(createLocalStudioPlanStore(), { ...DEMO, createStudioCheckout: async (r) => ((seen = r.customerId), { url: "/x" }) }, { id: u.id, email: u.email }, SITE);
    expect(seen).toBe("cus_abc");
  });
});

describe("shortlist + saved searches", () => {
  it("needs an active plan to add, keeps rows readable and removable after it lapses", async () => {
    const s = signUp("studio3");
    const c = signUp("creator3");
    const b = createLocalStudioBackend(s.id);
    expect(await shortlistCreator(b, "creator3")).toMatchObject({ ok: false, error: /AUXDROP Studio/ });
    expect(await saveSearch(b, { scope: "creators", query: "open=1" })).toMatchObject({ ok: false, error: /AUXDROP Studio/ });

    makeStudio(s.id);
    expect(await shortlistCreator(b, "creator3", "Great foley")).toEqual({ ok: true });
    expect(await shortlistCreator(b, "creator3")).toEqual({ ok: true }); // already there: no duplicate
    expect(await shortlistCreator(b, "studio3")).toMatchObject({ ok: false, error: /yourself/ });
    expect(await shortlistCreator(b, "nobody-here")).toMatchObject({ ok: false, error: /not found/ });
    expect(await editShortlistNote(b, c.id, "x".repeat(281))).toMatchObject({ ok: false });
    expect(await editShortlistNote(b, c.id, "Call after GDC")).toEqual({ ok: true });
    expect((await b.listShortlist()).map((e) => [e.creator.username, e.note])).toEqual([["creator3", "Call after GDC"]]);
    // Private: nothing about the shortlist is visible from the creator's side.
    expect(await createLocalStudioBackend(c.id).listShortlist()).toEqual([]);

    const saved = await saveSearch(b, { scope: "creators", query: "?open=1&role=sound_designer&evil=<script>", name: "" });
    expect(saved).toMatchObject({ ok: true });
    const [row] = await b.listSavedSearches();
    expect(row).toMatchObject({ scope: "creators", query: "role=sound_designer&open=1", name: "Creators: sound_designer, open" });
    expect(await saveSearch(b, { scope: "creators", query: "open=1", name: row!.name })).toMatchObject({ ok: false, error: /same name|that name/ });

    // Lapsed plan: read + remove still work, adding and editing don't.
    localStore().studioPlans.get(s.id)!.status = "canceled";
    expect(await b.listShortlist()).toHaveLength(1);
    expect(await editShortlistNote(b, c.id, "nope")).toMatchObject({ ok: false });
    expect(await unshortlistCreator(b, c.id)).toEqual({ ok: true });
    expect(await deleteSavedSearch(b, row!.id)).toEqual({ ok: true });
    expect(await b.listShortlist()).toEqual([]);
    expect(await b.listSavedSearches()).toEqual([]);
  });

  it("hides hidden creators and caps saved searches at 25", async () => {
    const s = signUp("studio4");
    const c = signUp("creator4");
    makeStudio(s.id);
    const b = createLocalStudioBackend(s.id);
    await shortlistCreator(b, "creator4");
    localStore().hidden.set(hiddenKey("profile", c.id), { hiddenAt: new Date().toISOString(), hiddenBy: "admin" });
    expect(await b.listShortlist()).toEqual([]);
    for (let i = 0; i < 25; i++) expect(await saveSearch(b, { scope: "packs", query: `q=s${i}`, name: `s${i}` })).toMatchObject({ ok: true });
    expect(await saveSearch(b, { scope: "packs", query: "q=one-more", name: "one more" })).toMatchObject({ ok: false, error: /25/ });
  });
});

describe("contact limits", () => {
  it("Studio members can send 30 inquiries a day (free: 10); still 2 per creator", async () => {
    const s = signUp("studio5");
    const targets = Array.from({ length: 31 }, (_, i) => {
      const c = signUp(`target${i}`);
      openToWork(c.id);
      return `target${i}`;
    });
    const b = createLocalInquiryBackend(s.id);
    const me = { username: "studio5", displayName: "S" };
    for (const t of targets.slice(0, 10)) expect((await sendInquiry(b, mailer, me, inquiry(t))).ok).toBe(true);
    expect(await sendInquiry(b, mailer, me, inquiry(targets[10]!))).toMatchObject({ ok: false, error: /10 inquiries today/ });

    makeStudio(s.id);
    for (const t of targets.slice(10, 30)) expect((await sendInquiry(b, mailer, me, inquiry(t))).ok).toBe(true);
    expect(await sendInquiry(b, mailer, me, inquiry(targets[30]!))).toMatchObject({ ok: false, error: /30 inquiries today/ });

    // Backend cap on its own (mirrors check_inquiry()).
    limiter("inquiryStudio").reset();
    expect(await sendInquiry(b, mailer, me, inquiry(targets[30]!))).toMatchObject({ ok: false, error: /30 inquiries today/ });
  });

  it("Studio members can send 15 commission requests a day (free: 5)", async () => {
    const s = signUp("studio6");
    const names = Array.from({ length: 16 }, (_, i) => {
      const c = signUp(`hire${i}`);
      openToWork(c.id);
      return `hire${i}`;
    });
    const b = createLocalCommissionBackend(s.id);
    for (const n of names.slice(0, 5)) expect(await requestCommission(b, notifier, s, { creatorUsername: n, ...brief }, SITE)).toMatchObject({ ok: true });
    expect(await requestCommission(b, notifier, s, { creatorUsername: names[5]!, ...brief }, SITE)).toMatchObject({ ok: false, error: /5 commission requests/ });
    makeStudio(s.id);
    for (const n of names.slice(5, 15)) expect(await requestCommission(b, notifier, s, { creatorUsername: n, ...brief }, SITE)).toMatchObject({ ok: true });
    expect(await requestCommission(b, notifier, s, { creatorUsername: names[15]!, ...brief }, SITE)).toMatchObject({ ok: false, error: /15 commission requests/ });
  });
});

describe("account data", () => {
  it("exports the plan, shortlist, and saved searches; deletion removes them (both sides)", async () => {
    const s = signUp("studio7");
    const c = signUp("creator7");
    makeStudio(s.id);
    const b = createLocalStudioBackend(s.id);
    await shortlistCreator(b, "creator7", "note");
    await saveSearch(b, { scope: "packs", query: "engine=unity", name: "Unity packs" });
    const out = exportLocalData(s.id) as { studio: { plan: unknown; shortlist: unknown[]; saved_searches: unknown[] } };
    expect(out.studio.plan).toMatchObject({ plan: "studio", status: "active" });
    expect(out.studio.shortlist).toEqual([expect.objectContaining({ creator_id: c.id, note: "note" })]);
    expect(out.studio.saved_searches).toEqual([expect.objectContaining({ name: "Unity packs", scope: "packs", query: "engine=unity" })]);

    expect(deleteLocalAccount(c.id)).toBe(true);
    expect(localStore().studioShortlist.size).toBe(0);
    expect(deleteLocalAccount(s.id)).toBe(true);
    expect(localStore().studioPlans.size).toBe(0);
    expect(localStore().studioSavedSearches.size).toBe(0);
  });
});
