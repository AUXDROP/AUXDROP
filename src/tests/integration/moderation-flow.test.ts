// @vitest-environment node
/**
 * Reporting, admin moderation, and admin challenge management against the
 * in-memory backend (no credentials). Same service code as production; the
 * database versions of these rules are in schema-slice4.test.ts.
 */
import { afterAll, beforeEach, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { localSignUp } from "@/lib/auth/local";
import { localStore, resetLocalStore } from "@/lib/local/store";
import { createLocalModerationBackend, isLocalAdminUsername } from "@/lib/moderation/local-backend";
import { createLocalPublishBackend } from "@/lib/publish/local-backend";
import {
  deleteChallenge,
  fileReport,
  prepareChallengeCover,
  reviewReport,
  saveChallenge,
  setContentHidden,
} from "@/lib/moderation/service";
import { getLocalCreatorProfiles, getLocalProjectDetails } from "@/lib/projects/local-source";
import { localChallengeRows, localEntryRows } from "@/lib/challenges/local-source";
import { SEED_CHALLENGES, SEED_CHALLENGE_ENTRIES, SEED_CREATORS, SEED_PROJECTS } from "@/lib/seed/data";
import { deleteLocalAccount, exportLocalData } from "@/lib/account/local";
import { limiter } from "@/lib/rate-limit";
import { PUT as uploadRoute } from "@/app/api/local-storage/route";
import { PNG_1PX } from "../helpers/media-fixtures";

const PROJECT = SEED_PROJECTS[0]!;
const OWNER = SEED_CREATORS.find((c) => c.id === PROJECT.creatorId)!;
const ENTRY = SEED_CHALLENGE_ENTRIES[0]!;
const WITH_ENTRIES = SEED_CHALLENGES.find((c) => c.id === ENTRY.challengeId)!;
const EMPTY = SEED_CHALLENGES.find((c) => !SEED_CHALLENGE_ENTRIES.some((e) => e.challengeId === c.id))!;

const previousAdmins = process.env.AUXDROP_LOCAL_ADMINS;
process.env.AUXDROP_LOCAL_ADMINS = "boss, mod*";
afterAll(() => {
  process.env.AUXDROP_LOCAL_ADMINS = previousAdmins;
});

function signUp(username: string) {
  const r = localSignUp({ displayName: username.toUpperCase(), username, email: `${username}@example.com`, password: "password1" });
  if (!r.ok) throw new Error(r.error);
  return r.user;
}

const copyrightReport = (extra: Record<string, unknown> = {}) => ({
  targetType: "project",
  targetId: PROJECT.id,
  reason: "copyright",
  details: "Uses my sample without credit.",
  ...extra,
});

const challengeInput = (extra: Record<string, unknown> = {}) => ({
  title: "Late Night Foley",
  slug: "",
  prompt: "Record a beat using only kitchen sounds.",
  rules: "Free entry. One entry per creator.",
  category: "sound_design",
  startsAt: new Date(Date.now() - 3600_000).toISOString(),
  endsAt: new Date(Date.now() + 7 * 86400_000).toISOString(),
  allowPortfolioPromotion: true,
  ...extra,
});

beforeEach(() => {
  resetLocalStore();
  limiter("report").reset();
  limiter("upload").reset();
});

describe("admin allowlist (local demo)", () => {
  it("matches exact usernames and trailing-* prefixes only", () => {
    expect(isLocalAdminUsername("boss")).toBe(true);
    expect(isLocalAdminUsername("bossy")).toBe(false);
    expect(isLocalAdminUsername("mod-anna")).toBe(true);
    expect(isLocalAdminUsername("amod")).toBe(false);
  });
});

describe("filing reports", () => {
  it("files a report and refuses a duplicate open one", async () => {
    const lena = signUp("lena");
    const b = createLocalModerationBackend(lena.id);
    const res = await fileReport(b, copyrightReport());
    expect(res.ok).toBe(true);
    expect(await fileReport(b, copyrightReport({ reason: "spam" }))).toMatchObject({ ok: false, error: expect.stringMatching(/already reported/) });
    expect([...localStore().reports.values()][0]).toMatchObject({ status: "open", reporterId: lena.id, reason: "copyright" });
  });

  it("validates reason and details, and refuses missing targets and self-reports", async () => {
    const lena = signUp("lena");
    const b = createLocalModerationBackend(lena.id);
    expect(await fileReport(b, copyrightReport({ reason: "dislike" }))).toMatchObject({ ok: false });
    expect(await fileReport(b, copyrightReport({ reason: "other", details: "bad" }))).toMatchObject({
      ok: false,
      fieldErrors: { details: expect.stringMatching(/at least 10/) },
    });
    expect(await fileReport(b, copyrightReport({ targetId: "00000000-0000-4000-b000-0000000000ff" }))).toMatchObject({
      ok: false,
      error: "That content no longer exists.",
    });
    expect(await fileReport(b, copyrightReport({ targetType: "profile", targetId: lena.id }))).toMatchObject({
      ok: false,
      error: "You can't report your own work.",
    });
    expect(await fileReport(b, copyrightReport({ targetType: "challenge_submission", targetId: ENTRY.id, reason: "misleading_ai", details: "" }))).toMatchObject({ ok: true });
  });

  it("rate-limits reports at 20 per hour", async () => {
    const lena = signUp("lena");
    const b = createLocalModerationBackend(lena.id);
    const targets = [...SEED_PROJECTS.map((p) => ["project", p.id]), ...SEED_CREATORS.map((c) => ["profile", c.id]), ...SEED_CHALLENGE_ENTRIES.map((e) => ["challenge_submission", e.id])];
    expect(targets.length).toBeGreaterThan(20);
    for (const [t, id] of targets.slice(0, 20)) {
      expect((await fileReport(b, copyrightReport({ targetType: t, targetId: id }))).ok).toBe(true);
    }
    const [t, id] = targets[20]!;
    expect(await fileReport(b, copyrightReport({ targetType: t, targetId: id }))).toMatchObject({ ok: false, error: expect.stringMatching(/a lot of reports/) });
  });

  it("is included in the reporter's export and anonymised when they delete their account", async () => {
    const lena = signUp("lena");
    await fileReport(createLocalModerationBackend(lena.id), copyrightReport());
    expect(exportLocalData(lena.id)!.moderation_reports_filed).toHaveLength(1);
    deleteLocalAccount(lena.id);
    expect([...localStore().reports.values()][0]).toMatchObject({ reporterId: null, details: "" });
  });
});

describe("admin moderation", () => {
  it("only admins can review or hide; everyone else gets 'Admins only.'", async () => {
    const lena = signUp("lena");
    const b = createLocalModerationBackend(lena.id);
    const r = await fileReport(b, copyrightReport());
    if (!r.ok) throw new Error(r.error);
    expect(await b.isAdmin()).toBe(false);
    expect(await reviewReport(b, { reportId: r.id, status: "dismissed" })).toEqual({ ok: false, error: "Admins only." });
    expect(await setContentHidden(b, { targetType: "project", targetId: PROJECT.id, hidden: true })).toEqual({ ok: false, error: "Admins only." });
    expect(getLocalProjectDetails(true).some((p) => p.id === PROJECT.id)).toBe(true);
  });

  it("moves a report through reviewing → dismissed → open, with notes and an audit log", async () => {
    const lena = signUp("lena");
    const boss = createLocalModerationBackend(signUp("boss").id);
    const r = await fileReport(createLocalModerationBackend(lena.id), copyrightReport());
    if (!r.ok) throw new Error(r.error);

    expect(await reviewReport(boss, { reportId: r.id, status: "reviewing" })).toEqual({ ok: true });
    expect(await reviewReport(boss, { reportId: r.id, status: "dismissed", note: "Licensed sample" })).toEqual({ ok: true });
    let [listed] = await boss.listReports("dismissed");
    expect(listed).toMatchObject({ status: "dismissed", resolutionNote: "Licensed sample", reporterUsername: "lena", target: { label: PROJECT.title, ownerUsername: OWNER.username, hidden: false } });
    expect(await boss.listReports("open")).toHaveLength(0);

    await reviewReport(boss, { reportId: r.id, status: "open" });
    [listed] = await boss.listReports("open");
    expect(listed).toMatchObject({ status: "open", reviewedAt: null });
    expect(localStore().moderationLog.map((l) => l.action)).toEqual(["report_status", "report_status", "report_status"]);
  });

  it("hiding a project removes it from every public read and resolves its open reports; unhide restores it", async () => {
    const boss = createLocalModerationBackend(signUp("boss").id);
    const lena = signUp("lena");
    const r = await fileReport(createLocalModerationBackend(lena.id), copyrightReport());
    if (!r.ok) throw new Error(r.error);

    expect(await setContentHidden(boss, { targetType: "project", targetId: PROJECT.id, hidden: true, reportId: r.id })).toEqual({ ok: true });
    expect(getLocalProjectDetails(true).some((p) => p.id === PROJECT.id)).toBe(false);
    expect(getLocalProjectDetails(false).some((p) => p.id === PROJECT.id)).toBe(false);
    const [listed] = await boss.listReports("all");
    expect(listed).toMatchObject({ status: "resolved", resolutionNote: "Content hidden", target: { hidden: true } });

    await setContentHidden(boss, { targetType: "project", targetId: PROJECT.id, hidden: false });
    expect(getLocalProjectDetails(true).some((p) => p.id === PROJECT.id)).toBe(true);
  });

  it("hiding a profile hides the creator, their projects, and their entries", async () => {
    const boss = createLocalModerationBackend(signUp("boss").id);
    await setContentHidden(boss, { targetType: "profile", targetId: OWNER.id, hidden: true });
    expect(getLocalCreatorProfiles(true).some((c) => c.id === OWNER.id)).toBe(false);
    expect(getLocalProjectDetails(true).some((p) => p.creator.id === OWNER.id)).toBe(false);
    expect(localEntryRows(true).some((e) => e.creatorId === OWNER.id)).toBe(false);
    expect(getLocalCreatorProfiles(true).length).toBe(SEED_CREATORS.length);
  });

  it("hides a single challenge entry", async () => {
    const boss = createLocalModerationBackend(signUp("boss").id);
    await setContentHidden(boss, { targetType: "challenge_submission", targetId: ENTRY.id, hidden: true });
    expect(localEntryRows(true).some((e) => e.id === ENTRY.id)).toBe(false);
    expect(localEntryRows(true).length).toBe(SEED_CHALLENGE_ENTRIES.length - 1);
  });
});

describe("admin challenges", () => {
  it("creates a challenge with a slug from its title, then edits it", async () => {
    const boss = createLocalModerationBackend(signUp("boss").id);
    const created = await saveChallenge(boss, null, { id: null, challenge: challengeInput() });
    expect(created).toMatchObject({ ok: true, slug: "late-night-foley" });
    if (!created.ok) return;
    expect(localChallengeRows().find((c) => c.id === created.id)).toMatchObject({ title: "Late Night Foley", category: "sound_design" });

    const edited = await saveChallenge(boss, null, { id: created.id, challenge: challengeInput({ title: "Late Night Foley II", slug: "late-night-foley" }) });
    expect(edited).toMatchObject({ ok: true, slug: "late-night-foley" });
    expect(localChallengeRows().find((c) => c.id === created.id)!.title).toBe("Late Night Foley II");
  });

  it("edits a seed challenge in place and keeps its entries", async () => {
    const boss = createLocalModerationBackend(signUp("boss").id);
    const res = await saveChallenge(boss, null, { id: WITH_ENTRIES.id, challenge: challengeInput({ title: "Renamed", slug: WITH_ENTRIES.slug }) });
    expect(res.ok).toBe(true);
    const rows = localChallengeRows().filter((c) => c.id === WITH_ENTRIES.id);
    expect(rows).toHaveLength(1);
    expect(rows[0]).toMatchObject({ title: "Renamed", slug: WITH_ENTRIES.slug });
  });

  it("rejects bad input, duplicate URLs, and non-admins", async () => {
    const boss = createLocalModerationBackend(signUp("boss").id);
    const lena = createLocalModerationBackend(signUp("lena").id);
    expect(await saveChallenge(lena, null, { id: null, challenge: challengeInput() })).toEqual({ ok: false, error: "Admins only." });
    expect(await saveChallenge(boss, null, { id: null, challenge: challengeInput({ endsAt: new Date(Date.now() - 7200_000).toISOString() }) })).toMatchObject({
      ok: false,
      fieldErrors: { endsAt: "End must be after start" },
    });
    expect(await saveChallenge(boss, null, { id: null, challenge: challengeInput({ slug: WITH_ENTRIES.slug }) })).toMatchObject({
      ok: false,
      fieldErrors: { slug: "Already in use" },
    });
    expect(await saveChallenge(boss, null, { id: null, challenge: challengeInput({ slug: "Bad Slug!" }) })).toMatchObject({ ok: false });
    // A title that collides gets a suffix instead.
    const dup = await saveChallenge(boss, null, { id: null, challenge: challengeInput({ title: WITH_ENTRIES.title }) });
    expect(dup.ok && dup.slug).toMatch(new RegExp(`^${WITH_ENTRIES.slug}-[0-9a-f]{4}$`));
  });

  it("deletes only challenges without entries", async () => {
    const boss = createLocalModerationBackend(signUp("boss").id);
    expect(await deleteChallenge(boss, WITH_ENTRIES.id)).toMatchObject({ ok: false, error: expect.stringMatching(/has entries/) });
    expect(await deleteChallenge(boss, EMPTY.id)).toEqual({ ok: true });
    expect(localChallengeRows().some((c) => c.id === EMPTY.id)).toBe(false);
    expect(await deleteChallenge(createLocalModerationBackend(signUp("lena").id), WITH_ENTRIES.id)).toEqual({ ok: false, error: "Admins only." });
  });

  it("uploads a cover into the admin's folder and verifies it from the file header", async () => {
    const admin = signUp("boss");
    const boss = createLocalModerationBackend(admin.id);
    const files = createLocalPublishBackend(admin.id);
    const prep = await prepareChallengeCover(boss, files, { artwork: { name: "cover.png", type: "image/png", size: PNG_1PX.byteLength } });
    if (!prep.ok) throw new Error(prep.error);
    expect(prep.target.path).toMatch(new RegExp(`^${admin.id}/challenge-[0-9a-f]{8}-cover\\.png$`));
    const put = await uploadRoute(
      new NextRequest(new URL(prep.target.uploadUrl!, "http://localhost"), {
        method: "PUT",
        body: Buffer.from(PNG_1PX),
        headers: { "content-type": "image/png", "content-length": String(PNG_1PX.byteLength) },
      }),
    );
    expect(put.status).toBe(200);
    const saved = await saveChallenge(boss, files, { id: null, challenge: challengeInput(), coverPath: prep.target.path });
    if (!saved.ok) throw new Error(saved.error);
    expect(localChallengeRows().find((c) => c.id === saved.id)!.coverImageUrl).toContain("/api/local-media/project-artwork/");

    // Someone else's path, or a path that was never uploaded, is refused.
    expect(await saveChallenge(boss, files, { id: null, challenge: challengeInput({ title: "x2" }), coverPath: "someone/challenge-1-x.png" })).toMatchObject({ ok: false });
    expect(await saveChallenge(boss, files, { id: null, challenge: challengeInput({ title: "x3" }), coverPath: `${admin.id}/challenge-dead-x.png` })).toMatchObject({
      ok: false,
      fieldErrors: { cover: expect.stringMatching(/not found/) },
    });
    // Non-admins can't get an upload target.
    const lena = signUp("lena");
    expect(await prepareChallengeCover(createLocalModerationBackend(lena.id), createLocalPublishBackend(lena.id), { artwork: { name: "c.png", type: "image/png", size: 10 } })).toEqual({
      ok: false,
      error: "Admins only.",
    });
  });
});
