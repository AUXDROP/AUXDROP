import { describe, expect, it } from "vitest";
import { filterDirectory, parseCreatorParams } from "@/lib/creators/queries";
import { profileSchema } from "@/lib/validation/profile";
import type { CreatorDirectoryEntry } from "@/lib/types";

const c = (
  username: string,
  roles: CreatorDirectoryEntry["roles"],
  location: string | null,
  projectCount: number,
  createdAt: string,
  openToWork = false,
): CreatorDirectoryEntry => ({
  id: username, username, displayName: username, bio: "", location, avatarUrl: null, bannerUrl: null, roles,
  externalLinks: [], projectCount, recentCoverUrls: [], createdAt, openToWork,
});
const list = [
  c("ana", ["sound_designer"], "Austin, TX", 1, "2026-12-01T00:00:00Z", true),
  c("ben", ["composer", "sound_designer"], "London, UK", 4, "2026-11-01T00:00:00Z"),
  c("cy", ["foley_artist"], null, 0, "2026-12-05T00:00:00Z", true),
];

describe("/creators params + filters", () => {
  it("falls back safely on bad params and strips odd characters", () => {
    expect(parseCreatorParams({ role: "ceo", sort: "x", location: "Austin%_*", open: "yes" })).toEqual({ role: null, sort: "projects", location: "Austin", openToWork: false });
    expect(parseCreatorParams({ role: "audio_implementer", sort: "newest", location: ["tx", "uk"], open: "1" })).toEqual({ role: "audio_implementer", sort: "newest", location: "tx", openToWork: true });
  });

  it("filters by role and (case-insensitive) location", () => {
    expect(filterDirectory(list, { role: "sound_designer", location: "", openToWork: false, sort: "projects" }).map((x) => x.username)).toEqual(["ben", "ana"]);
    expect(filterDirectory(list, { role: null, location: "tx", openToWork: false, sort: "projects" }).map((x) => x.username)).toEqual(["ana"]);
  });

  it("filters to creators who are open to work", () => {
    expect(filterDirectory(list, { role: null, location: "", openToWork: true, sort: "projects" }).map((x) => x.username)).toEqual(["ana", "cy"]);
    expect(filterDirectory(list, { role: "foley_artist", location: "", openToWork: true, sort: "projects" }).map((x) => x.username)).toEqual(["cy"]);
  });

  it("sorts by most projects or newest", () => {
    expect(filterDirectory(list, { role: null, location: "", openToWork: false, sort: "projects" }).map((x) => x.username)).toEqual(["ben", "ana", "cy"]);
    expect(filterDirectory(list, { role: null, location: "", openToWork: false, sort: "newest" }).map((x) => x.username)).toEqual(["cy", "ana", "ben"]);
  });
});

describe("profile editor schema", () => {
  it("trims, de-duplicates roles, and nulls an empty location", () => {
    const p = profileSchema.parse({ displayName: " Ana ", bio: "hi", location: " ", roles: ["producer", "producer"], externalLinks: [] });
    expect(p).toEqual({ displayName: "Ana", bio: "hi", location: null, roles: ["producer"], externalLinks: [], openToWork: false, hourlyRateUsd: null });
    expect(profileSchema.parse({ displayName: "Ana", roles: ["audio_implementer"], openToWork: true })).toMatchObject({ roles: ["audio_implementer"], openToWork: true });
  });

  it("enforces the database limits", () => {
    expect(profileSchema.safeParse({ displayName: "" }).success).toBe(false);
    expect(profileSchema.safeParse({ displayName: "a", bio: "x".repeat(501) }).success).toBe(false);
    expect(profileSchema.safeParse({ displayName: "a", roles: ["ceo"] }).success).toBe(false);
    expect(profileSchema.safeParse({ displayName: "a", externalLinks: [{ label: "x", url: "http://insecure.example" }] }).success).toBe(false);
  });
});
