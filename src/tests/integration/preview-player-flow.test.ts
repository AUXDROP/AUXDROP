// @vitest-environment node
/**
 * Preview player data on the local backend: publishing stores the browser's
 * waveform peaks and the loop points the server reads from the WAV smpl chunk
 * (never from the client), and the project page read model returns both.
 */
import { randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import { NextRequest } from "next/server";
import { localSignUp } from "@/lib/auth/local";
import { resetLocalStore } from "@/lib/local/store";
import { createLocalPublishBackend } from "@/lib/publish/local-backend";
import { prepareUploads, publishProject, type UploadTarget } from "@/lib/publish/service";
import { getLocalProjectDetails } from "@/lib/projects/local-source";
import { limiter } from "@/lib/rate-limit";
import { PUT as uploadRoute } from "@/app/api/local-storage/route";
import { makeWav } from "@/lib/validation/wav";
import { PNG_1PX } from "../helpers/media-fixtures";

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
  expect(res.status).toBe(200);
}

async function publishWav(uid: string, wav: Uint8Array, title: string, peaks: unknown) {
  const backend = createLocalPublishBackend(uid);
  const projectId = randomUUID();
  const prep = await prepareUploads(backend, {
    projectId,
    artwork: { name: "cover.png", type: "image/png", size: PNG_1PX.byteLength },
    audio: [{ variant: "primary", name: "loop.wav", type: "audio/wav", size: wav.byteLength, durationSeconds: 4 }],
  });
  if (!prep.ok) throw new Error(prep.error);
  await upload(prep.targets.find((t) => t.slot === "artwork")!, PNG_1PX, "image/png");
  await upload(prep.targets.find((t) => t.slot === "primary")!, wav, "audio/wav");
  return publishProject(backend, {
    projectId,
    metadata: { title, category: "ambience", aiDisclosure: "Human-Performed", loopable: true },
    artworkPath: prep.targets.find((t) => t.slot === "artwork")!.path,
    audio: [{ variant: "primary", label: "", path: prep.targets.find((t) => t.slot === "primary")!.path, peaks }],
    stems: [],
  });
}

describe("preview player data (local backend)", () => {
  beforeEach(() => {
    resetLocalStore();
    limiter("upload").reset();
  });

  it("stores peaks and the WAV's smpl loop points in seconds", async () => {
    const ada = signUp("ada");
    const wav = makeWav({ sampleRateHz: 8000, bitDepth: 16, channels: 1, frames: 32000, loop: { start: 4000, endInclusive: 27999 } });
    const peaks = Array.from({ length: 800 }, (_, i) => i % 101);
    const r = await publishWav(ada.id, wav, "Station Hum", peaks);
    expect(r).toMatchObject({ ok: true });
    const src = getLocalProjectDetails(true).find((p) => p.slug === "station-hum")!.audio[0]!;
    expect(src.peaks).toEqual(peaks);
    expect(src.loop).toEqual({ start: 0.5, end: 3.5 });
  });

  it("publishes without peaks or loop points (older browsers, files without smpl)", async () => {
    const ada = signUp("ada");
    const r = await publishWav(ada.id, makeWav({ sampleRateHz: 8000, bitDepth: 16, channels: 1, frames: 32000 }), "Plain Bed", undefined);
    expect(r).toMatchObject({ ok: true });
    const src = getLocalProjectDetails(true).find((p) => p.slug === "plain-bed")!.audio[0]!;
    expect(src.peaks).toBeNull();
    expect(src.loop).toBeNull();
  });

  it("refuses malformed peaks", async () => {
    const ada = signUp("ada");
    const r = await publishWav(ada.id, makeWav({ sampleRateHz: 8000, bitDepth: 16, channels: 1, frames: 32000 }), "Bad Peaks", [1, 2, 3]);
    expect(r.ok).toBe(false);
  });
});
