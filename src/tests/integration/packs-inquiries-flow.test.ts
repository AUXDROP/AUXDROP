// @vitest-environment node
/**
 * Stage 3 packs + Stage 4 studio inquiries on the local backend (same service
 * code as production; database versions in schema-packs.test.ts).
 * Privacy: the creator's email never leaves the server; the studio's email is
 * only the Reply-To. Limits: 10 inquiries/day per studio, 2/day per creator.
 */
import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { localSignUp } from "@/lib/auth/local";
import { localStore, resetLocalStore } from "@/lib/local/store";
import { limiter } from "@/lib/rate-limit";
import { createLocalPackBackend } from "@/lib/packs/local-backend";
import { deletePack, savePack } from "@/lib/packs/service";
import { getLocalPackDetails } from "@/lib/packs/local-source";
import { createLocalInquiryBackend } from "@/lib/inquiries/local-backend";
import { sendInquiry, type InquiryMailer } from "@/lib/inquiries/service";
import { sendWithResend } from "@/lib/inquiries/mailer";
import { deleteLocalAccount, exportLocalData } from "@/lib/account/local";
import { EMPTY_GAME_AUDIO } from "@/lib/types";
import { SEED_CREATORS, SEED_PACKS } from "@/lib/seed/data";

function signUp(username: string) {
  const r = localSignUp({ displayName: username.toUpperCase(), username, email: `${username}@example.com`, password: "password1" });
  if (!r.ok) throw new Error(r.error);
  return r.user;
}

function openToWork(id: string, value = true) {
  localStore().profiles.get(id)!.openToWork = value;
}

function addProject(creatorId: string) {
  const id = randomUUID();
  localStore().projects.set(id, {
    id,
    creatorId,
    slug: `p-${id.slice(0, 8)}`,
    title: "Laser blips",
    description: "",
    productionNotes: "",
    category: "sfx",
    genres: [],
    bpm: null,
    aiDisclosure: "Human-Performed",
    coverImagePath: `${creatorId}/${id}-cover.png`,
    externalLinks: [],
    daw: null,
    gameAudio: EMPTY_GAME_AUDIO,
    createdAt: new Date().toISOString(),
    playsCount: 0,
    audio: [],
    credits: [],
  });
  return id;
}

const pack = (itemIds: string[], extra: Record<string, unknown> = {}) => ({
  packId: null,
  pack: {
    title: "Blaster Kit",
    category: "sfx",
    storeUrl: "https://example.itch.io/blaster-kit",
    licenseType: "royalty_free_unlimited",
    rightsConfirmed: true,
    aiDisclosure: "Human-Performed",
    itemIds,
    ...extra,
  },
});

const inquiry = (recipientUsername: string, extra: Record<string, unknown> = {}) => ({
  recipientUsername,
  kind: "commission",
  subject: "UI sounds for a roguelike",
  message: "We need about 40 UI sounds for a deckbuilder. Budget and timeline in the brief.",
  studioName: "Tiny Studio",
  projectUrl: "https://tiny.example/game",
  ...extra,
});

function recordingMailer() {
  const calls: Parameters<InquiryMailer["deliver"]>[0][] = [];
  const mailer: InquiryMailer = {
    async deliver(args) {
      calls.push(args);
      return "not_configured";
    },
  };
  return { mailer, calls };
}

beforeEach(() => {
  resetLocalStore();
  limiter("pack").reset();
  limiter("inquiry").reset();
});

describe("packs", () => {
  it("lists a pack built from your own projects, with structured engine labels", async () => {
    const me = signUp("packer");
    const item = addProject(me.id);
    const r = await savePack(
      createLocalPackBackend(me.id),
      pack([item], { deliverables: [{ target: "unity", engineVersion: "6.0", includes: "Prefab + mixer group", testedOn: "2026-11-20", attested: true }] }),
    );
    expect(r).toMatchObject({ ok: true });
    const saved = getLocalPackDetails(true).find((p) => p.creator.id === me.id)!;
    expect(saved.storeUrl).toBe("https://example.itch.io/blaster-kit");
    expect(saved.deliverables).toEqual([expect.objectContaining({ target: "unity", engineVersion: "6.0", testedOn: "2026-11-20" })]);
    expect(saved.coverImagePath.startsWith(`${me.id}/`)).toBe(true);
  });

  it("refuses non-https store links, someone else's projects, and labels without a version", async () => {
    const me = signUp("packer2");
    const other = signUp("other2");
    const mine = addProject(me.id);
    const theirs = addProject(other.id);
    const b = createLocalPackBackend(me.id);
    for (const storeUrl of ["javascript:alert(1)", "http://example.com/x", "data:text/html,hi"]) {
      expect((await savePack(b, pack([mine], { storeUrl }))).ok).toBe(false);
    }
    expect((await savePack(b, pack([theirs]))).ok).toBe(false);
    const noVersion = await savePack(b, pack([mine], { deliverables: [{ target: "godot", engineVersion: "", testedOn: "2026-11-20", attested: true }] }));
    expect(noVersion.ok).toBe(false);
    expect(localStore().packs.size).toBe(0);
  });

  it("only the owner can delete a pack", async () => {
    const me = signUp("packer3");
    await savePack(createLocalPackBackend(me.id), pack([addProject(me.id)]));
    const id = [...localStore().packs.keys()][0]!;
    expect((await deletePack(createLocalPackBackend(signUp("intruder").id), id)).ok).toBe(false);
    expect((await deletePack(createLocalPackBackend(me.id), id)).ok).toBe(true);
  });
});

describe("studio inquiries", () => {
  const NIGHTSHIFT = SEED_CREATORS.find((c) => c.username === "nightshift")!;
  const FOLEYFORM = SEED_CREATORS.find((c) => c.username === "foleyform")!;

  it("stores the inquiry, gives the mailer the studio's email as Reply-To, and returns no email to the client", async () => {
    const studio = signUp("studio1");
    const { mailer, calls } = recordingMailer();
    const r = await sendInquiry(createLocalInquiryBackend(studio.id), mailer, { username: "studio1", displayName: "STUDIO1" }, inquiry("nightshift"));
    expect(r).toEqual({ ok: true, emailStatus: "not_configured" });
    expect(JSON.stringify(r)).not.toMatch(/@/);
    expect(calls).toHaveLength(1);
    expect(calls[0]!.replyEmail).toBe("studio1@example.com");
    // The recipient handed to the mailer has no email: the real mailer looks it up server-side.
    expect(Object.keys(calls[0]!.recipient).sort()).toEqual(["displayName", "id", "openToWork", "username"]);
  });

  it("never puts the creator's email in what either side can read", async () => {
    const creator = signUp("creatorx");
    openToWork(creator.id);
    const studio = signUp("studiox");
    await sendInquiry(createLocalInquiryBackend(studio.id), recordingMailer().mailer, { username: "studiox", displayName: "S" }, inquiry("creatorx"));
    const sent = await createLocalInquiryBackend(studio.id).listSent();
    const received = await createLocalInquiryBackend(creator.id).listReceived();
    expect(JSON.stringify(sent)).not.toContain("creatorx@example.com");
    expect(JSON.stringify(received)).not.toContain("creatorx@example.com");
    // The creator sees the studio's address so they can reply.
    expect(received[0]!.replyEmail).toBe("studiox@example.com");
  });

  it("limits each studio to 2 inquiries per creator and 10 per day", async () => {
    const studio = signUp("spammer");
    const b = createLocalInquiryBackend(studio.id);
    const { mailer } = recordingMailer();
    const me = { username: "spammer", displayName: "S" };
    expect((await sendInquiry(b, mailer, me, inquiry("nightshift"))).ok).toBe(true);
    expect((await sendInquiry(b, mailer, me, inquiry("nightshift"))).ok).toBe(true);
    const third = await sendInquiry(b, mailer, me, inquiry("nightshift"));
    expect(third).toMatchObject({ ok: false, error: expect.stringMatching(/twice today/) });

    const targets = Array.from({ length: 9 }, (_, i) => {
      const c = signUp(`creator${i}`);
      openToWork(c.id);
      return `creator${i}`;
    });
    // 2 sent + 1 refused by the DB-side rule (counted by the app limiter) + 7 more = 10.
    for (const t of targets.slice(0, 7)) expect((await sendInquiry(b, mailer, me, inquiry(t))).ok).toBe(true);
    const over = await sendInquiry(b, mailer, me, inquiry(targets[8]!));
    expect(over).toMatchObject({ ok: false, error: expect.stringMatching(/10 inquiries today/) });

    // The backend enforces the daily cap on its own too (mirrors the DB trigger).
    // (9 stored so far: the refused third message was never stored.)
    limiter("inquiry").reset();
    expect((await sendInquiry(b, mailer, me, inquiry(targets[8]!))).ok).toBe(true);
    const capped = await sendInquiry(b, mailer, me, inquiry(targets[7]!));
    expect(capped).toMatchObject({ ok: false, error: expect.stringMatching(/10 inquiries today/) });
    expect([...localStore().inquiries.values()].filter((i) => i.senderId === studio.id)).toHaveLength(10);
  });

  it("only reaches creators who are open to work, or about one of their packs", async () => {
    const studio = signUp("studio3");
    const b = createLocalInquiryBackend(studio.id);
    const { mailer } = recordingMailer();
    const me = { username: "studio3", displayName: "S" };
    expect(FOLEYFORM.openToWork).toBe(false);
    expect((await sendInquiry(b, mailer, me, inquiry("foleyform"))).ok).toBe(false);
    const foleyPack = SEED_PACKS.find((p) => p.creatorId === FOLEYFORM.id)!;
    expect((await sendInquiry(b, mailer, me, inquiry("foleyform", { kind: "license", packSlug: foleyPack.slug }))).ok).toBe(true);
    const nightPack = SEED_PACKS.find((p) => p.creatorId === NIGHTSHIFT.id)!;
    expect((await sendInquiry(b, mailer, me, inquiry("foleyform", { packSlug: nightPack.slug }))).ok).toBe(false);
  });

  it("refuses unsafe project links and messages to yourself", async () => {
    const me = signUp("selfie");
    openToWork(me.id);
    const b = createLocalInquiryBackend(me.id);
    const { mailer } = recordingMailer();
    expect((await sendInquiry(b, mailer, { username: "selfie", displayName: "S" }, inquiry("selfie"))).ok).toBe(false);
    const other = signUp("studio4");
    const r = await sendInquiry(createLocalInquiryBackend(other.id), mailer, { username: "studio4", displayName: "S" }, inquiry("selfie", { projectUrl: "javascript:alert(1)" }));
    expect(r.ok).toBe(false);
  });

  it("a blocked studio can't write again; read/delete are recipient-only", async () => {
    const creator = signUp("blocker");
    openToWork(creator.id);
    const studio = signUp("pest");
    const { mailer } = recordingMailer();
    await sendInquiry(createLocalInquiryBackend(studio.id), mailer, { username: "pest", displayName: "P" }, inquiry("blocker"));
    const id = [...localStore().inquiries.keys()][0]!;
    expect((await createLocalInquiryBackend(studio.id).markRead(id)).ok).toBe(false);
    expect((await createLocalInquiryBackend(creator.id).markRead(id)).ok).toBe(true);
    await createLocalInquiryBackend(creator.id).block(studio.id);
    expect((await sendInquiry(createLocalInquiryBackend(studio.id), mailer, { username: "pest", displayName: "P" }, inquiry("blocker"))).ok).toBe(false);
    expect((await createLocalInquiryBackend(creator.id).listBlocked()).map((p) => p.username)).toEqual(["pest"]);
  });

  it("export includes packs and inquiries; deleting the account removes them", async () => {
    const me = signUp("leaver");
    openToWork(me.id);
    await savePack(createLocalPackBackend(me.id), pack([addProject(me.id)]));
    const studio = signUp("studio5");
    await sendInquiry(createLocalInquiryBackend(studio.id), recordingMailer().mailer, { username: "studio5", displayName: "S" }, inquiry("leaver"));
    const data = exportLocalData(me.id)!;
    expect(data.packs).toHaveLength(1);
    expect(data.inquiries_received).toHaveLength(1);
    deleteLocalAccount(me.id);
    expect(localStore().packs.size).toBe(0);
    expect(localStore().inquiries.size).toBe(0);
  });
});

describe("Resend email", () => {
  it("sends to the creator with the studio as Reply-To", async () => {
    const fetchImpl = vi.fn(async () => new Response("{}", { status: 200 }));
    const status = await sendWithResend(
      "re_test",
      { from: "AUXDROP <inquiries@auxdrop.com>", to: "creator@example.com", replyTo: "studio@example.com", subject: "Hi", text: "<b>hello</b>" },
      fetchImpl as unknown as typeof fetch,
    );
    expect(status).toBe("sent");
    const [url, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe("https://api.resend.com/emails");
    const body = JSON.parse(String(init.body));
    expect(body).toMatchObject({ to: ["creator@example.com"], reply_to: "studio@example.com" });
    expect(body.html).not.toContain("<b>");
  });

  it("reports failure without throwing", async () => {
    const fetchImpl = vi.fn(async () => new Response("bad", { status: 422 }));
    vi.spyOn(console, "error").mockImplementation(() => {});
    expect(await sendWithResend("k", { from: "a", to: "b@x.com", replyTo: "c@x.com", subject: "s", text: "t" }, fetchImpl as unknown as typeof fetch)).toBe("failed");
  });

  it("an unverified sending domain or a network timeout is a 'failed' status, not a crash", async () => {
    vi.spyOn(console, "error").mockImplementation(() => {});
    const unverified = vi.fn(async () => new Response(JSON.stringify({ statusCode: 403, message: "The auxdrop.com domain is not verified" }), { status: 403 }));
    const mail = { from: "AUXDROP <inquiries@auxdrop.com>", to: "b@x.com", replyTo: "c@x.com", subject: "s", text: "t" };
    expect(await sendWithResend("k", mail, unverified as unknown as typeof fetch)).toBe("failed");
    const down = vi.fn(async () => {
      throw new DOMException("The operation was aborted due to timeout", "TimeoutError");
    });
    expect(await sendWithResend("k", mail, down as unknown as typeof fetch)).toBe("failed");
  });

  it("leaves Reply-To out when there's no one to reply to", async () => {
    const fetchImpl = vi.fn(async () => new Response("{}", { status: 200 }));
    await sendWithResend("k", { from: "a", to: "b@x.com", subject: "s", text: "t" }, fetchImpl as unknown as typeof fetch);
    const [, init] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    expect(JSON.parse(String(init.body))).not.toHaveProperty("reply_to");
  });
});
