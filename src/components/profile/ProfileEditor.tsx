"use client";

import { useEffect, useMemo, useState } from "react";
import { useRouter } from "next/navigation";
import clsx from "clsx";
import { prepareProfileImagesAction, saveProfileAction } from "@/app/account/profile/actions";
import { Field, inputClass } from "@/components/forms/Field";
import { fieldErrors as zodFieldErrors } from "@/lib/auth/schemas";
import { CREATOR_ROLES, ROLE_LABELS, type CreatorProfile, type CreatorRole } from "@/lib/types";
import { normalizeImageType, validateImageFile } from "@/lib/validation/audio";
import { profileSchema } from "@/lib/validation/profile";
import { uploadToTarget } from "@/lib/upload-client";

type ImageState = { file: File | null; remove: boolean };

/** Edit display name, bio, location, roles, links, avatar, and banner. */
export function ProfileEditor({ profile }: { profile: CreatorProfile }) {
  const router = useRouter();
  const [displayName, setDisplayName] = useState(profile.displayName);
  const [bio, setBio] = useState(profile.bio);
  const [location, setLocation] = useState(profile.location ?? "");
  const [roles, setRoles] = useState<CreatorRole[]>(profile.roles);
  const [links, setLinks] = useState(profile.externalLinks.map((l) => ({ ...l })));
  const [avatar, setAvatar] = useState<ImageState>({ file: null, remove: false });
  const [banner, setBanner] = useState<ImageState>({ file: null, remove: false });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [status, setStatus] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const avatarPreview = useMemo(() => (avatar.file ? URL.createObjectURL(avatar.file) : null), [avatar.file]);
  const bannerPreview = useMemo(() => (banner.file ? URL.createObjectURL(banner.file) : null), [banner.file]);
  useEffect(() => () => void (avatarPreview && URL.revokeObjectURL(avatarPreview)), [avatarPreview]);
  useEffect(() => () => void (bannerPreview && URL.revokeObjectURL(bannerPreview)), [bannerPreview]);
  const shownAvatar = avatarPreview ?? (avatar.remove ? null : profile.avatarUrl);
  const shownBanner = bannerPreview ?? (banner.remove ? null : profile.bannerUrl);

  function pickImage(kind: "avatar" | "banner", file: File | undefined) {
    const set = kind === "avatar" ? setAvatar : setBanner;
    if (!file) return;
    const v = validateImageFile({ type: normalizeImageType(file.type), size: file.size });
    if (!v.ok) return setErrors((e) => ({ ...e, [kind]: v.error }));
    setErrors((e) => ({ ...e, [kind]: "" }));
    set({ file, remove: false });
  }

  async function onSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (busy) return;
    const parsed = profileSchema.safeParse({ displayName, bio, location: location || null, roles, externalLinks: links });
    if (!parsed.success) {
      setErrors(zodFieldErrors(parsed.error));
      return;
    }
    setErrors({});
    setBusy(true);
    try {
      const files = { avatar: avatar.file, banner: banner.file };
      const paths: { avatar?: string; banner?: string } = {};
      if (files.avatar || files.banner) {
        setStatus("Uploading images…");
        const desc = (f: File | null) => (f ? { name: f.name, type: normalizeImageType(f.type), size: f.size } : undefined);
        const prep = await prepareProfileImagesAction({ avatar: desc(files.avatar), banner: desc(files.banner) });
        if (!prep.ok) {
          setErrors({ ...(prep.fieldErrors ?? {}), _form: prep.error });
          setStatus(null);
          return;
        }
        for (const t of prep.targets) {
          const f = files[t.slot as "avatar" | "banner"]!;
          await uploadToTarget(t, f, normalizeImageType(f.type));
          paths[t.slot as "avatar" | "banner"] = t.path;
        }
      }
      setStatus("Saving…");
      const res = await saveProfileAction({
        profile: parsed.data,
        avatar: paths.avatar ?? (avatar.remove ? "remove" : undefined),
        banner: paths.banner ?? (banner.remove ? "remove" : undefined),
      });
      if (!res.ok) {
        setErrors({ ...(res.fieldErrors ?? {}), _form: res.error });
        setStatus(null);
        return;
      }
      router.push(`/u/${res.username}`);
      router.refresh();
    } catch (err) {
      console.error(err);
      setErrors({ _form: "Upload failed. Check your connection and try again." });
      setStatus(null);
    } finally {
      setBusy(false);
    }
  }

  const section = "flex flex-col gap-5 rounded-lg border border-ax-border bg-ax-dark p-5";
  const fileClass =
    "text-xs text-ax-silver file:mr-2 file:rounded-md file:border-0 file:bg-ax-border file:px-2 file:py-1 file:text-xs file:font-semibold file:text-ax-white";

  return (
    <form onSubmit={onSubmit} noValidate className="flex flex-col gap-6" data-testid="profile-editor">
      <section className={section} aria-labelledby="images-h">
        <h2 id="images-h" className="font-display text-lg font-semibold">Avatar and banner</h2>
        <div className="relative h-32 overflow-hidden rounded-md border border-ax-border bg-gradient-to-r from-ax-dark via-ax-black to-ax-dark">
          {shownBanner && (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={shownBanner} alt="Banner preview" className="h-full w-full object-cover" />
          )}
        </div>
        <div className="grid gap-5 sm:grid-cols-2">
          <div className="flex items-center gap-3">
            <div className="font-display grid h-16 w-16 shrink-0 place-items-center overflow-hidden rounded-full border border-ax-border bg-gradient-to-br from-ax-electric to-ax-signal text-2xl font-bold uppercase">
              {shownAvatar ? (
                // eslint-disable-next-line @next/next/no-img-element
                <img src={shownAvatar} alt="Avatar preview" className="h-full w-full object-cover" />
              ) : (
                displayName.slice(0, 1) || "?"
              )}
            </div>
            <Field id="avatar" label="Avatar" error={errors.avatar || undefined} hint="Square JPEG, PNG, or WebP · 5 MB">
              <input id="avatar" type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => pickImage("avatar", e.target.files?.[0])} className={fileClass} />
            </Field>
          </div>
          <Field id="banner" label="Banner" error={errors.banner || undefined} hint="Wide JPEG, PNG, or WebP · 5 MB">
            <input id="banner" type="file" accept="image/jpeg,image/png,image/webp" onChange={(e) => pickImage("banner", e.target.files?.[0])} className={fileClass} />
          </Field>
        </div>
        <div className="flex flex-wrap gap-4 text-xs">
          {(profile.avatarUrl || avatar.file) && (
            <button type="button" onClick={() => setAvatar({ file: null, remove: true })} className="font-semibold text-ax-silver hover:text-ax-white">Remove avatar</button>
          )}
          {(profile.bannerUrl || banner.file) && (
            <button type="button" onClick={() => setBanner({ file: null, remove: true })} className="font-semibold text-ax-silver hover:text-ax-white">Remove banner</button>
          )}
        </div>
      </section>

      <section className={section} aria-labelledby="about-h">
        <h2 id="about-h" className="font-display text-lg font-semibold">About</h2>
        <Field id="displayName" label="Display name" error={errors.displayName}>
          <input id="displayName" value={displayName} maxLength={60} onChange={(e) => setDisplayName(e.target.value)} aria-invalid={!!errors.displayName} className={inputClass} />
        </Field>
        <Field id="bio" label="Bio" error={errors.bio} hint={<span className="tabular">{bio.length}/500</span>}>
          <textarea id="bio" rows={4} maxLength={500} value={bio} onChange={(e) => setBio(e.target.value)} className={inputClass} />
        </Field>
        <Field id="location" label="Location" error={errors.location} hint="City, region, or country (optional)">
          <input id="location" value={location} maxLength={80} onChange={(e) => setLocation(e.target.value)} className={inputClass} />
        </Field>
        <fieldset className="flex flex-col gap-2">
          <legend className="mb-1.5 text-sm font-medium">Roles</legend>
          <div className="flex flex-wrap gap-2">
            {CREATOR_ROLES.map((r) => {
              const on = roles.includes(r);
              return (
                <label key={r} className={clsx("cursor-pointer rounded-full border px-3 py-1.5 text-sm", on ? "border-ax-white bg-ax-white text-ax-black" : "border-ax-border text-ax-silver hover:text-ax-white")}>
                  <input
                    type="checkbox"
                    className="sr-only"
                    checked={on}
                    onChange={() => setRoles((rs) => (on ? rs.filter((x) => x !== r) : [...rs, r]))}
                  />
                  {ROLE_LABELS[r]}
                </label>
              );
            })}
          </div>
        </fieldset>
      </section>

      <section className={section} aria-labelledby="plinks-h">
        <div className="flex items-center justify-between">
          <h2 id="plinks-h" className="font-display text-lg font-semibold">External links</h2>
          <button type="button" disabled={links.length >= 8} onClick={() => setLinks((l) => [...l, { label: "", url: "" }])} className="text-sm font-semibold text-ax-signal hover:underline disabled:opacity-50">
            + Add link
          </button>
        </div>
        {links.length === 0 && <p className="text-sm text-ax-muted">Website, Bandcamp, SoundCloud, store pages (https only).</p>}
        {links.map((l, i) => (
          <div key={i} className="grid gap-2 sm:grid-cols-[1fr_2fr_auto]">
            <input aria-label={`Profile link ${i + 1} label`} placeholder="Label" value={l.label} maxLength={40} aria-invalid={!!errors[`externalLinks.${i}.label`]}
              onChange={(e) => setLinks((ls) => ls.map((x, j) => (j === i ? { ...x, label: e.target.value } : x)))} className={inputClass} />
            <input aria-label={`Profile link ${i + 1} URL`} placeholder="https://" value={l.url} type="url" aria-invalid={!!errors[`externalLinks.${i}.url`]}
              onChange={(e) => setLinks((ls) => ls.map((x, j) => (j === i ? { ...x, url: e.target.value } : x)))} className={inputClass} />
            <button type="button" aria-label={`Remove profile link ${i + 1}`} onClick={() => setLinks((ls) => ls.filter((_, j) => j !== i))} className="rounded-md px-2 text-ax-muted hover:text-ax-white">✕</button>
            {(errors[`externalLinks.${i}.label`] || errors[`externalLinks.${i}.url`]) && (
              <p role="alert" className="text-xs text-status-error sm:col-span-3">{errors[`externalLinks.${i}.url`] ?? errors[`externalLinks.${i}.label`]}</p>
            )}
          </div>
        ))}
      </section>

      {errors._form && (
        <p role="alert" data-testid="profile-error" className="rounded-md border border-status-error/40 bg-status-error/10 px-3 py-2 text-sm text-status-error">{errors._form}</p>
      )}
      <div className="flex items-center justify-end gap-4">
        {status && <p className="text-sm text-ax-silver" aria-live="polite">{status}</p>}
        <button type="submit" disabled={busy} className="rounded-md bg-ax-signal px-5 py-2.5 text-sm font-semibold hover:bg-ax-signal/90 disabled:opacity-60">
          {busy ? "Saving…" : "Save profile"}
        </button>
      </div>
    </form>
  );
}
