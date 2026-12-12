// @vitest-environment node
/**
 * Stage 5 money rules: fee split, price limits, Stripe request encoding,
 * webhook signatures, checkout rules (with a recording gateway), and webhook
 * handling. Runs on the in-memory commerce store.
 */
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { randomUUID } from "node:crypto";
import { dollarsToCents, feeBpsFor, formatUsd, isValidPackPrice, splitAmount } from "@/lib/commerce/fees";
import { encodeForm, signStripePayload, verifyStripeSignature } from "@/lib/commerce/stripe";
import {
  connectPayouts,
  handleStripeEvent,
  startCommissionCheckout,
  startPackCheckout,
  startProCheckout,
  type CheckoutRequest,
  type PaymentGateway,
} from "@/lib/commerce/service";
import { createLocalCommerceStore, isLocalPro } from "@/lib/commerce/local-store";
import { createStripeGateway } from "@/lib/commerce/gateway";
import { localStore, resetLocalStore } from "@/lib/local/store";

const SITE = "https://auxdrop.com";

function recordingGateway(mode: PaymentGateway["mode"] = "stripe") {
  const checkouts: CheckoutRequest[] = [];
  const refunds: string[] = [];
  const reversals: string[] = [];
  const gw: PaymentGateway = {
    mode,
    proIntervals: ["month", "year"],
    createConnectedAccount: async () => "acct_test123",
    onboardingLink: async () => "https://connect.stripe.com/setup/x",
    retrieveAccount: async () => ({ chargesEnabled: true, payoutsEnabled: true, detailsSubmitted: true }),
    dashboardLink: async () => "https://connect.stripe.com/express/x",
    createCheckout: async (r) => {
      checkouts.push(r);
      return { id: `cs_test_${checkouts.length}`, url: `https://checkout.stripe.com/c/pay/cs_test_${checkouts.length}` };
    },
    createProCheckout: async () => ({ url: "https://checkout.stripe.com/c/pay/sub" }),
    billingPortal: async () => "https://billing.stripe.com/p/x",
    refund: async (pi) => {
      refunds.push(pi);
    },
    reverseDisputedTransfer: async (charge, dispute) => {
      reversals.push(`${charge}:${dispute}`);
    },
  };
  return { gw, checkouts, refunds, reversals };
}

function seedPack(opts: { priceCents: number | null; files?: number; creatorId?: string }) {
  const s = localStore();
  const creatorId = opts.creatorId ?? randomUUID();
  const id = randomUUID();
  const slug = `pack-${id.slice(0, 6)}`;
  s.packs.set(id, {
    id,
    creatorId,
    slug,
    title: "Blaster Kit",
    summary: "",
    description: "",
    category: "sfx",
    coverImagePath: `${creatorId}/c.png`,
    storeUrl: null,
    priceLabel: null,
    priceCents: opts.priceCents,
    licenseType: "royalty_free_unlimited",
    licenseNotes: "",
    aiDisclosure: "Human-Performed",
    fileCount: null,
    fileFormats: [],
    sampleRateHz: null,
    bitDepth: null,
    loopable: null,
    ucsNamed: false,
    itemIds: [],
    deliverables: [],
    createdAt: new Date().toISOString(),
    updatedAt: new Date().toISOString(),
  });
  for (let i = 0; i < (opts.files ?? 1); i++) {
    const fid = randomUUID();
    s.packFiles.set(fid, {
      id: fid,
      packId: id,
      creatorId,
      storagePath: `${creatorId}/${id}/${fid}.wav`,
      originalName: `f${i}.wav`,
      displayName: `F${i}`,
      folder: "",
      ucsCatId: null,
      fileSizeBytes: 1000,
      durationSeconds: 1,
      sampleRateHz: 48000,
      bitDepth: 24,
      channels: 2,
      loopable: false,
      loopStartSample: null,
      loopEndSample: null,
      sortOrder: i,
      createdAt: new Date().toISOString(),
    });
  }
  return { id, slug, creatorId };
}

const ready = (uid: string) => localStore().payouts.set(uid, { stripeAccountId: "acct_ready1", chargesEnabled: true, payoutsEnabled: true, detailsSubmitted: true });

beforeEach(() => resetLocalStore());
afterEach(() => vi.unstubAllGlobals());

describe("fees and prices", () => {
  it("splits 10% standard and 5% Creator Pro, fee rounded to the cent, parts add up", () => {
    expect(feeBpsFor(false)).toBe(1000);
    expect(feeBpsFor(true)).toBe(500);
    expect(splitAmount(1200, 1000)).toEqual({ platformFeeCents: 120, creatorPayoutCents: 1080 });
    expect(splitAmount(1200, 500)).toEqual({ platformFeeCents: 60, creatorPayoutCents: 1140 });
    expect(splitAmount(999, 1000)).toEqual({ platformFeeCents: 100, creatorPayoutCents: 899 });
    expect(splitAmount(0, 1000)).toEqual({ platformFeeCents: 0, creatorPayoutCents: 0 });
    for (const n of [101, 333, 4999, 100000]) {
      const s = splitAmount(n, 1000);
      expect(s.platformFeeCents + s.creatorPayoutCents).toBe(n);
    }
    expect(() => splitAmount(12.5, 1000)).toThrow();
    expect(() => splitAmount(100, 5000)).toThrow();
  });

  it("prices are free or $1 to $1,000; dollar input parses safely", () => {
    expect([null, 0, 100, 1299, 100000].every(isValidPackPrice)).toBe(true);
    expect([1, 99, 100001, -100, 12.5].some(isValidPackPrice)).toBe(false);
    expect(dollarsToCents("12")).toBe(1200);
    expect(dollarsToCents("$12.5")).toBe(1250);
    expect(dollarsToCents("1,250.99")).toBe(125099);
    expect(dollarsToCents("")).toBe(null);
    expect(dollarsToCents("12.345")).toBe(null);
    expect(dollarsToCents("-5")).toBe(null);
    expect(dollarsToCents("1e3")).toBe(null);
    expect(formatUsd(0)).toBe("Free");
    expect(formatUsd(1299)).toBe("$12.99");
  });
});

describe("Stripe client", () => {
  it("encodes nested params with Stripe's bracket syntax", () => {
    const body = encodeForm({ a: 1, b: { c: "x y", d: [{ e: true }] }, skip: null });
    expect(decodeURIComponent(body)).toBe("a=1&b[c]=x+y&b[d][0][e]=true");
  });

  it("verifies webhook signatures and rejects tampering, wrong secrets, and replays", () => {
    const secret = "whsec_test";
    const body = JSON.stringify({ id: "evt_1", type: "checkout.session.completed" });
    const now = 1_800_000_000;
    const header = signStripePayload(body, secret, now);
    expect(verifyStripeSignature(body, header, secret, now)).toBe(true);
    expect(verifyStripeSignature(body + " ", header, secret, now)).toBe(false);
    expect(verifyStripeSignature(body, header, "whsec_other", now)).toBe(false);
    expect(verifyStripeSignature(body, header, secret, now + 301)).toBe(false);
    expect(verifyStripeSignature(body, null, secret, now)).toBe(false);
    expect(verifyStripeSignature(body, "t=abc,v1=", secret, now)).toBe(false);
    // Stripe may send several v1 signatures during secret rotation.
    expect(verifyStripeSignature(body, `${header},v1=deadbeef`, secret, now)).toBe(true);
  });

  it("Checkout is a destination charge: application fee to AUXDROP, the rest to the creator's account", async () => {
    const calls: { url: string; body: string; headers: Record<string, string> }[] = [];
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      calls.push({ url, body: String(init.body), headers: init.headers as Record<string, string> });
      return new Response(JSON.stringify({ id: "cs_1", url: "https://checkout.stripe.com/c/pay/cs_1" }), { status: 200 });
    });
    const gw = createStripeGateway("sk_test_x", { month: "price_m", year: null });
    expect(gw.proIntervals).toEqual(["month"]);
    await gw.createCheckout({
      orderId: "ord-1",
      title: "Blaster Kit",
      description: "d",
      amountCents: 1200,
      platformFeeCents: 120,
      destinationAccount: "acct_abc",
      buyerEmail: "b@example.com",
      successUrl: `${SITE}/ok`,
      cancelUrl: `${SITE}/no`,
    });
    const p = new URLSearchParams(calls[0]!.body);
    expect(calls[0]!.url).toBe("https://api.stripe.com/v1/checkout/sessions");
    expect(calls[0]!.headers.Authorization).toBe("Bearer sk_test_x");
    expect(calls[0]!.headers["Idempotency-Key"]).toBe("checkout-ord-1");
    expect(p.get("mode")).toBe("payment");
    expect(p.get("payment_intent_data[application_fee_amount]")).toBe("120");
    expect(p.get("payment_intent_data[transfer_data][destination]")).toBe("acct_abc");
    expect(p.get("line_items[0][price_data][unit_amount]")).toBe("1200");
    expect(p.get("metadata[order_id]")).toBe("ord-1");
  });

  it("refunds reverse the creator's transfer and AUXDROP's fee, once per payment", async () => {
    const calls: { url: string; body: string; headers: Record<string, string> }[] = [];
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      calls.push({ url, body: String(init.body), headers: init.headers as Record<string, string> });
      return new Response(JSON.stringify({ id: "re_1" }), { status: 200 });
    });
    await createStripeGateway("sk_test_x", { month: null, year: null }).refund("pi_9");
    const p = new URLSearchParams(calls[0]!.body);
    expect(calls[0]!.url).toBe("https://api.stripe.com/v1/refunds");
    expect(calls[0]!.headers["Idempotency-Key"]).toBe("refund-pi_9");
    expect(p.get("payment_intent")).toBe("pi_9");
    expect(p.get("reverse_transfer")).toBe("true");
    expect(p.get("refund_application_fee")).toBe("true");
  });
});

describe("Stripe client: dispute transfer reversal", () => {
  function stub(transfer: unknown) {
    const calls: { url: string; method: string; body: string; headers: Record<string, string> }[] = [];
    vi.stubGlobal("fetch", async (url: string, init: RequestInit) => {
      calls.push({ url, method: String(init.method), body: String(init.body), headers: init.headers as Record<string, string> });
      return new Response(JSON.stringify(url.includes("/charges/") ? { id: "ch_1", transfer } : { id: "trr_1" }), { status: 200 });
    });
    return calls;
  }
  const gw = () => createStripeGateway("sk_test_x", { month: null, year: null });

  it("reverses what is left of the creator's transfer, keyed per dispute", async () => {
    const calls = stub({ id: "tr_1", amount: 1350, amount_reversed: 0 });
    await gw().reverseDisputedTransfer("ch_1", "dp_1");
    expect(calls[0]!.url).toBe("https://api.stripe.com/v1/charges/ch_1?expand%5B0%5D=transfer");
    expect(calls[1]!.url).toBe("https://api.stripe.com/v1/transfers/tr_1/reversals");
    expect(calls[1]!.headers["Idempotency-Key"]).toBe("dispute-reversal-dp_1");
    expect(new URLSearchParams(calls[1]!.body).get("amount")).toBe("1350");
  });

  it("does nothing when the transfer is already fully reversed or the charge has none", async () => {
    let calls = stub({ id: "tr_1", amount: 1350, amount_reversed: 1350 });
    await gw().reverseDisputedTransfer("ch_1", "dp_1");
    expect(calls).toHaveLength(1);
    calls = stub(null);
    await gw().reverseDisputedTransfer("ch_1", "dp_1");
    expect(calls).toHaveLength(1);
  });
});

describe("pack checkout", () => {
  it("charges the server-side price with a 10% fee to the creator's connected account", async () => {
    const store = createLocalCommerceStore();
    const { gw, checkouts } = recordingGateway();
    const p = seedPack({ priceCents: 1500 });
    ready(p.creatorId);
    const buyer = { id: randomUUID(), email: "b@example.com" };
    const r = await startPackCheckout(store, gw, buyer, p.slug, SITE);
    expect(r).toEqual({ ok: true, url: "https://checkout.stripe.com/c/pay/cs_test_1" });
    expect(checkouts[0]).toMatchObject({ amountCents: 1500, platformFeeCents: 150, destinationAccount: "acct_ready1" });
    const order = [...localStore().orders.values()][0]!;
    expect(order).toMatchObject({ status: "pending", amountCents: 1500, feeBps: 1000, platformFeeCents: 150, creatorPayoutCents: 1350, checkoutSessionId: "cs_test_1" });
  });

  it("Creator Pro sellers pay 5%", async () => {
    const store = createLocalCommerceStore();
    const { gw, checkouts } = recordingGateway();
    const p = seedPack({ priceCents: 2000 });
    ready(p.creatorId);
    await store.savePlan(p.creatorId, { plan: "pro", status: "active" });
    await startPackCheckout(store, gw, { id: randomUUID(), email: "b@x.io" }, p.slug, SITE);
    expect(checkouts[0]!.platformFeeCents).toBe(100);
  });

  it("refuses when payouts aren't ready, payments are off, no files, not for sale, or it's your own pack", async () => {
    const store = createLocalCommerceStore();
    const buyer = { id: randomUUID(), email: "b@x.io" };
    const notReady = seedPack({ priceCents: 1500 });
    expect(await startPackCheckout(store, recordingGateway().gw, buyer, notReady.slug, SITE)).toMatchObject({ ok: false, error: /payouts/ });
    ready(notReady.creatorId);
    expect(await startPackCheckout(store, recordingGateway("off").gw, buyer, notReady.slug, SITE)).toMatchObject({ ok: false, error: /switched on/ });
    const empty = seedPack({ priceCents: 1500, files: 0 });
    expect(await startPackCheckout(store, recordingGateway().gw, buyer, empty.slug, SITE)).toMatchObject({ ok: false, error: /files/ });
    const unpriced = seedPack({ priceCents: null });
    expect(await startPackCheckout(store, recordingGateway().gw, buyer, unpriced.slug, SITE)).toMatchObject({ ok: false, error: /isn't sold/ });
    expect(await startPackCheckout(store, recordingGateway().gw, { id: notReady.creatorId, email: "c@x.io" }, notReady.slug, SITE)).toMatchObject({ ok: false });
    expect(await startPackCheckout(store, recordingGateway().gw, buyer, "nope", SITE)).toMatchObject({ ok: false, error: "Pack not found." });
    expect(localStore().orders.size).toBe(0);
  });

  it("free packs complete at once without Stripe (works with payments off); a second get creates nothing", async () => {
    const store = createLocalCommerceStore();
    const { gw, checkouts } = recordingGateway("off");
    const p = seedPack({ priceCents: 0 });
    const buyer = { id: randomUUID(), email: "b@x.io" };
    expect(await startPackCheckout(store, gw, buyer, p.slug, SITE)).toEqual({ ok: true, url: `/account/purchases?pack=${p.slug}` });
    expect(await startPackCheckout(store, gw, buyer, p.slug, SITE)).toMatchObject({ ok: true });
    expect(checkouts).toHaveLength(0);
    const orders = [...localStore().orders.values()];
    expect(orders).toHaveLength(1);
    expect(orders[0]).toMatchObject({ status: "paid", amountCents: 0 });
  });
});

describe("webhooks", () => {
  async function pendingOrder() {
    const store = createLocalCommerceStore();
    const { gw } = recordingGateway();
    const p = seedPack({ priceCents: 1500 });
    ready(p.creatorId);
    const buyer = { id: randomUUID(), email: "b@x.io" };
    await startPackCheckout(store, gw, buyer, p.slug, SITE);
    return { store, order: [...localStore().orders.values()][0]!, p, buyer };
  }
  const ev = (type: string, object: Record<string, unknown>) => ({ id: `evt_${randomUUID()}`, type, data: { object } });

  it("only a paid checkout.session.completed marks the order paid; replays are harmless", async () => {
    const { store, order } = await pendingOrder();
    await handleStripeEvent(store, ev("checkout.session.completed", { id: "cs_test_1", mode: "payment", payment_status: "unpaid", metadata: { order_id: order.id } }));
    expect(order.status).toBe("pending");
    const paid = ev("checkout.session.completed", { id: "cs_test_1", mode: "payment", payment_status: "paid", payment_intent: "pi_1", metadata: { order_id: order.id } });
    expect(await handleStripeEvent(store, paid)).toBe("handled");
    expect(order).toMatchObject({ status: "paid", paymentIntentId: "pi_1" });
    await handleStripeEvent(store, paid);
    expect(order.status).toBe("paid");
    await handleStripeEvent(store, ev("charge.refunded", { payment_intent: "pi_1", refunded: false }));
    expect(order.status).toBe("paid");
    await handleStripeEvent(store, ev("charge.refunded", { payment_intent: "pi_1", refunded: true }));
    expect(order.status).toBe("refunded");
  });

  it("expired sessions close pending orders; unknown events are ignored", async () => {
    const { store, order } = await pendingOrder();
    await handleStripeEvent(store, ev("checkout.session.expired", { id: "cs_test_1" }));
    expect(order.status).toBe("expired");
    expect(await handleStripeEvent(store, ev("invoice.created", {}))).toBe("ignored");
  });

  it("account.updated keeps payout status current", async () => {
    const store = createLocalCommerceStore();
    const uid = randomUUID();
    localStore().payouts.set(uid, { stripeAccountId: "acct_abc", chargesEnabled: false, payoutsEnabled: false, detailsSubmitted: false });
    await handleStripeEvent(store, ev("account.updated", { id: "acct_abc", charges_enabled: true, payouts_enabled: true, details_submitted: true }));
    expect(localStore().payouts.get(uid)).toMatchObject({ chargesEnabled: true, payoutsEnabled: true });
  });

  it("subscriptions turn Creator Pro on and off", async () => {
    const store = createLocalCommerceStore();
    const uid = randomUUID();
    await handleStripeEvent(store, ev("checkout.session.completed", { mode: "subscription", payment_status: "paid", customer: "cus_1", subscription: "sub_1", metadata: { auxdrop_user_id: uid } }));
    expect(isLocalPro(uid)).toBe(true);
    await handleStripeEvent(store, ev("customer.subscription.updated", { id: "sub_1", customer: "cus_1", status: "past_due", current_period_end: 1_800_000_000 }));
    expect(isLocalPro(uid)).toBe(false);
    expect(localStore().plans.get(uid)).toMatchObject({ plan: "pro", status: "past_due" });
    await handleStripeEvent(store, ev("customer.subscription.deleted", { id: "sub_1", customer: "cus_1", status: "active" }));
    expect(localStore().plans.get(uid)).toMatchObject({ plan: "free", status: "canceled" });
  });

  it("paying an AUXDROP quote activates the commission", async () => {
    const store = createLocalCommerceStore();
    const { gw, checkouts } = recordingGateway();
    const studio = randomUUID();
    const creator = randomUUID();
    ready(creator);
    const id = randomUUID();
    localStore().commissions.set(id, {
      id, studioId: studio, creatorId: creator, sourcePackId: null, title: "UI set", brief: "x".repeat(30), studioName: null, projectUrl: null,
      budgetMinCents: null, budgetMaxCents: null, deadline: null, status: "quoted", quoteCents: 45000, quoteNote: "", quoteDue: null,
      paymentMode: "auxdrop", paidAt: null, deliveryNote: "", deliveryUrl: null, createdAt: "", updatedAt: "", messages: [],
    });
    expect(await startCommissionCheckout(store, gw, { id: creator, email: "c@x.io" }, id, SITE)).toMatchObject({ ok: false });
    expect(await startCommissionCheckout(store, gw, { id: studio, email: "s@x.io" }, id, SITE)).toMatchObject({ ok: true });
    expect(checkouts[0]).toMatchObject({ amountCents: 45000, platformFeeCents: 4500 });
    const order = [...localStore().orders.values()][0]!;
    await handleStripeEvent(store, ev("checkout.session.completed", { mode: "payment", payment_status: "paid", payment_intent: "pi_c", metadata: { order_id: order.id } }));
    expect(localStore().commissions.get(id)).toMatchObject({ status: "active" });
    expect(localStore().commissions.get(id)!.paidAt).toBeTruthy();
  });
});

describe("payments that can't be honoured (audit fixes)", () => {
  const ev = (type: string, object: Record<string, unknown>) => ({ id: `evt_${randomUUID()}`, type, data: { object } });
  const paidEv = (orderId: string, pi: string) =>
    ev("checkout.session.completed", { mode: "payment", payment_status: "paid", payment_intent: pi, metadata: { order_id: orderId } });

  it("a second paid checkout for a pack the buyer already owns is refunded, and replays don't refund twice", async () => {
    const store = createLocalCommerceStore();
    const { gw, refunds } = recordingGateway();
    const p = seedPack({ priceCents: 1500 });
    ready(p.creatorId);
    const buyer = { id: randomUUID(), email: "b@x.io" };
    // Two tabs: both start Checkout before either is paid.
    await startPackCheckout(store, gw, buyer, p.slug, SITE);
    await startPackCheckout(store, gw, buyer, p.slug, SITE);
    const [first, second] = [...localStore().orders.values()];
    const refund = gw.refund.bind(gw);
    await handleStripeEvent(store, paidEv(first!.id, "pi_a"), refund);
    await handleStripeEvent(store, paidEv(second!.id, "pi_b"), refund);
    expect(first!.status).toBe("paid");
    expect(second).toMatchObject({ status: "refunded", paymentIntentId: "pi_b" });
    expect(refunds).toEqual(["pi_b"]);
    await handleStripeEvent(store, paidEv(second!.id, "pi_b"), refund);
    expect(refunds).toEqual(["pi_b"]);
    // Stripe's own charge.refunded for that payment leaves the first order alone.
    await handleStripeEvent(store, ev("charge.refunded", { payment_intent: "pi_b", refunded: true }), refund);
    expect(first!.status).toBe("paid");
  });

  function quoted(quoteCents = 45000) {
    const studio = randomUUID();
    const creator = randomUUID();
    ready(creator);
    const id = randomUUID();
    localStore().commissions.set(id, {
      id, studioId: studio, creatorId: creator, sourcePackId: null, title: "UI set", brief: "x".repeat(30), studioName: null, projectUrl: null,
      budgetMinCents: null, budgetMaxCents: null, deadline: null, status: "quoted", quoteCents, quoteNote: "", quoteDue: null,
      paymentMode: "auxdrop", paidAt: null, deliveryNote: "", deliveryUrl: null, createdAt: "", updatedAt: "", messages: [],
    });
    return { id, studio: { id: studio, email: "s@x.io" } };
  }

  it("a commission paid twice keeps one payment and refunds the other", async () => {
    const store = createLocalCommerceStore();
    const { gw, refunds } = recordingGateway();
    const c = quoted();
    await startCommissionCheckout(store, gw, c.studio, c.id, SITE);
    await startCommissionCheckout(store, gw, c.studio, c.id, SITE);
    const [a, b] = [...localStore().orders.values()];
    await handleStripeEvent(store, paidEv(a!.id, "pi_1"), gw.refund);
    await handleStripeEvent(store, paidEv(b!.id, "pi_2"), gw.refund);
    expect(localStore().commissions.get(c.id)!.status).toBe("active");
    expect(a!.status).toBe("paid");
    expect(b!.status).toBe("refunded");
    expect(refunds).toEqual(["pi_2"]);
  });

  it("paying after the studio cancelled, or after the creator changed the price, is refunded", async () => {
    const store = createLocalCommerceStore();
    const { gw, refunds } = recordingGateway();
    const c1 = quoted();
    await startCommissionCheckout(store, gw, c1.studio, c1.id, SITE);
    localStore().commissions.get(c1.id)!.status = "cancelled";
    const o1 = [...localStore().orders.values()].at(-1)!;
    await handleStripeEvent(store, paidEv(o1.id, "pi_x"), gw.refund);
    expect(localStore().commissions.get(c1.id)!.status).toBe("cancelled");
    expect(o1.status).toBe("refunded");

    const c2 = quoted(45000);
    await startCommissionCheckout(store, gw, c2.studio, c2.id, SITE);
    localStore().commissions.get(c2.id)!.quoteCents = 90000; // re-quoted while Checkout was open
    const o2 = [...localStore().orders.values()].at(-1)!;
    await handleStripeEvent(store, paidEv(o2.id, "pi_y"), gw.refund);
    expect(localStore().commissions.get(c2.id)!.status).toBe("quoted");
    expect(o2.status).toBe("refunded");
    expect(refunds).toEqual(["pi_x", "pi_y"]);
  });

  it("if the refund call fails, the event fails so Stripe's retry refunds it", async () => {
    const store = createLocalCommerceStore();
    const { gw } = recordingGateway();
    const c = quoted();
    await startCommissionCheckout(store, gw, c.studio, c.id, SITE);
    localStore().commissions.get(c.id)!.status = "declined";
    const o = [...localStore().orders.values()].at(-1)!;
    const flaky = vi.fn().mockRejectedValueOnce(new Error("Stripe down")).mockResolvedValue(undefined);
    await expect(handleStripeEvent(store, paidEv(o.id, "pi_z"), flaky)).rejects.toThrow("Stripe down");
    expect(o.status).toBe("pending");
    await handleStripeEvent(store, paidEv(o.id, "pi_z"), flaky);
    expect(o.status).toBe("refunded");
    expect(flaky).toHaveBeenCalledTimes(2);
  });

  it("if Stripe refuses to start Checkout (creator's onboarding lapsed), no pending order is left and the buyer gets a clear message", async () => {
    const store = createLocalCommerceStore();
    const { gw } = recordingGateway();
    gw.createCheckout = async () => {
      throw new Error("Your destination account needs to have at least one of the following capabilities enabled: transfers");
    };
    gw.retrieveAccount = async () => ({ chargesEnabled: false, payoutsEnabled: false, detailsSubmitted: true });
    const p = seedPack({ priceCents: 1500 });
    ready(p.creatorId);
    const res = await startPackCheckout(store, gw, { id: randomUUID(), email: "b@x.io" }, p.slug, SITE);
    expect(res).toEqual({ ok: false, error: "The creator hasn't finished setting up payouts yet." });
    expect([...localStore().orders.values()][0]!.status).toBe("failed");
    expect(localStore().payouts.get(p.creatorId)!.chargesEnabled).toBe(false);
  });

  it("a late checkout event doesn't switch a cancelled Pro subscription back on", async () => {
    const store = createLocalCommerceStore();
    const uid = randomUUID();
    const done = ev("checkout.session.completed", { mode: "subscription", payment_status: "paid", customer: "cus_1", subscription: "sub_1", metadata: { auxdrop_user_id: uid } });
    await handleStripeEvent(store, done);
    await handleStripeEvent(store, ev("customer.subscription.deleted", { id: "sub_1", customer: "cus_1", status: "canceled" }));
    await handleStripeEvent(store, done); // Stripe retried the old event
    expect(isLocalPro(uid)).toBe(false);
  });

  it("an old subscription ending doesn't cancel a newer live one", async () => {
    const store = createLocalCommerceStore();
    const uid = randomUUID();
    await handleStripeEvent(store, ev("customer.subscription.updated", { id: "sub_old", customer: "cus_1", status: "past_due", metadata: { auxdrop_user_id: uid } }));
    await handleStripeEvent(store, ev("customer.subscription.created", { id: "sub_new", customer: "cus_1", status: "active", metadata: { auxdrop_user_id: uid } }));
    expect(isLocalPro(uid)).toBe(true);
    await handleStripeEvent(store, ev("customer.subscription.deleted", { id: "sub_old", customer: "cus_1", status: "canceled", metadata: { auxdrop_user_id: uid } }));
    expect(isLocalPro(uid)).toBe(true);
    await handleStripeEvent(store, ev("customer.subscription.deleted", { id: "sub_new", customer: "cus_1", status: "canceled", metadata: { auxdrop_user_id: uid } }));
    expect(isLocalPro(uid)).toBe(false);
  });
});

describe("payouts and Pro", () => {
  it("creates one connected account per creator and returns Stripe's onboarding link", async () => {
    const store = createLocalCommerceStore();
    const { gw } = recordingGateway();
    const create = vi.spyOn(gw, "createConnectedAccount");
    const user = { id: randomUUID(), email: "c@x.io" };
    expect(await connectPayouts(store, gw, user, SITE)).toEqual({ ok: true, url: "https://connect.stripe.com/setup/x" });
    await connectPayouts(store, gw, user, SITE);
    expect(create).toHaveBeenCalledTimes(1);
    expect(localStore().payouts.get(user.id)).toMatchObject({ stripeAccountId: "acct_test123", chargesEnabled: false });
  });

  it("Pro checkout needs a configured price for that interval", async () => {
    const store = createLocalCommerceStore();
    const { gw } = recordingGateway();
    gw.proIntervals = ["month"];
    const user = { id: randomUUID(), email: "c@x.io" };
    expect(await startProCheckout(store, gw, user, "year", SITE)).toMatchObject({ ok: false });
    expect(await startProCheckout(store, gw, user, "month", SITE)).toMatchObject({ ok: true });
  });
});

describe("disputes (chargebacks)", () => {
  const ev = (type: string, object: Record<string, unknown>) => ({ id: `evt_${randomUUID()}`, type, data: { object } });
  const dispute = (type: "created" | "closed", status: string, pi = "pi_d", id = "dp_1") =>
    ev(`charge.dispute.${type}`, { id, object: "dispute", charge: "ch_d", payment_intent: pi, status, amount: 1500 });

  async function paidPackOrder() {
    const store = createLocalCommerceStore();
    const { gw, reversals } = recordingGateway();
    const p = seedPack({ priceCents: 1500 });
    ready(p.creatorId);
    const buyer = { id: randomUUID(), email: "b@x.io" };
    await startPackCheckout(store, gw, buyer, p.slug, SITE);
    const order = [...localStore().orders.values()][0]!;
    await handleStripeEvent(store, ev("checkout.session.completed", { mode: "payment", payment_status: "paid", payment_intent: "pi_d", metadata: { order_id: order.id } }));
    const mails: { toUserId: string; subject: string; text: string }[] = [];
    const deps = {
      reverseTransfer: gw.reverseDisputedTransfer.bind(gw),
      notifier: { notify: async (m: { toUserId: string; subject: string; text: string }) => void mails.push(m) },
      siteUrl: SITE,
    };
    return { store, gw, order, p, buyer, reversals, mails, deps };
  }

  it("a new dispute freezes the order at once and emails the creator once", async () => {
    const { store, order, p, mails, deps } = await paidPackOrder();
    expect(await handleStripeEvent(store, dispute("created", "needs_response"), null, deps)).toBe("handled");
    expect(order).toMatchObject({ status: "disputed", disputeId: "dp_1", disputeOutcome: null });
    await handleStripeEvent(store, dispute("created", "needs_response"), null, deps);
    expect(mails).toHaveLength(1);
    expect(mails[0]).toMatchObject({ toUserId: p.creatorId });
    expect(mails[0]!.subject).toContain("disputed");
    expect(mails[0]!.text).toContain("downloads are paused");
  });

  it("a won dispute restores access; replays and a late 'created' change nothing", async () => {
    const { store, order, reversals, mails, deps } = await paidPackOrder();
    await handleStripeEvent(store, dispute("created", "needs_response"), null, deps);
    await handleStripeEvent(store, dispute("closed", "won"), null, deps);
    expect(order).toMatchObject({ status: "paid", disputeOutcome: "won" });
    await handleStripeEvent(store, dispute("closed", "won"), null, deps);
    await handleStripeEvent(store, dispute("created", "needs_response"), null, deps);
    expect(order.status).toBe("paid");
    expect(reversals).toEqual([]);
    expect(mails.map((m) => m.subject)).toEqual([expect.stringContaining("disputed"), expect.stringContaining("Dispute closed")]);
  });

  it("a lost dispute refunds the order, reverses the creator's transfer once, and blocks buying it again", async () => {
    const { store, gw, order, p, buyer, reversals, mails, deps } = await paidPackOrder();
    await handleStripeEvent(store, dispute("created", "needs_response"), null, deps);
    // While open, the buyer can't start a second purchase.
    expect(await startPackCheckout(store, gw, buyer, p.slug, SITE)).toMatchObject({ ok: false, error: expect.stringContaining("disputed") });
    await handleStripeEvent(store, dispute("closed", "lost"), null, deps);
    expect(order).toMatchObject({ status: "refunded", disputeOutcome: "lost" });
    expect(order.transferReversedAt).toBeTruthy();
    expect(reversals).toEqual(["ch_d:dp_1"]);
    await handleStripeEvent(store, dispute("closed", "lost"), null, deps);
    expect(reversals).toEqual(["ch_d:dp_1"]);
    expect(mails.filter((m) => m.subject.includes("Dispute lost"))).toHaveLength(1);
    expect(await startPackCheckout(store, gw, buyer, p.slug, SITE)).toMatchObject({ ok: false, error: expect.stringContaining("chargeback") });
  });

  it("'closed' before 'created' (out of order) settles the order and the late 'created' doesn't freeze it", async () => {
    const lost = await paidPackOrder();
    await handleStripeEvent(lost.store, dispute("closed", "lost"), null, lost.deps);
    await handleStripeEvent(lost.store, dispute("created", "needs_response"), null, lost.deps);
    expect(lost.order).toMatchObject({ status: "refunded", disputeOutcome: "lost" });
    expect(lost.reversals).toHaveLength(1);

    resetLocalStore();
    const won = await paidPackOrder();
    await handleStripeEvent(won.store, dispute("closed", "won"), null, won.deps);
    await handleStripeEvent(won.store, dispute("created", "needs_response"), null, won.deps);
    expect(won.order).toMatchObject({ status: "paid", disputeOutcome: "won" });
    expect(won.mails.map((m) => m.subject)).toEqual([expect.stringContaining("Dispute closed")]);
  });

  it("if the transfer reversal fails, the event fails and Stripe's retry reverses it (without a second email)", async () => {
    const { store, order, mails, deps } = await paidPackOrder();
    let fail = true;
    const calls: string[] = [];
    const flaky = { ...deps, reverseTransfer: async (c: string, d: string) => {
      calls.push(d);
      if (fail) throw new Error("Stripe 500");
    } };
    await expect(handleStripeEvent(store, dispute("closed", "lost"), null, flaky)).rejects.toThrow("Stripe 500");
    expect(order.status).toBe("refunded");
    expect(order.transferReversedAt).toBeFalsy();
    fail = false;
    await handleStripeEvent(store, dispute("closed", "lost"), null, flaky);
    expect(order.transferReversedAt).toBeTruthy();
    expect(calls).toEqual(["dp_1", "dp_1"]);
    expect(mails).toHaveLength(1);
  });

  it("an email failure never fails the webhook; inquiries close without a chargeback restore access", async () => {
    const { store, order, deps } = await paidPackOrder();
    const broken = { ...deps, notifier: { notify: async () => { throw new Error("Resend down"); } } };
    await handleStripeEvent(store, dispute("created", "warning_needs_response"), null, broken);
    expect(order.status).toBe("disputed");
    await handleStripeEvent(store, dispute("closed", "warning_closed"), null, broken);
    expect(order).toMatchObject({ status: "paid", disputeOutcome: "warning_closed" });
  });

  it("disputes on payments that aren't AUXDROP orders are ignored", async () => {
    const { store, deps } = await paidPackOrder();
    expect(await handleStripeEvent(store, dispute("created", "needs_response", "pi_other", "dp_x"), null, deps)).toBe("ignored");
    expect(await handleStripeEvent(store, ev("charge.dispute.created", { id: "dp_y", status: "needs_response" }), null, deps)).toBe("ignored");
  });
});
