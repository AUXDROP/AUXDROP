// @vitest-environment node
/**
 * Challenge entry → portfolio promotion and the profile editor against the
 * in-memory backend (no credentials). Same service code as production.
 */
import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { localSignUp } from "@/lib/auth/local";
import { localStore, objectKey, resetLocalStore } from "@/lib/local/store";
import { createLocalPublishBackend } from "@/lib/publish/local-backend";
import type { UploadTarget } from "@/lib/publish/service";
import {
  CHALLENGE_AUDIO_BUCKET,
  prepareEntryUpload,
  preparePromotionArtwork,
  promoteEntry,
  submitEntry,
  withdrawEntry,
} from "@/lib/challenges/service";
import { prepareProfileImages, saveProfile } from "@/lib/profile/service";
import { getLocalCreatorProfiles, getLocalProjectDetails } from "@/lib/projects/local-source";
import { localEntryRows } from "@/lib/challenges/local-source";
import { SEED_CHALLENGES } from "@/lib/seed/data";
import { deleteLocalAccount, exportLocalData } from "@/lib/account/local";
import { limiter } from "@/lib/rate-limit";
import { PUT as uploadRoute } from "@/app/api/local-storage/route";
import { PNG_1PX, makeWav } from "../helpers/media-fixtures";

const OPEN = SEED_CHALLENGES.find((c) => c.slug === "flip-the-rhodes")!;
const UPCOMING = SEED_CHALLENGES.find((c) => c.slug === "cinematic-sting")!;
const CLOSED = SEED_CHALLENGES.find((c) => c.slug === "night-drive-mixdown")!;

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

const meta = { title: "Rhodes Flip", notes: "Chopped on the off-beat.", aiDisclosure: "AI-Assisted", audioLabel: "Final Mix" };

async function enter(uid: string, challengeId = OPEN.id, bytes = makeWav(4), declaredSeconds = 4) {
  const backend = createLocalPublishBackend(uid);
  const prep = await prepareEntryUpload(backend, {
    challengeId,
    audio: { name: "flip.wav", type: "audio/wav", size: bytes.byteLength, durationSeconds: declaredSeconds },
  });
  if (!prep.ok) return { prep };
  expect(await upload(prep.target, bytes, "audio/wav")).toBe(200);
  const result = await submitEntry(backend, { challengeId, audioPath: prep.target.path, metadata: meta });
  return { prep, result, path: prep.target.path, backend };
}

async function promote(uid: string, submissionId: string, title = "Rhodes Flip (Portfolio)") {
  const backend = createLocalPublishBackend(uid);
  const projectId = randomUUID();
  const prep = await preparePromotionArtwork(backend, submissionId, {
    projectId,
    artwork: { name: "cover.png", type: "image/png", size: PNG_1PX.byteLength },
  });
  if (!prep.ok) return { prep };
  expect(await upload(prep.target, PNG_1PX, "image/png")).toBe(200);
  const result = await promoteEntry(backend, {
    submissionId,
    projectId,
    artworkPath: prep.target.path,
    metadata: { title, category: "beat_production", genres: ["lo-fi"], bpm: 90, aiDisclosure: "Human-Performed" },
  });
  return { prep, result, projectId };
}

beforeEach(() => {
  resetLocalStore();
  limiter("upload").reset();
  limiter("submission").reset();
});

describe("challenge entries (local backend)", () => {
  it("stores a verified entry with format, size, duration from the header, and label", async () => {
    const u = signUp("ada");
    const { result, path } = await enter(u.id);
    expect(result).toMatchObject({ ok: true });
    expect(path!.startsWith(`${OPEN.id}/${u.id}/`)).toBe(true);
    const sub = [...localStore().submissions.values()][0]!;
    expect(sub).toMatchObject({ mimeType: "audio/wav", durationSeconds: 4, audioLabel: "Final Mix", aiDisclosure: "AI-Assisted" });
    expect(sub.fileSizeBytes).toBe(makeWav(4).byteLength);
    const row = localEntryRows(true).find((r) => r.id === sub.id)!;
    expect(row.audioUrl).toContain(`/api/local-media/${CHALLENGE_AUDIO_BUCKET}/`);
  });

  it("allows one entry per creator", async () => {
    const u = signUp("ada");
    expect((await enter(u.id)).result).toMatchObject({ ok: true });
    const again = await enter(u.id);
    expect(again.prep).toMatchObject({ ok: false, error: expect.stringMatching(/already entered/) });
  });

  it("rejects upcoming and closed challenges", async () => {
    const u = signUp("ada");
    expect((await enter(u.id, UPCOMING.id)).prep).toMatchObject({ ok: false, error: expect.stringMatching(/hasn't opened/) });
    expect((await enter(u.id, CLOSED.id)).prep).toMatchObject({ ok: false, error: expect.stringMatching(/closed/) });
  });

  it("uses the real duration from the file (client lies → rejected, file removed)", async () => {
    const u = signUp("ada");
    const long = makeWav(601, 800);
    const { result, path } = await enter(u.id, OPEN.id, long, 30);
    expect(result).toMatchObject({ ok: false, error: "Audio must be 10 minutes or shorter." });
    expect(localStore().objects.has(objectKey(CHALLENGE_AUDIO_BUCKET, path!))).toBe(false);
    expect(localStore().submissions.size).toBe(0);
  });

  it("rejects a non-audio file disguised as WAV and paths outside the caller's folder", async () => {
    const u = signUp("ada");
    const backend = createLocalPublishBackend(u.id);
    const fake = new TextEncoder().encode("not audio at all, just text pretending");
    const { result } = await enter(u.id, OPEN.id, fake, 3);
    expect(result).toMatchObject({ ok: false, error: "That file isn't a valid MP3, WAV, or FLAC." });
    const other = signUp("bob");
    const forged = await submitEntry(backend, { challengeId: OPEN.id, audioPath: `${OPEN.id}/${other.id}/x.wav`, metadata: meta });
    expect(forged).toMatchObject({ ok: false, error: "Audio upload not found. Please try again." });
  });

  it("withdraws an open entry and deletes its audio", async () => {
    const u = signUp("ada");
    const { path } = await enter(u.id);
    const sub = [...localStore().submissions.values()][0]!;
    expect(await withdrawEntry(createLocalPublishBackend(u.id), sub.id)).toEqual({ ok: true });
    expect(localStore().submissions.size).toBe(0);
    expect(localStore().objects.has(objectKey(CHALLENGE_AUDIO_BUCKET, path!))).toBe(false);
    // Others can't withdraw it.
    const { result } = await enter(u.id);
    const id = (result as { id: string }).id;
    expect(await withdrawEntry(createLocalPublishBackend(signUp("bob").id), id)).toMatchObject({ ok: false });
  });
});

describe("portfolio promotion (local backend)", () => {
  it("creates a project that reuses the entry audio without a second upload", async () => {
    const u = signUp("ada");
    const { path } = await enter(u.id);
    const sub = [...localStore().submissions.values()][0]!;
    const objectsBefore = localStore().objects.size;
    const { result, projectId } = await promote(u.id, sub.id);
    expect(result).toMatchObject({ ok: true, slug: "rhodes-flip-portfolio" });
    expect(localStore().objects.size).toBe(objectsBefore + 1); // only the artwork

    const project = getLocalProjectDetails(true).find((p) => p.id === projectId)!;
    expect(project.aiDisclosure).toBe("AI-Assisted"); // from the entry, not the client
    expect(project.audio).toHaveLength(1);
    expect(project.audio[0]!.label).toBe("Final Mix");
    expect(project.audio[0]!.url).toContain(`/api/local-media/${CHALLENGE_AUDIO_BUCKET}/`);
    expect(project.audio[0]!.url).toContain(encodeURIComponent(path!.split("/").pop()!));
    expect(localStore().submissions.get(sub.id)!.promotedProjectId).toBe(projectId);
  });

  it("promotes only once, only your own entry, and then blocks withdrawal", async () => {
    const u = signUp("ada");
    await enter(u.id);
    const sub = [...localStore().submissions.values()][0]!;
    expect((await promote(signUp("bob").id, sub.id)).prep).toMatchObject({ ok: false, error: "Entry not found." });
    expect((await promote(u.id, sub.id)).result).toMatchObject({ ok: true });
    expect((await promote(u.id, sub.id)).prep).toMatchObject({ ok: false, error: "This entry is already in your portfolio." });
    expect(await withdrawEntry(createLocalPublishBackend(u.id), sub.id)).toMatchObject({ ok: false, error: expect.stringMatching(/portfolio/) });
  });

  it("export includes entries and account deletion removes them", async () => {
    const u = signUp("ada");
    await enter(u.id);
    expect((exportLocalData(u.id) as { challenge_submissions: unknown[] }).challenge_submissions).toHaveLength(1);
    expect(deleteLocalAccount(u.id)).toBe(true);
    expect(localStore().submissions.size).toBe(0);
    expect([...localStore().objects.values()].some((o) => o.ownerId === u.id)).toBe(false);
  });
});

describe("profile editor (local backend)", () => {
  it("saves profile fields and verified avatar/banner images, replacing old ones", async () => {
    const u = signUp("ada");
    const backend = createLocalPublishBackend(u.id);
    const img = { name: "me.png", type: "image/png", size: PNG_1PX.byteLength };
    const prep = await prepareProfileImages(backend, { avatar: img, banner: img });
    expect(prep.ok).toBe(true);
    if (!prep.ok) return;
    for (const t of prep.targets) expect(await upload(t, PNG_1PX, "image/png")).toBe(200);
    const avatar = prep.targets.find((t) => t.slot === "avatar")!.path;
    const banner = prep.targets.find((t) => t.slot === "banner")!.path;
    const profile = {
      displayName: "Ada Beats",
      bio: "Boom bap from Leeds.",
      location: "Leeds, UK",
      roles: ["producer", "mixing_engineer"],
      externalLinks: [{ label: "Bandcamp", url: "https://ada.bandcamp.com" }],
    };
    expect(await saveProfile(backend, { profile, avatar, banner })).toEqual({ ok: true });
    const p = getLocalCreatorProfiles(true).find((c) => c.id === u.id)!;
    expect(p).toMatchObject({ displayName: "Ada Beats", location: "Leeds, UK", roles: ["producer", "mixing_engineer"] });
    expect(p.avatarUrl).toContain("/api/local-media/project-artwork/");
    expect(p.bannerUrl).toContain("profile-banner-");

    // Replace the avatar: the old file is deleted.
    const prep2 = await prepareProfileImages(backend, { avatar: img });
    if (!prep2.ok) throw new Error(prep2.error);
    await upload(prep2.targets[0]!, PNG_1PX, "image/png");
    expect(await saveProfile(backend, { profile, avatar: prep2.targets[0]!.path })).toEqual({ ok: true });
    expect(localStore().objects.has(objectKey("project-artwork", avatar))).toBe(false);

    // Remove the banner.
    expect(await saveProfile(backend, { profile, banner: "remove" })).toEqual({ ok: true });
    expect(getLocalCreatorProfiles(true).find((c) => c.id === u.id)!.bannerUrl).toBeNull();
    expect(localStore().objects.has(objectKey("project-artwork", banner))).toBe(false);
  });

  it("rejects images that aren't images, and paths from someone else's folder", async () => {
    const u = signUp("ada");
    const backend = createLocalPublishBackend(u.id);
    const prep = await prepareProfileImages(backend, { avatar: { name: "me.png", type: "image/png", size: 20 } });
    if (!prep.ok) throw new Error(prep.error);
    await upload(prep.targets[0]!, new TextEncoder().encode("definitely not a png"), "image/png");
    const profile = { displayName: "Ada" };
    expect(await saveProfile(backend, { profile, avatar: prep.targets[0]!.path })).toMatchObject({ ok: false, error: "Avatar must be JPEG, PNG, or WebP." });
    const bob = signUp("bob");
    expect(await saveProfile(backend, { profile, avatar: `${bob.id}/profile-avatar-1234-x.png` })).toMatchObject({ ok: false });
    expect(await saveProfile(backend, { profile: { displayName: "" } })).toMatchObject({ ok: false });
  });
});
