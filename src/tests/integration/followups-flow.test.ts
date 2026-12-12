// @vitest-environment node
/**
 * Zero-new-service follow-ups on the local backend: SHA-256 checksums inside
 * engine zips (deterministic archives), all-or-nothing bulk pack-file
 * metadata from manifest.json / CSV, and creator hourly rates.
 */
import { createHash, randomUUID } from "node:crypto";
import { beforeEach, describe, expect, it } from "vitest";
import { localSignUp } from "@/lib/auth/local";
import { localStore, resetLocalStore } from "@/lib/local/store";
import { limiter } from "@/lib/rate-limit";
import { createLocalPackBackend } from "@/lib/packs/local-backend";
import { savePack } from "@/lib/packs/service";
import { createLocalPackFileBackend, localPackFiles } from "@/lib/pack-files/local-backend";
import { confirmPackFiles, importPackMetadata, preparePackFileUploads } from "@/lib/pack-files/service";
import { putLocalObject } from "@/lib/publish/local-backend";
import { createLocalPublishBackend } from "@/lib/publish/local-backend";
import { loadPackDownload } from "@/lib/pack-files/download";
import { buildLayout } from "@/lib/packaging/layouts";
import { readStoredZip, zipStream } from "@/lib/packaging/zip";
import { sha256OfStream } from "@/lib/packaging/stream-hash";
import { saveProfile } from "@/lib/profile/service";
import { getCreatorPortfolio, getCreatorHourlyRate } from "@/lib/projects/queries";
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

beforeEach(() => {
  resetLocalStore();
  for (const k of ["pack", "packFiles", "upload"] as const) limiter(k).reset();
});

async function zipFor(user: SessionUser, slug: string, target: "unity" | "wav") {
  const dl = (await loadPackDownload(user, slug))!;
  const layout = buildLayout(target, { ...dl.pack, order: dl.order, siteUrl: SITE }, dl.files);
  const byId = new Map(dl.files.map((f) => [f.id, f]));
  const enc = new TextEncoder();
  const build = () =>
    zipStream(
      layout.entries.map((e) => ({ path: e.path, data: "text" in e ? async () => enc.encode(e.text) : () => dl.read(byId.get(e.fileId)!.storagePath) })),
      { checksumsPath: `${layout.root}/SHA256SUMS.txt` },
    );
  const chunks: Uint8Array[] = [];
  const reader = build().getReader();
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    chunks.push(value);
  }
  return { bytes: Buffer.concat(chunks), root: layout.root, build };
}

describe("SHA-256 checksums in engine zips", () => {
  it("lists every entry's SHA-256 relative to the root, and the archive is byte-identical on each download", async () => {
    const me = signUp("sumowner");
    const pack = await makePack(me);
    await upload(me, pack.id, [{ name: "Click.wav", bytes: makeWav({ frames: 4800 }) }, { name: "Loop.wav", bytes: makeWav({ frames: 9600, loop: { start: 0, endInclusive: 9599 } }) }]);
    const a = await zipFor(me, pack.slug, "unity");
    const zip = readStoredZip(a.bytes);
    const sums = new TextDecoder().decode(zip.get(`${a.root}/SHA256SUMS.txt`)!).trim().split("\n");
    expect(sums).toHaveLength(zip.size - 1);
    for (const line of sums) {
      const [hash, rel] = line.split("  ");
      const data = zip.get(`${a.root}/${rel}`);
      expect(data, rel).toBeTruthy();
      expect(createHash("sha256").update(data!).digest("hex")).toBe(hash);
    }
    expect(sums.some((l) => l.endsWith(".wav.meta"))).toBe(true);
    const b = await zipFor(me, pack.slug, "unity");
    expect(createHash("sha256").update(b.bytes).digest("hex")).toBe(createHash("sha256").update(a.bytes).digest("hex"));
    expect(await sha256OfStream(a.build())).toBe(createHash("sha256").update(a.bytes).digest("hex"));
  });
});

describe("bulk pack-file metadata", () => {
  it("applies a CSV to every matched file, and the zips carry BPM, key, and tags", async () => {
    const me = signUp("bulkowner");
    const pack = await makePack(me);
    await upload(me, pack.id, [{ name: "Click_01.wav", bytes: makeWav({ frames: 4800 }) }, { name: "Loop_02.wav", bytes: makeWav({ frames: 4800 }) }]);
    const csv = '\uFEFFfile,name,folder,ucs_cat_id,bpm,key,tags\r\nclick_01.wav,"Click, short",UI,UIClick,,,ui;click\r\nLoop_02.wav,Main loop,Music,,120,F# minor,loop|music\r\n';
    const res = await importPackMetadata(createLocalPackFileBackend(me.id), { packId: pack.id, fileName: "meta.csv", text: csv });
    expect(res).toMatchObject({ ok: true, updated: 2 });
    const files = localPackFiles(pack.id);
    const click = files.find((f) => f.originalName === "Click_01.wav")!;
    const loop = files.find((f) => f.originalName === "Loop_02.wav")!;
    expect(click).toMatchObject({ displayName: "Click, short", folder: "UI", ucsCatId: "UIClick", bpm: null, tags: ["ui", "click"] });
    expect(loop).toMatchObject({ displayName: "Main loop", folder: "Music", bpm: 120, musicalKey: "F# minor", tags: ["loop", "music"] });
    const z = readStoredZip((await zipFor(me, pack.slug, "wav")).bytes);
    const manifest = JSON.parse(new TextDecoder().decode([...z.entries()].find(([k]) => k.endsWith("metadata/manifest.json"))![1]));
    expect(manifest.files.find((f: { name: string }) => f.name === "Main loop")).toMatchObject({ bpm: 120, key: "F# minor", tags: ["loop", "music"] });
  });

  it("refuses the whole import when any row is bad, listing row-level errors, and changes nothing", async () => {
    const me = signUp("bulkbad");
    const pack = await makePack(me);
    await upload(me, pack.id, [{ name: "A.wav", bytes: makeWav({ frames: 4800 }) }, { name: "B.wav", bytes: makeWav({ frames: 4800 }) }]);
    const before = JSON.stringify(localPackFiles(pack.id));
    const manifest = JSON.stringify({ files: [{ file: "A.wav", name: "Good" }, { file: "B.wav", bpm: 9000 }, { file: "C.wav" }, { file: "A.wav", name: "Again" }] });
    const res = await importPackMetadata(createLocalPackFileBackend(me.id), { packId: pack.id, fileName: "manifest.json", text: manifest });
    expect(res.ok).toBe(false);
    const errs = (res as { importErrors: { row: number; field?: string }[] }).importErrors;
    expect(errs.map((e) => [e.row, e.field])).toEqual([[2, "bpm"], [3, "file"], [4, "file"]]);
    expect(JSON.stringify(localPackFiles(pack.id))).toBe(before);
  });

  it("only the pack's owner can import", async () => {
    const me = signUp("bulkmine");
    const other = signUp("bulkother");
    const pack = await makePack(me);
    await upload(me, pack.id, [{ name: "A.wav", bytes: makeWav({ frames: 4800 }) }]);
    const res = await importPackMetadata(createLocalPackFileBackend(other.id), { packId: pack.id, fileName: "m.csv", text: "file,name\nA.wav,Mine now\n" });
    expect(res).toMatchObject({ ok: false, error: "Pack not found." });
  });
});

describe("creator hourly rate", () => {
  const profile = (rate: number | null) => ({ profile: { displayName: "Rate Person", bio: "", location: null, roles: [], externalLinks: [], openToWork: true, hourlyRateUsd: rate } });
  it("saves, shows on the portfolio and in the hire context, and clears", async () => {
    const me = signUp("ratecreator");
    expect(await saveProfile(createLocalPublishBackend(me.id), profile(65))).toMatchObject({ ok: true });
    expect((await getCreatorPortfolio("ratecreator"))!.profile.hourlyRateUsd).toBe(65);
    expect(await getCreatorHourlyRate("ratecreator")).toBe(65);
    expect(await saveProfile(createLocalPublishBackend(me.id), profile(null))).toMatchObject({ ok: true });
    expect(await getCreatorHourlyRate("ratecreator")).toBeNull();
  });
  it.each([0, 1001, 12.5])("refuses %s", async (rate) => {
    const me = signUp(`ratebad${String(rate).replace(".", "")}`);
    expect(await saveProfile(createLocalPublishBackend(me.id), profile(rate))).toMatchObject({ ok: false });
  });
});
