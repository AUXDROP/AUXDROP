// @vitest-environment node
/**
 * End-to-end publish flow against the in-memory backend (no credentials):
 * prepareUploads → upload route → publishProject → read models → export/delete.
 * The same service code runs against Supabase in production.
 */
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { localSignUp } from "@/lib/auth/local";
import { localStore, objectKey, resetLocalStore } from "@/lib/local/store";
import { createLocalPublishBackend, LOCAL_UPLOADS_PER_HOUR } from "@/lib/publish/local-backend";
import { prepareUploads, publishProject, type UploadTarget } from "@/lib/publish/service";
import { getLocalCreatorProfiles, getLocalProjectDetails } from "@/lib/projects/local-source";
import { deleteLocalAccount, exportLocalData } from "@/lib/account/local";
import { limiter } from "@/lib/rate-limit";
import { PUT as uploadRoute } from "@/app/api/local-storage/route";
import { GET as mediaRoute } from "@/app/api/local-media/[bucket]/[...path]/route";
import { PNG_1PX, makeWav } from "../helpers/media-fixtures";

const MP3 = new Uint8Array(readFileSync("public/seed/audio/after-hours-tape-primary.mp3"));

function signUp(username: string) {
  const r = localSignUp({ displayName: username.toUpperCase(), username, email: `${username}@example.com`, password: "password1" });
  if (!r.ok) throw new Error(r.error);
  return r.user;
}

async function upload(t: UploadTarget, bytes: Uint8Array, type: string) {
  const res = await uploadRoute(
    new NextRequest(new URL(t.uploadUrl!, "http://localhost"), {
      method: "PUT",
      body: Buffer.from(bytes),
      headers: { "content-type": type, "content-length": String(bytes.byteLength) },
    }),
  );
  return res.status;
}

const metadata = {
  title: "Night Drive",
  category: "beat_production",
  aiDisclosure: "AI-Assisted",
  bpm: 92,
  daw: "Ableton Live 12",
  productionNotes: "Tape on the bus.",
  genres: ["lo-fi"],
  credits: [
    { creditedName: "Ada", roleLabel: "Producer", creditedUsername: "@ada" },
    { creditedName: "Lena Ortiz", roleLabel: "Mix Engineer", creditedUsername: "lena.mixes" },
    { creditedName: "Sam", roleLabel: "Keys" },
  ],
  externalLinks: [{ label: "Bandcamp", url: "https://ada.bandcamp.com/track/night-drive" }],
};

async function publishWith(
  uid: string,
  files: { variant: "primary" | "comparison_a" | "comparison_b"; bytes: Uint8Array; type: string; name: string; seconds?: number }[],
  extra: Partial<typeof metadata> = {},
) {
  const backend = createLocalPublishBackend(uid);
  const projectId = randomUUID();
  const prep = await prepareUploads(backend, {
    projectId,
    artwork: { name: "cover.png", type: "image/png", size: PNG_1PX.byteLength },
    audio: files.map((f) => ({ variant: f.variant, name: f.name, type: f.type, size: f.bytes.byteLength, durationSeconds: f.seconds ?? 10 })),
  });
  if (!prep.ok) return { prep };
  expect(await upload(prep.targets.find((t) => t.slot === "artwork")!, PNG_1PX, "image/png")).toBe(200);
  for (const f of files) expect(await upload(prep.targets.find((t) => t.slot === f.variant)!, f.bytes, f.type)).toBe(200);
  const result = await publishProject(backend, {
    projectId,
    metadata: { ...metadata, ...extra },
    artworkPath: prep.targets.find((t) => t.slot === "artwork")!.path,
    audio: files.map((f) => ({ variant: f.variant, label: "", path: prep.targets.find((t) => t.slot === f.variant)!.path })),
  });
  return { prep, result, projectId, targets: prep.targets };
}

describe("publish flow (local backend)", () => {
  beforeEach(() => {
    resetLocalStore();
    limiter("upload").reset();
  });

  it("publishes a project that renders on Explore data, the detail page, and the creator profile", async () => {
    const ada = signUp("ada");
    const { result, targets } = await publishWith(ada.id, [{ variant: "primary", bytes: MP3, type: "audio/mpeg", name: "Night Drive.mp3" }]);
    expect(result).toMatchObject({ ok: true, slug: "night-drive" });

    // Paths are server-chosen and inside the user's folder.
    for (const t of targets!) expect(t.path.startsWith(`${ada.id}/`)).toBe(true);

    const detail = getLocalProjectDetails(true).find((p) => p.slug === "night-drive")!;
    expect(detail.creator.username).toBe("ada");
    expect(detail.aiDisclosure).toBe("AI-Assisted");
    expect(detail.daw).toBe("Ableton Live 12");
    expect(detail.bpm).toBe(92);
    expect(detail.externalLinks).toEqual(metadata.externalLinks);
    expect(detail.audio[0]).toMatchObject({ variant: "primary", label: "Main Mix", durationSeconds: 11, mimeType: "audio/mpeg" });
    expect(detail.coverImageUrl).toMatch(/^\/api\/local-media\/project-artwork\//);
    // Credits link to existing profiles only.
    expect(detail.credits.map((c) => c.creditedUsername)).toEqual(["ada", "lena.mixes", undefined]);

    expect(getLocalCreatorProfiles(true).some((c) => c.username === "ada")).toBe(true);

    // Uploaded media is served back with Range support.
    const res = await mediaRoute(
      new NextRequest(new URL(detail.audio[0]!.url, "http://localhost"), { headers: { range: "bytes=0-9" } }),
      { params: Promise.resolve({ bucket: "project-audio", path: detail.audio[0]!.url.split("/project-audio/")[1]!.split("/") }) },
    );
    expect(res.status).toBe(206);
    expect(res.headers.get("content-range")).toBe(`bytes 0-9/${MP3.byteLength}`);
  });

  it("stores an A/B pair with labels and de-duplicates slugs", async () => {
    const ada = signUp("ada");
    await publishWith(ada.id, [{ variant: "primary", bytes: MP3, type: "audio/mpeg", name: "a.mp3" }]);
    const { result } = await publishWith(ada.id, [
      { variant: "comparison_a", bytes: makeWav(2), type: "audio/wav", name: "rough.wav" },
      { variant: "comparison_b", bytes: makeWav(2), type: "audio/x-wav", name: "final.wav" },
    ]);
    expect(result!.ok).toBe(true);
    if (!result!.ok) return;
    expect(result!.slug).toMatch(/^night-drive-[0-9a-f]{6}$/);
    const p = getLocalProjectDetails(true).find((x) => x.slug === result!.slug)!;
    expect(p.audio.map((a) => [a.variant, a.label])).toEqual([
      ["comparison_a", "Version A"],
      ["comparison_b", "Version B"],
    ]);
  });

  it("rejects audio whose real duration is over 600 s, even if the client claimed less", async () => {
    const ada = signUp("ada");
    const { result } = await publishWith(ada.id, [
      { variant: "primary", bytes: makeWav(601, 1000), type: "audio/wav", name: "long.wav", seconds: 30 },
    ]);
    expect(result).toMatchObject({ ok: false, error: "Audio must be 10 minutes or shorter." });
    // Uploaded files are cleaned up.
    expect(localStore().objects.size).toBe(0);
    expect(localStore().projects.size).toBe(0);
  });

  it("rejects a file that isn't really audio (spoofed MIME type)", async () => {
    const ada = signUp("ada");
    const fake = new TextEncoder().encode("not audio".padEnd(4000, "!"));
    const { result } = await publishWith(ada.id, [{ variant: "primary", bytes: fake, type: "audio/mpeg", name: "x.mp3" }]);
    expect(result).toMatchObject({ ok: false, error: "That file isn't a valid MP3, WAV, or FLAC." });
  });

  it("rejects bad file descriptors before handing out upload URLs", async () => {
    const ada = signUp("ada");
    const backend = createLocalPublishBackend(ada.id);
    const projectId = randomUUID();
    const art = { name: "c.png", type: "image/png", size: 100 };
    const cases = [
      { audio: [{ variant: "primary", name: "a.ogg", type: "audio/ogg", size: 10, durationSeconds: 5 }], msg: /MP3, WAV, or FLAC/ },
      { audio: [{ variant: "primary", name: "a.mp3", type: "audio/mpeg", size: 26 * 1024 * 1024, durationSeconds: 5 }], msg: /25 MB/ },
      { audio: [{ variant: "primary", name: "a.mp3", type: "audio/mpeg", size: 10, durationSeconds: 700 }], msg: /10 minutes/ },
      { audio: [{ variant: "comparison_a", name: "a.mp3", type: "audio/mpeg", size: 10, durationSeconds: 5 }], msg: /both an A and a B/ },
    ];
    for (const c of cases) {
      const r = await prepareUploads(backend, { projectId, artwork: art, audio: c.audio });
      expect(r.ok).toBe(false);
      if (!r.ok) expect(r.error).toMatch(c.msg);
    }
    const gif = await prepareUploads(backend, { projectId, artwork: { name: "c.gif", type: "image/gif", size: 10 }, audio: cases[0]!.audio.map((a) => ({ ...a, name: "a.mp3", type: "audio/mpeg" })) });
    expect(gif).toMatchObject({ ok: false, error: "Artwork must be JPEG, PNG, or WebP." });
    expect(localStore().uploadLog).toHaveLength(0);
  });

  it("won't publish files from someone else's folder", async () => {
    const ada = signUp("ada");
    const eve = signUp("eve");
    const { targets } = await publishWith(ada.id, [{ variant: "primary", bytes: MP3, type: "audio/mpeg", name: "a.mp3" }]);
    const r = await publishProject(createLocalPublishBackend(eve.id), {
      projectId: randomUUID(),
      metadata,
      artworkPath: targets!.find((t) => t.slot === "artwork")!.path,
      audio: [{ variant: "primary", path: targets!.find((t) => t.slot === "primary")!.path }],
    });
    expect(r.ok).toBe(false);
  });

  it("upload URLs enforce their token, the bucket MIME list, and the size cap", async () => {
    const ada = signUp("ada");
    const backend = createLocalPublishBackend(ada.id);
    const prep = await prepareUploads(backend, {
      projectId: randomUUID(),
      artwork: { name: "c.png", type: "image/png", size: 100 },
      audio: [{ variant: "primary", name: "a.mp3", type: "audio/mpeg", size: 100, durationSeconds: 5 }],
    });
    if (!prep.ok) throw new Error(prep.error);
    const art = prep.targets.find((t) => t.slot === "artwork")!;
    const tampered = { ...art, uploadUrl: art.uploadUrl!.replace(/path=[^&]+/, "path=someone-else%2Fx.png") };
    expect(await upload(tampered, PNG_1PX, "image/png")).toBe(403);
    expect(await upload(art, PNG_1PX, "image/gif")).toBe(415);
    expect(await upload(art, new Uint8Array(5 * 1024 * 1024 + 1), "image/png")).toBe(413);
  });

  it("enforces the hourly upload quota", async () => {
    const ada = signUp("ada");
    const backend = createLocalPublishBackend(ada.id);
    const req = () =>
      prepareUploads(backend, {
        projectId: randomUUID(),
        artwork: { name: "c.png", type: "image/png", size: 100 },
        audio: [
          { variant: "primary", name: "a.mp3", type: "audio/mpeg", size: 100, durationSeconds: 5 },
          { variant: "comparison_a", name: "a.mp3", type: "audio/mpeg", size: 100, durationSeconds: 5 },
          { variant: "comparison_b", name: "b.mp3", type: "audio/mpeg", size: 100, durationSeconds: 5 },
        ],
      });
    const results = [];
    for (let i = 0; i < 11; i++) results.push(await req());
    // App limiter: 10 batches/hour; DB-style log: 40 files/hour.
    expect(results.filter((r) => r.ok)).toHaveLength(10);
    expect(results[10]).toMatchObject({ ok: false, error: expect.stringMatching(/hourly upload limit/) });
    expect(localStore().uploadLog.length).toBeLessThanOrEqual(LOCAL_UPLOADS_PER_HOUR);
  });

  it("exports the user's data and deletes the account, files, and links", async () => {
    const ada = signUp("ada");
    const bob = signUp("bob");
    await publishWith(ada.id, [{ variant: "primary", bytes: MP3, type: "audio/mpeg", name: "a.mp3" }]);
    await publishWith(bob.id, [{ variant: "primary", bytes: MP3, type: "audio/mpeg", name: "b.mp3" }], {
      title: "Bob Song",
      credits: [{ creditedName: "Ada", roleLabel: "Producer", creditedUsername: "ada" }],
    });

    const data = exportLocalData(ada.id)!;
    expect(data.account.email).toBe("ada@example.com");
    expect(data.profile?.username).toBe("ada");
    expect(data.projects).toHaveLength(1);
    expect(data.credited_on.length).toBeGreaterThanOrEqual(1);
    expect(data.uploads).toHaveLength(2);
    expect(JSON.stringify(data)).not.toContain("passwordHash");

    expect(deleteLocalAccount(ada.id)).toBe(true);
    const s = localStore();
    expect(s.users.has(ada.id)).toBe(false);
    expect([...s.projects.values()].some((p) => p.creatorId === ada.id)).toBe(false);
    expect([...s.objects.values()].some((o) => o.ownerId === ada.id)).toBe(false);
    const bobSong = getLocalProjectDetails(true).find((p) => p.slug === "bob-song")!;
    expect(bobSong.credits[0]).toEqual({ creditedName: "Ada", roleLabel: "Producer", creditedUsername: undefined });
    expect(s.objects.has(objectKey("project-artwork", bobSong.coverImageUrl.split("/project-artwork/")[1]!))).toBe(true);
  });
});
