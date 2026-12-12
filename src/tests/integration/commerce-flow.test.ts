// @vitest-environment node
/**
 * Stage 5 end to end on the local backend (same service code as production;
 * database versions in schema-commerce.test.ts): hosted pack files, pricing,
 * checkout (demo gateway), downloads with access checks, Scout Desk
 * commissions, and account deletion keeping financial records.
 */
import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import { localSignUp } from "@/lib/auth/local";
import { localStore, resetLocalStore } from "@/lib/local/store";
import { limiter } from "@/lib/rate-limit";
import { createLocalPackBackend } from "@/lib/packs/local-backend";
import { savePack } from "@/lib/packs/service";
import { createLocalPackFileBackend } from "@/lib/pack-files/local-backend";
import { confirmPackFiles, editPackFile, preparePackFileUploads, removePackFile, setPackPrice } from "@/lib/pack-files/service";
import { putLocalObject } from "@/lib/publish/local-backend";
import { loadPackDownload } from "@/lib/pack-files/download";
import { buildLayout } from "@/lib/packaging/layouts";
import { readStoredZip, zipStream } from "@/lib/packaging/zip";
import { createLocalCommerceStore } from "@/lib/commerce/local-store";
import { createDemoGateway } from "@/lib/commerce/gateway";
import { connectPayouts, handleStripeEvent, startCommissionCheckout, startPackCheckout } from "@/lib/commerce/service";
import { createLocalCommissionBackend } from "@/lib/commissions/local-backend";
import { allowedActions, postCommissionMessage, requestCommission, takeCommissionAction, type CommissionNotifier } from "@/lib/commissions/service";
import { deleteLocalAccount, exportLocalData } from "@/lib/account/local";
import { makeWav } from "@/lib/validation/wav";
import { EMPTY_GAME_AUDIO, type SessionUser } from "@/lib/types";

const SITE = "http://localhost:3000";

function signUp(username: string): SessionUser {
  const r = localSignUp({ displayName: username.toUpperCase(), username, email: `${username}@example.com`, password: "password1" });
  if (!r.ok) throw new Error(r.error);
  return { id: r.user.id, email: `${username}@example.com`, username, displayName: username.toUpperCase() };
}

function addProject(creatorId: string) {
  const id = randomUUID();
  localStore().projects.set(id, {
    id, creatorId, slug: `p-${id.slice(0, 8)}`, title: "Laser blips", description: "", productionNotes: "", category: "sfx", genres: [], bpm: null,
    aiDisclosure: "Human-Performed", coverImagePath: `${creatorId}/${id}-cover.png`, externalLinks: [], daw: null, gameAudio: EMPTY_GAME_AUDIO,
    createdAt: new Date().toISOString(), playsCount: 0, audio: [], credits: [],
  });
  return id;
}

async function makePack(owner: SessionUser) {
  const r = await savePack(createLocalPackBackend(owner.id), {
    packId: null,
    pack: { title: `Blaster Kit ${randomUUID().slice(0, 4)}`, category: "sfx", storeUrl: "", licenseType: "royalty_free_unlimited", rightsConfirmed: true, aiDisclosure: "Human-Performed", itemIds: [addProject(owner.id)] },
  });
  if (!r.ok) throw new Error(r.error);
  return [...localStore().packs.values()].find((p) => p.slug === r.slug)!;
}

/** Runs prepare -> "browser upload" -> confirm, like PackFilesManager. */
async function upload(owner: SessionUser, packId: string, files: { name: string; bytes: Uint8Array }[], folder = "") {
  const b = createLocalPackFileBackend(owner.id);
  const withIds = files.map((f) => ({ ...f, fileId: randomUUID() }));
  const prep = await preparePackFileUploads(b, { packId, files: withIds.map((f) => ({ fileId: f.fileId, name: f.name, size: f.bytes.length, type: "audio/wav" })) });
  if (!prep.ok) return prep;
  for (const f of withIds) {
    const t = prep.targets.find((x) => x.slot === f.fileId)!;
    expect(t.uploadUrl).toContain("/api/local-storage");
    putLocalObject(t.bucket, t.path, f.bytes, "audio/wav", owner.id);
  }
  return confirmPackFiles(b, { packId, files: withIds.map((f) => ({ fileId: f.fileId, name: f.name, folder })) });
}

const silentNotifier = () => {
  const sent: Parameters<CommissionNotifier["notify"]>[0][] = [];
  return { sent, notifier: { notify: async (a: (typeof sent)[number]) => void sent.push(a) } as CommissionNotifier };
};

beforeEach(() => {
  resetLocalStore();
  for (const k of ["pack", "packFiles", "commission", "commissionMessage", "upload"] as const) limiter(k).reset();
});

describe("hosted pack files", () => {
  it("accepts real WAVs (reading loop points), rejects fakes and removes them, and only the owner can manage files", async () => {
    const me = signUp("seller1");
    const pack = await makePack(me);
    const loop = makeWav({ frames: 48000, loop: { start: 100, endInclusive: 47999 } });
    const fake = new TextEncoder().encode("RIFF....WAVE but not really a wav file at all, sorry......");
    const res = await upload(me, pack.id, [{ name: "Hum_Loop.wav", bytes: loop }, { name: "fake.wav", bytes: fake }], "Ambience");
    expect(res).toMatchObject({ ok: true, added: 1, rejected: [expect.stringMatching(/fake\.wav/)] });
    const files = [...localStore().packFiles.values()];
    expect(files).toHaveLength(1);
    expect(files[0]).toMatchObject({ displayName: "Hum Loop", folder: "Ambience", loopable: true, loopStartSample: 100, loopEndSample: 48000, sampleRateHz: 48000, bitDepth: 24 });
    expect([...localStore().objects.keys()].filter((k) => k.startsWith("pack-files:"))).toHaveLength(1);

    const other = signUp("stranger1");
    const ob = createLocalPackFileBackend(other.id);
    expect(await preparePackFileUploads(ob, { packId: pack.id, files: [{ fileId: randomUUID(), name: "x.wav", size: 10, type: "audio/wav" }] })).toMatchObject({ ok: false });
    expect(await editPackFile(ob, { fileId: files[0]!.id, displayName: "Mine now" })).toMatchObject({ ok: false });
    expect(await removePackFile(ob, files[0]!.id)).toMatchObject({ ok: false });
    expect(await setPackPrice(ob, { packId: pack.id, priceCents: 100 })).toMatchObject({ ok: false });

    expect(await editPackFile(createLocalPackFileBackend(me.id), { fileId: files[0]!.id, displayName: "Night hum", ucsCatId: "AMBHum", loopable: true })).toMatchObject({ ok: true });
    expect(localStore().packFiles.get(files[0]!.id)).toMatchObject({ displayName: "Night hum", ucsCatId: "AMBHum", loopStartSample: 100 });
    expect(await editPackFile(createLocalPackFileBackend(me.id), { fileId: files[0]!.id, displayName: "x", ucsCatId: "bad id" })).toMatchObject({ ok: false });
  });

  it("refuses non-WAV names, files over 50 MB, and prices outside free or $1 to $1,000", async () => {
    const me = signUp("seller2");
    const pack = await makePack(me);
    const b = createLocalPackFileBackend(me.id);
    const one = (name: string, size: number, type = "audio/wav") => ({ packId: pack.id, files: [{ fileId: randomUUID(), name, size, type }] });
    expect(await preparePackFileUploads(b, one("a.mp3", 100, "audio/mpeg"))).toMatchObject({ ok: false, error: /WAV/ });
    expect(await preparePackFileUploads(b, one("a.wav", 51 * 1024 * 1024))).toMatchObject({ ok: false, error: /50 MB/ });
    for (const priceCents of [50, 100001, 12.5]) expect(await setPackPrice(b, { packId: pack.id, priceCents })).toMatchObject({ ok: false });
    for (const priceCents of [null, 0, 100, 100000]) expect(await setPackPrice(b, { packId: pack.id, priceCents })).toMatchObject({ ok: true });
  });
});

describe("buy and download", () => {
  it("buyer checks out (demo gateway), gets a license key, and downloads engine layouts; strangers can't", async () => {
    const seller = signUp("seller3");
    const buyer = signUp("buyer3");
    const stranger = signUp("stranger3");
    const pack = await makePack(seller);
    await upload(seller, pack.id, [{ name: "Click.wav", bytes: makeWav({ frames: 4800 }) }, { name: "Loop.wav", bytes: makeWav({ frames: 9600, loop: { start: 0, endInclusive: 9599 } }) }]);
    await setPackPrice(createLocalPackFileBackend(seller.id), { packId: pack.id, priceCents: 1500 });

    const store = createLocalCommerceStore();
    const gw = createDemoGateway();
    expect(await startPackCheckout(store, gw, buyer, pack.slug, SITE)).toMatchObject({ ok: false, error: /payouts/ });
    expect(await connectPayouts(store, gw, seller, SITE)).toMatchObject({ ok: true });
    expect(await startPackCheckout(store, gw, buyer, pack.slug, SITE)).toMatchObject({ ok: true, url: expect.stringContaining("/account/purchases") });
    const order = [...localStore().orders.values()][0]!;
    expect(order).toMatchObject({ status: "paid", amountCents: 1500, platformFeeCents: 150, creatorPayoutCents: 1350 });

    expect((await loadPackDownload(stranger, pack.slug))!.allowed).toBe(false);
    expect((await loadPackDownload(seller, pack.slug))!.allowed).toBe(true);
    const dl = (await loadPackDownload(buyer, pack.slug))!;
    expect(dl.allowed).toBe(true);
    const layout = buildLayout("godot", { ...dl.pack, order: dl.order, siteUrl: SITE }, dl.files);
    const byId = new Map(dl.files.map((f) => [f.id, f]));
    const enc = new TextEncoder();
    const chunks: Uint8Array[] = [];
    const reader = zipStream(layout.entries.map((e) => ({ path: e.path, data: "text" in e ? async () => enc.encode(e.text) : () => dl.read(byId.get(e.fileId)!.storagePath) }))).getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      chunks.push(value);
    }
    const zip = readStoredZip(Buffer.concat(chunks));
    const wavs = [...zip.keys()].filter((k) => k.endsWith(".wav"));
    expect(wavs).toHaveLength(2);
    expect(zip.get(wavs[0]!)!.length).toBeGreaterThan(44);
    expect(new TextDecoder().decode(zip.get(`${layout.root}/LICENSE.txt`))).toContain(order.licenseKey);

    // Refund closes downloads.
    order.status = "refunded";
    expect((await loadPackDownload(buyer, pack.slug))!.allowed).toBe(false);
  });

  it("a chargeback freezes the buyer's downloads; winning restores them, losing closes them for good", async () => {
    const seller = signUp("seller9");
    const buyer = signUp("buyer9");
    const pack = await makePack(seller);
    await upload(seller, pack.id, [{ name: "A.wav", bytes: makeWav({ frames: 480 }) }]);
    await setPackPrice(createLocalPackFileBackend(seller.id), { packId: pack.id, priceCents: 1500 });
    const store = createLocalCommerceStore();
    const gw = createDemoGateway();
    await connectPayouts(store, gw, seller, SITE);
    await startPackCheckout(store, gw, buyer, pack.slug, SITE);
    const order = [...localStore().orders.values()][0]!;
    order.paymentIntentId = "pi_flow";
    const dispute = (type: string, status: string) => ({
      id: `evt_${randomUUID()}`,
      type: `charge.dispute.${type}`,
      data: { object: { id: "dp_flow", charge: "ch_flow", payment_intent: "pi_flow", status } },
    });
    const deps = { reverseTransfer: gw.reverseDisputedTransfer.bind(gw), notifier: null };

    await handleStripeEvent(store, dispute("created", "needs_response"), null, deps);
    expect((await loadPackDownload(buyer, pack.slug))!.allowed).toBe(false);
    expect((await loadPackDownload(seller, pack.slug))!.allowed).toBe(true);
    await handleStripeEvent(store, dispute("closed", "won"), null, deps);
    expect((await loadPackDownload(buyer, pack.slug))!.allowed).toBe(true);

    // Same order, a later dispute the buyer wins at the bank (reset the recorded outcome).
    order.disputeOutcome = null;
    order.disputeId = null;
    await handleStripeEvent(store, dispute("created", "needs_response"), null, deps);
    await handleStripeEvent(store, dispute("closed", "lost"), null, deps);
    expect(order.status).toBe("refunded");
    expect((await loadPackDownload(buyer, pack.slug))!.allowed).toBe(false);
    expect(await startPackCheckout(store, gw, buyer, pack.slug, SITE)).toMatchObject({ ok: false });
  });

  it("a hidden pack can't be downloaded by buyers, only by its owner", async () => {
    const seller = signUp("seller4");
    const buyer = signUp("buyer4");
    const pack = await makePack(seller);
    await upload(seller, pack.id, [{ name: "A.wav", bytes: makeWav({ frames: 480 }) }]);
    await setPackPrice(createLocalPackFileBackend(seller.id), { packId: pack.id, priceCents: 0 });
    await startPackCheckout(createLocalCommerceStore(), createDemoGateway(), buyer, pack.slug, SITE);
    expect((await loadPackDownload(buyer, pack.slug))!.allowed).toBe(true);
    localStore().hidden.set(`pack:${pack.id}`, { hiddenAt: new Date().toISOString(), hiddenBy: "admin" });
    expect((await loadPackDownload(buyer, pack.slug))!.allowed).toBe(false);
    expect((await loadPackDownload(seller, pack.slug))!.allowed).toBe(true);
    expect(await startPackCheckout(createLocalCommerceStore(), createDemoGateway(), signUp("late4"), pack.slug, SITE)).toMatchObject({ ok: false });
  });
});

describe("Scout Desk commissions", () => {
  const brief = { title: "UI set for a deckbuilder", brief: "Forty UI sounds: clicks, confirms, card draws, rare-card stingers.", budgetMin: "300", budgetMax: "600", deadline: "2027-02-01" };

  it("request -> direct quote -> accept -> deliver -> changes -> deliver -> complete, each step by the right side", async () => {
    const studio = signUp("studio5");
    const creator = signUp("creator5");
    localStore().profiles.get(creator.id)!.openToWork = true;
    const sb = createLocalCommissionBackend(studio.id);
    const cb = createLocalCommissionBackend(creator.id);
    const { sent, notifier } = silentNotifier();

    const req = await requestCommission(sb, notifier, studio, { creatorUsername: "creator5", ...brief }, SITE);
    expect(req).toMatchObject({ ok: true });
    const id = (req as { id: string }).id;
    expect(localStore().commissions.get(id)).toMatchObject({ status: "requested", budgetMinCents: 30000, budgetMaxCents: 60000 });
    expect(sent[0]).toMatchObject({ toUserId: creator.id, replyToUserId: studio.id });
    expect(JSON.stringify(sent)).not.toContain("@example.com");

    // Wrong side or wrong order is refused.
    expect(await takeCommissionAction(sb, notifier, id, "quote", { quote: "450", paymentMode: "direct" }, SITE)).toMatchObject({ ok: false });
    expect(await takeCommissionAction(cb, notifier, id, "deliver", { url: "https://x.io/f" }, SITE)).toMatchObject({ ok: false });
    // Card payment needs payouts first.
    expect(await takeCommissionAction(cb, notifier, id, "quote", { quote: "450", paymentMode: "auxdrop" }, SITE)).toMatchObject({ ok: false, error: /payouts/i });

    expect(await takeCommissionAction(cb, notifier, id, "quote", { quote: "450", paymentMode: "direct", note: "Two revisions" }, SITE)).toMatchObject({ ok: true, status: "quoted" });
    const view = (await sb.get(id))!;
    expect(allowedActions(view, studio.id)).toEqual(expect.arrayContaining(["accept", "cancel"]));
    expect(allowedActions(view, creator.id)).toEqual(expect.arrayContaining(["quote", "decline"]));
    expect(await takeCommissionAction(sb, notifier, id, "accept", {}, SITE)).toMatchObject({ ok: true, status: "active" });
    expect(await takeCommissionAction(cb, notifier, id, "deliver", { url: "http://insecure.example/f" }, SITE)).toMatchObject({ ok: false });
    expect(await takeCommissionAction(cb, notifier, id, "deliver", { url: "https://drive.example/f", note: "v1" }, SITE)).toMatchObject({ ok: true, status: "delivered" });
    expect(await takeCommissionAction(sb, notifier, id, "request_changes", {}, SITE)).toMatchObject({ ok: true, status: "active" });
    expect(await takeCommissionAction(cb, notifier, id, "deliver", { note: "v2 with louder confirms" }, SITE)).toMatchObject({ ok: true });
    expect(await takeCommissionAction(sb, notifier, id, "complete", {}, SITE)).toMatchObject({ ok: true, status: "completed" });

    expect(await postCommissionMessage(cb, id, { body: "Thanks!" })).toMatchObject({ ok: true });
    expect(await postCommissionMessage(createLocalCommissionBackend(signUp("nosy5").id), id, { body: "hi" })).toMatchObject({ ok: false });
    expect((await sb.get(id))!.messages).toEqual([expect.objectContaining({ body: "Thanks!", authorName: "CREATOR5" })]);
  });

  it("an AUXDROP quote is accepted by paying; it can't be accepted for free", async () => {
    const studio = signUp("studio6");
    const creator = signUp("creator6");
    localStore().profiles.get(creator.id)!.openToWork = true;
    const store = createLocalCommerceStore();
    const gw = createDemoGateway();
    await connectPayouts(store, gw, creator, SITE);
    const { notifier } = silentNotifier();
    const sb = createLocalCommissionBackend(studio.id);
    const id = ((await requestCommission(sb, notifier, studio, { creatorUsername: "creator6", ...brief }, SITE)) as { id: string }).id;
    await takeCommissionAction(createLocalCommissionBackend(creator.id), notifier, id, "quote", { quote: "450", paymentMode: "auxdrop" }, SITE);
    expect(await takeCommissionAction(sb, notifier, id, "accept", {}, SITE)).toMatchObject({ ok: false });
    expect(await sb.act(id, "accept", {})).toMatchObject({ ok: false });
    expect(await startCommissionCheckout(store, gw, studio, id, SITE)).toMatchObject({ ok: true });
    expect(localStore().commissions.get(id)).toMatchObject({ status: "active" });
    expect([...localStore().orders.values()][0]).toMatchObject({ kind: "commission", amountCents: 45000, platformFeeCents: 4500, status: "paid" });
  });

  it("only open-to-work creators (or about their pack); 2 per creator and 5 per day; blocks apply", async () => {
    const studio = signUp("studio7");
    const closed = signUp("closed7");
    const { notifier } = silentNotifier();
    const sb = createLocalCommissionBackend(studio.id);
    expect(await requestCommission(sb, notifier, studio, { creatorUsername: "closed7", ...brief }, SITE)).toMatchObject({ ok: false, error: /isn't taking/ });
    const pack = await makePack(closed);
    expect(await requestCommission(sb, notifier, studio, { creatorUsername: "closed7", packSlug: pack.slug, ...brief }, SITE)).toMatchObject({ ok: true });
    expect(await requestCommission(sb, notifier, studio, { creatorUsername: "studio7", ...brief }, SITE)).toMatchObject({ ok: false });

    const open = signUp("open7");
    localStore().profiles.get(open.id)!.openToWork = true;
    expect(await requestCommission(sb, notifier, studio, { creatorUsername: "open7", ...brief }, SITE)).toMatchObject({ ok: true });
    expect(await requestCommission(sb, notifier, studio, { creatorUsername: "open7", ...brief }, SITE)).toMatchObject({ ok: true });
    expect(await requestCommission(sb, notifier, studio, { creatorUsername: "open7", ...brief }, SITE)).toMatchObject({ ok: false });

    const blocker = signUp("blocker7");
    localStore().profiles.get(blocker.id)!.openToWork = true;
    localStore().inquiryBlocks.add(`${blocker.id}:${studio.id}`);
    expect(await requestCommission(sb, notifier, studio, { creatorUsername: "blocker7", ...brief }, SITE)).toMatchObject({ ok: false });
  });
});

describe("account data", () => {
  it("export includes purchases, sales, files, commissions; deletion keeps orders but unlinks the account", async () => {
    const seller = signUp("seller8");
    const buyer = signUp("buyer8");
    const pack = await makePack(seller);
    await upload(seller, pack.id, [{ name: "A.wav", bytes: makeWav({ frames: 480 }) }]);
    await setPackPrice(createLocalPackFileBackend(seller.id), { packId: pack.id, priceCents: 0 });
    await startPackCheckout(createLocalCommerceStore(), createDemoGateway(), buyer, pack.slug, SITE);
    const exp = exportLocalData(buyer.id) as unknown as Record<string, unknown[]>;
    expect(exp.purchases).toHaveLength(1);
    const sellerExp = exportLocalData(seller.id) as unknown as Record<string, unknown[]>;
    expect(sellerExp.pack_files).toHaveLength(1);
    expect(JSON.stringify(sellerExp.sales)).not.toContain("licenseKey");

    expect(deleteLocalAccount(seller.id)).toBe(true);
    const order = [...localStore().orders.values()][0]!;
    expect(order).toMatchObject({ creatorId: null, packId: null, buyerId: buyer.id });
    expect(localStore().packFiles.size).toBe(0);
    expect([...localStore().objects.keys()].some((k) => k.startsWith("pack-files:"))).toBe(false);
  });
});
