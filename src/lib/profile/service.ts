/**
 * Profile editor rules (backend-agnostic). Avatar and banner images go to the
 * creator's own folder in project-artwork via signed upload targets, are
 * verified from their bytes, and replaced images are deleted after saving.
 */
import { randomBytes } from "node:crypto";
import { fieldErrors } from "../auth/schemas";
import { storagePaths, validateImageFile } from "../validation/audio";
import { prepareProfileImagesSchema, saveProfileSchema } from "../validation/profile";
import { ARTWORK_BUCKET, verifyStoredImage, type PublishBackend, type Result, type UploadTarget } from "../publish/service";

const isOwnProfileImage = (uid: string, path: string, kind: "avatar" | "banner") =>
  path.startsWith(`${uid}/profile-${kind}-`) && !path.includes("..") && path.split("/").length === 2;

export async function prepareProfileImages(backend: PublishBackend, raw: unknown): Promise<Result<{ targets: UploadTarget[] }>> {
  const parsed = prepareProfileImagesSchema.safeParse(raw);
  if (!parsed.success) {
    const fe = fieldErrors(parsed.error);
    return { ok: false, error: Object.values(fe)[0] ?? "Check your images.", fieldErrors: fe };
  }
  const entries: Omit<UploadTarget, "token" | "uploadUrl">[] = [];
  const types: string[] = [];
  for (const kind of ["avatar", "banner"] as const) {
    const f = parsed.data[kind];
    if (!f) continue;
    const v = validateImageFile(f);
    if (!v.ok) return { ok: false, error: v.error, fieldErrors: { [kind]: v.error } };
    entries.push({
      slot: kind,
      bucket: ARTWORK_BUCKET,
      path: storagePaths.artwork(backend.userId, `profile-${kind}-${randomBytes(4).toString("hex")}-${f.name}`),
    });
    types.push(f.type);
  }
  if (!backend.checkRateLimit()) return { ok: false, error: "You've hit the hourly upload limit. Try again later." };
  const logged = await backend.logUploads(entries);
  if (!logged.ok) return logged;
  return { ok: true, targets: await backend.createUploadTargets(entries, types) };
}

export async function saveProfile(backend: PublishBackend, raw: unknown): Promise<Result<object>> {
  const parsed = saveProfileSchema.safeParse(raw);
  if (!parsed.success) {
    const fe = fieldErrors(parsed.error);
    return { ok: false, error: Object.values(fe)[0] ?? "Check the form.", fieldErrors: fe };
  }
  const { profile, avatar, banner } = parsed.data;
  const uid = backend.userId;
  const uploaded = [avatar, banner].filter((p): p is string => !!p && p !== "remove");
  const cleanup = () => backend.remove(ARTWORK_BUCKET, uploaded).catch(() => {});

  for (const [kind, path] of [["avatar", avatar], ["banner", banner]] as const) {
    if (!path || path === "remove") continue;
    if (!isOwnProfileImage(uid, path, kind)) {
      await cleanup();
      return { ok: false, error: "Image upload not found. Please try again.", fieldErrors: { [kind]: "Upload not found" } };
    }
    const v = await verifyStoredImage(backend, path, kind === "avatar" ? "Avatar" : "Banner");
    if (!v.ok) {
      await cleanup();
      return { ok: false, error: v.error, fieldErrors: { [kind]: v.error } };
    }
  }

  const res = await backend.updateProfile({
    display_name: profile.displayName,
    bio: profile.bio,
    location: profile.location,
    roles: profile.roles,
    external_links: profile.externalLinks,
    open_to_work: profile.openToWork,
    hourly_rate_usd: profile.hourlyRateUsd,
    ...(avatar ? { avatar_url: avatar === "remove" ? null : avatar } : {}),
    ...(banner ? { banner_url: banner === "remove" ? null : banner } : {}),
  });
  if (!res.ok) {
    await cleanup();
    return res;
  }
  // Delete images that were replaced or removed (only ones in the creator's own folder).
  const old: string[] = [];
  if (avatar && res.previous.avatar && res.previous.avatar !== avatar && res.previous.avatar.startsWith(`${uid}/`)) old.push(res.previous.avatar);
  if (banner && res.previous.banner && res.previous.banner !== banner && res.previous.banner.startsWith(`${uid}/`)) old.push(res.previous.banner);
  if (old.length) await backend.remove(ARTWORK_BUCKET, old).catch(() => {});
  return { ok: true };
}
