import { describe, expect, it } from "vitest";
import { filterDirectory, parseCreatorParams } from "@/lib/creators/queries";
import { profileSchema } from "@/lib/validation/profile";
import type { CreatorDirectoryEntry } from "@/lib/types";

const c = (username: string, roles: CreatorDirectoryEntry["roles"], location: string | null, projectCount: number, createdAt: string): CreatorDirectoryEntry => ({
  id: username, username, displayName: username, bio: "", location, avatarUrl: null, bannerUrl: null, roles,
  externalLinks: [], projectCount, recentCoverUrls: [], createdAt,
});
const list = [
  c("ana", ["producer"], "Austin, TX", 1, "2026-12-01T00:00:00Z"),
  c("ben", ["composer", "producer"], "London, UK", 4, "2026-11-01T00:00:00Z"),
  c("cy", ["vocalist"], null, 0, "2026-12-05T00:00:00Z"),
];

describe("/creators params + filters", () => {
  it("falls back safely on bad params and strips odd characters", () => {
    expect(parseCreatorParams({ role: "ceo", sort: "x", location: "Austin%_*" })).toEqual({ role: null, sort: "projects", location: "Austin" });
    expect(parseCreatorParams({ role: "producer", sort: "newest", location: ["tx", "uk"] })).toEqual({ role: "producer", sort: "newest", location: "tx" });
  });

  it("filters by role and (case-insensitive) location", () => {
    expect(filterDirectory(list, { role: "producer", location: "", sort: "projects" }).map((x) => x.username)).toEqual(["ben", "ana"]);
    expect(filterDirectory(list, { role: null, location: "tx", sort: "projects" }).map((x) => x.username)).toEqual(["ana"]);
  });

  it("sorts by most projects or newest", () => {
    expect(filterDirectory(list, { role: null, location: "", sort: "projects" }).map((x) => x.username)).toEqual(["ben", "ana", "cy"]);
    expect(filterDirectory(list, { role: null, location: "", sort: "newest" }).map((x) => x.username)).toEqual(["cy", "ana", "ben"]);
  });
});

describe("profile editor schema", () => {
  it("trims, de-duplicates roles, and nulls an empty location", () => {
    const p = profileSchema.parse({ displayName: " Ana ", bio: "hi", location: " ", roles: ["producer", "producer"], externalLinks: [] });
    expect(p).toEqual({ displayName: "Ana", bio: "hi", location: null, roles: ["producer"], externalLinks: [] });
  });

  it("enforces the database limits", () => {
    expect(profileSchema.safeParse({ displayName: "" }).success).toBe(false);
    expect(profileSchema.safeParse({ displayName: "a", bio: "x".repeat(501) }).success).toBe(false);
    expect(profileSchema.safeParse({ displayName: "a", roles: ["ceo"] }).success).toBe(false);
    expect(profileSchema.safeParse({ displayName: "a", externalLinks: [{ label: "x", url: "http://insecure.example" }] }).success).toBe(false);
  });
});
