// @vitest-environment node
/**
 * Stage 2 stem sets on the local backend: prepareUploads → upload → publishProject
 * with stems, then the read models (stems on the detail page, a count on Explore,
 * never in the single-track player's sources).
 */
import { readFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { localSignUp } from "@/lib/auth/local";
import { resetLocalStore } from "@/lib/local/store";
import { createLocalPublishBackend } from "@/lib/publish/local-backend";
import { prepareUploads, publishProject, type UploadTarget } from "@/lib/publish/service";
import { getLocalProjectDetails, toExploreProject } from "@/lib/projects/local-source";
import { orderedSources } from "@/lib/projects/explore";
import { limiter } from "@/lib/rate-limit";
import { PUT as uploadRoute } from "@/app/api/local-storage/route";
import { PNG_1PX, makeWav } from "../helpers/media-fixtures";

const MP3 = new Uint8Array(readFileSync("public/seed/audio/after-hours-tape-primary.mp3"));

function signUp(username: string) {
  const r = localSignUp({ displayName: username, username, email: `${username}@example.com`, password: "password1" });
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

async function publishStems(uid: string, stems: { bytes: Uint8Array; label: string; claimed?: number }[], title = "Chase Layers") {
  const backend = createLocalPublishBackend(uid);
  const projectId = randomUUID();
  const prep = await prepareUploads(backend, {
    projectId,
    artwork: { name: "cover.png", type: "image/png", size: PNG_1PX.byteLength },
    audio: [{ variant: "primary", name: "mix.mp3", type: "audio/mpeg", size: MP3.byteLength, durationSeconds: 11 }],
    stems: stems.map((s, i) => ({ name: `stem-${i}.wav`, type: "audio/wav", size: s.bytes.byteLength, durationSeconds: s.claimed ?? 8 })),
  });
  if (!prep.ok) return { prep };
  await upload(prep.targets.find((t) => t.slot === "artwork")!, PNG_1PX, "image/png");
  await upload(prep.targets.find((t) => t.slot === "primary")!, MP3, "audio/mpeg");
  for (const [i, s] of stems.entries()) expect(await upload(prep.targets.find((t) => t.slot === `stem${i + 1}`)!, s.bytes, "audio/wav")).toBe(200);
  const result = await publishProject(backend, {
    projectId,
    metadata: { title, category: "adaptive_music", aiDisclosure: "Human-Performed", loopable: true },
    artworkPath: prep.targets.find((t) => t.slot === "artwork")!.path,
    audio: [{ variant: "primary", label: "", path: prep.targets.find((t) => t.slot === "primary")!.path }],
    stems: stems.map((s, i) => ({ label: s.label, path: prep.targets.find((t) => t.slot === `stem${i + 1}`)!.path })),
  });
  return { prep, result };
}

describe("stem sets (local backend)", () => {
  beforeEach(() => {
    resetLocalStore();
    limiter("upload").reset();
  });

  it("publishes a mix plus stems; stems load on the detail page only, in layer order", async () => {
    const ada = signUp("ada");
    const { prep, result } = await publishStems(ada.id, [
      { bytes: makeWav(8), label: "Pad" },
      { bytes: makeWav(8), label: "Drums" },
      { bytes: makeWav(8), label: "Lead" },
    ]);
    expect(prep.ok).toBe(true);
    // Server-chosen stem paths inside the user's project folder.
    if (prep.ok) expect(prep.targets.filter((t) => t.slot.startsWith("stem")).every((t) => t.path.startsWith(`${ada.id}/`))).toBe(true);
    expect(result).toMatchObject({ ok: true, slug: "chase-layers" });

    const detail = getLocalProjectDetails(true).find((p) => p.slug === "chase-layers")!;
    expect(detail.stems.map((s) => [s.label, s.sortOrder, s.durationSeconds])).toEqual([
      ["Pad", 0, 8],
      ["Drums", 1, 8],
      ["Lead", 2, 8],
    ]);
    expect(detail.stemCount).toBe(3);
    // The single-track player never sees stems.
    expect(orderedSources(detail.audio).map((a) => a.variant)).toEqual(["primary"]);
    // Explore payload carries the count, not the stems.
    const card = toExploreProject(detail);
    expect(card.stemCount).toBe(3);
    expect("stems" in card).toBe(false);
  });

  it("rejects stems whose real lengths differ by more than 50 ms (even if the client said they match)", async () => {
    const ada = signUp("ada");
    const { result } = await publishStems(ada.id, [
      { bytes: makeWav(8), label: "Pad" },
      { bytes: makeWav(8.2), label: "Drums" },
    ]);
    expect(result).toMatchObject({ ok: false, fieldErrors: { stems: expect.stringMatching(/same length/) } });
    expect(getLocalProjectDetails(true).some((p) => p.slug === "chase-layers")).toBe(false);
  });

  it("rejects a stem over 2 minutes from its header", async () => {
    const ada = signUp("ada");
    const { result } = await publishStems(ada.id, [
      { bytes: makeWav(121), label: "Pad" },
      { bytes: makeWav(121), label: "Drums" },
    ]);
    expect(result).toMatchObject({ ok: false });
    if (result && !result.ok) expect(result.error).toMatch(/2 minutes/);
  });

  it("refuses a single stem, more than six, or stems without a main mix before any upload", async () => {
    const ada = signUp("ada");
    const backend = createLocalPublishBackend(ada.id);
    const base = {
      projectId: randomUUID(),
      artwork: { name: "cover.png", type: "image/png", size: 100 },
    };
    const stem = { name: "s.wav", type: "audio/wav", size: 1000, durationSeconds: 8 };
    const one = await prepareUploads(backend, { ...base, audio: [{ variant: "primary", name: "m.mp3", type: "audio/mpeg", size: 1000, durationSeconds: 8 }], stems: [stem] });
    expect(one).toMatchObject({ ok: false, error: expect.stringMatching(/at least two/) });
    const seven = await prepareUploads(backend, { ...base, audio: [{ variant: "primary", name: "m.mp3", type: "audio/mpeg", size: 1000, durationSeconds: 8 }], stems: Array(7).fill(stem) });
    expect(seven.ok).toBe(false);
    const noMain = await prepareUploads(backend, {
      ...base,
      audio: [
        { variant: "comparison_a", name: "a.mp3", type: "audio/mpeg", size: 1000, durationSeconds: 8 },
        { variant: "comparison_b", name: "b.mp3", type: "audio/mpeg", size: 1000, durationSeconds: 8 },
      ],
      stems: [stem, stem],
    });
    expect(noMain).toMatchObject({ ok: false, error: expect.stringMatching(/main mix/) });
  });

  it("seed sample 'Neon Runner' has four aligned stems", () => {
    const p = getLocalProjectDetails(false).find((x) => x.slug === "neon-runner")!;
    expect(p.stems.map((s) => s.label)).toEqual(["Pad", "Bass", "Drums", "Lead"]);
    expect(p.stems.every((s) => s.url.endsWith(".flac") && s.durationSeconds === 8)).toBe(true);
  });
});
