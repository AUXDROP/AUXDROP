/**
 * Lead pipeline on the local backend (mirrors migration 20261219040000):
 * ingest + classification, dedupe, opt-outs, draft fallback, contact guards, purge.
 */
import { beforeEach, describe, expect, it } from "vitest";
import { createLocalMarketingBackend, resetLocalMarketing } from "@/lib/marketing/local-backend";
import {
  dailyDigest,
  draftQueue,
  ingestLeads,
  optOutLeadAuthor,
  requestOptOut,
  saveAutomationDraft,
  saveLeadDraft,
  setLeadStatus,
} from "@/lib/marketing/service";

const ADMIN = "00000000-0000-4000-a000-000000000001";
let t = Date.parse("2026-12-12T10:00:00Z");
const clock = () => t;

const post = (id: string, author = "soundguy", title = "Looping seam click sound in Unity", extra: object = {}) => ({
  source: "reddit",
  externalId: `t3_${id}`,
  url: `https://www.reddit.com/r/GameAudio/comments/${id}/x/`,
  title,
  text: "There's a pop when looping my ambience",
  author,
  community: "r/GameAudio",
  ...extra,
});

describe("marketing lead pipeline (local backend)", () => {
  beforeEach(() => {
    resetLocalMarketing();
    t = Date.parse("2026-12-12T10:00:00Z");
  });

  it("stores relevant posts once, drops irrelevant and invalid ones, and builds an alert", async () => {
    const b = createLocalMarketingBackend(clock);
    const res = await ingestLeads(b, {
      leads: [post("a"), post("a"), post("b", "x", "Best pizza in town?", { text: "" }), { source: "reddit", url: "http://insecure" }],
    });
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.results.map((r) => r.result)).toEqual(["created", "duplicate", "irrelevant", "invalid"]);
    expect(res.created).toBe(1);
    expect(res.alert).toContain("1 new lead");
    const again = await ingestLeads(b, { leads: [post("a")] });
    expect(again.ok && again.results[0]?.result).toBe("duplicate");
    expect(await ingestLeads(b, { leads: [] })).toMatchObject({ ok: false });
  });

  it("drafts: Claude drafts that break the rules fall back to the template; handled leads aren't redrafted", async () => {
    const b = createLocalMarketingBackend(clock);
    await ingestLeads(b, { leads: [post("a"), post("b", "other")] });
    const queue = await draftQueue(b, 10);
    expect(queue).toHaveLength(2);
    expect(queue[0]?.prompt).toContain("<lead>");
    const [first, second] = queue;

    const bad = await saveAutomationDraft(b, first!.id, { source: "claude", draft: "Your loops will be engine-ready and compatible everywhere!" });
    expect(bad).toMatchObject({ ok: true, usedTemplate: true });
    const lead = await b.getLead(first!.id);
    expect(lead).toMatchObject({ status: "drafted", draftSource: "template", draftChannel: "reddit_reply" });

    const good = await saveAutomationDraft(b, second!.id, {
      source: "claude",
      draft: "Encoder padding is the usual culprit: loop from WAV with smpl loop points. (Disclosure: I'm building AUXDROP.)",
    });
    expect(good).toMatchObject({ ok: true, usedTemplate: false });
    expect(await saveAutomationDraft(b, second!.id, { source: "template" })).toMatchObject({ ok: false });
    expect(await draftQueue(b, 10)).toHaveLength(0);
  });

  it("admin edits are checked too", async () => {
    const b = createLocalMarketingBackend(clock);
    await ingestLeads(b, { leads: [post("a")] });
    const [lead] = await b.listLeads({ status: "all", limit: 5 });
    expect(await saveLeadDraft(b, { id: lead!.id, draft: "Guaranteed sales if you join!" })).toMatchObject({ ok: false });
    const ok = await saveLeadDraft(b, { id: lead!.id, draft: "Short tip: check the loop points in the smpl chunk." });
    expect(ok).toMatchObject({ ok: true });
    expect((await b.getLead(lead!.id))?.status).toBe("drafted");
  });

  it("opt-outs: clear drafts, block contact, and stop future leads from that person", async () => {
    const b = createLocalMarketingBackend(clock);
    await ingestLeads(b, { leads: [post("a", "SoundGuy"), post("b", "soundguy")] });
    const [lead] = await b.listLeads({ status: "all", limit: 5 });
    await saveAutomationDraft(b, lead!.id, {});
    expect(await requestOptOut(b, { source: "reddit", handle: "https://www.reddit.com/user/SoundGuy" })).toEqual({ ok: true });
    const all = await b.listLeads({ status: "all", limit: 5 });
    expect(all.every((l) => l.status === "opted_out" && l.draft === null)).toBe(true);
    expect(await setLeadStatus(b, { id: lead!.id, status: "contacted" }, ADMIN)).toMatchObject({ ok: false, error: "This person opted out." });
    const later = await ingestLeads(b, { leads: [post("c", "u/soundguy")] });
    expect(later.ok && later.results[0]?.result).toBe("opted_out");
    // Other sources aren't affected unless the opt-out was for "any".
    const itch = await ingestLeads(b, { leads: [{ source: "itch", externalId: "https://soundguy.itch.io/ui", url: "https://soundguy.itch.io/ui", title: "UI SFX", text: "WAV pack", author: "soundguy" }] });
    expect(itch.ok && itch.results[0]?.result).toBe("created");
    await requestOptOut(b, { source: "any", handle: "@SoundGuy" });
    expect((await b.listLeads({ status: "all", limit: 10 })).every((l) => l.status === "opted_out")).toBe(true);
  });

  it("admin opt-out from a lead", async () => {
    const b = createLocalMarketingBackend(clock);
    await ingestLeads(b, { leads: [post("a", "lena")] });
    const [lead] = await b.listLeads({ status: "all", limit: 5 });
    expect(await optOutLeadAuthor(b, lead!.id)).toEqual({ ok: true });
    expect((await b.getLead(lead!.id))?.status).toBe("opted_out");
  });

  it("contact guards: same person once per 30 days, 25 per 24 hours", async () => {
    const b = createLocalMarketingBackend(clock);
    await ingestLeads(b, { leads: [post("a", "lena"), post("b", "lena")] });
    const [l1, l2] = await b.listLeads({ status: "all", limit: 5 });
    expect(await setLeadStatus(b, { id: l1!.id, status: "contacted" }, ADMIN)).toEqual({ ok: true });
    expect(await setLeadStatus(b, { id: l2!.id, status: "contacted" }, ADMIN)).toMatchObject({ ok: false, error: expect.stringContaining("30 days") });
    // A new post by someone contacted recently isn't stored.
    const dup = await ingestLeads(b, { leads: [post("c", "lena")] });
    expect(dup.ok && dup.results[0]?.result).toBe("duplicate");

    await ingestLeads(b, { leads: Array.from({ length: 26 }, (_, i) => post(`n${i}`, `person${i}`)) });
    const fresh = (await b.listLeads({ status: "new", limit: 100 })).filter((l) => l.authorHandle?.startsWith("person"));
    let refused = "";
    for (const l of fresh) {
      const r = await setLeadStatus(b, { id: l.id, status: "contacted" }, ADMIN);
      if (!r.ok) {
        refused = r.error;
        break;
      }
    }
    expect(refused).toContain("25 contacts per 24 hours");
    t += 25 * 60 * 60 * 1000;
    const left = (await b.listLeads({ status: "new", limit: 100 })).find((l) => l.authorHandle?.startsWith("person"))!;
    expect(await setLeadStatus(b, { id: left.id, status: "contacted" }, ADMIN)).toEqual({ ok: true });
  });

  it("digest counts and purges stale leads", async () => {
    const b = createLocalMarketingBackend(clock);
    await ingestLeads(b, { leads: [post("a"), post("b", "other")] });
    let d = await dailyDigest(b, "https://auxdrop.com");
    expect(d.counts.new).toBe(2);
    expect(d.message).toContain("waiting for a draft: 2");
    t += 91 * 24 * 60 * 60 * 1000;
    d = await dailyDigest(b, "https://auxdrop.com");
    expect(d.purged).toBe(2);
    expect(d.counts.new).toBe(0);
  });
});
