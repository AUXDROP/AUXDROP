/**
 * Read model for the no-Supabase backends: built-in seed projects plus
 * (in "local" mode) projects published to the in-memory store.
 */
import { type CreatorProfile, type ExploreProject, type ProjectDetail } from "../types";
import { SEED_CREATORS, SEED_PROJECTS, seedStemPath } from "../seed/data";
import { getSeedExploreProjects } from "../seed/to-explore";
import { isLocallyHidden, localStore, type LocalProject } from "../local/store";
import { publicStorageUrl } from "../storage-url";

export function seedCreatorProfiles(): CreatorProfile[] {
  return SEED_CREATORS.map((c) => ({
    id: c.id,
    username: c.username,
    displayName: c.displayName,
    bio: c.bio,
    location: c.location,
    avatarUrl: null,
    bannerUrl: null,
    roles: c.roles,
    externalLinks: [],
    openToWork: c.openToWork,
  }));
}

function localProfiles(): CreatorProfile[] {
  return [...localStore().profiles.values()].map((p) => ({
    id: p.id,
    username: p.username,
    displayName: p.displayName,
    bio: p.bio,
    location: p.location,
    avatarUrl: p.avatarPath ? publicStorageUrl("project-artwork", p.avatarPath) : null,
    bannerUrl: p.bannerPath ? publicStorageUrl("project-artwork", p.bannerPath) : null,
    roles: p.roles,
    externalLinks: p.externalLinks,
    openToWork: p.openToWork,
    hourlyRateUsd: p.hourlyRateUsd ?? null,
  }));
}

function localProjectToDetail(p: LocalProject, creators: Map<string, CreatorProfile>): ProjectDetail | null {
  const c = creators.get(p.creatorId);
  if (!c) return null;
  return {
    id: p.id,
    slug: p.slug,
    title: p.title,
    description: p.description,
    category: p.category,
    genres: p.genres,
    bpm: p.bpm,
    aiDisclosure: p.aiDisclosure,
    coverImageUrl: publicStorageUrl("project-artwork", p.coverImagePath),
    createdAt: p.createdAt,
    playsCount: p.playsCount,
    creator: { id: c.id, username: c.username, displayName: c.displayName, roles: c.roles },
    audio: p.audio.map((a) => ({
      id: a.id,
      variant: a.variant,
      label: a.label,
      url: publicStorageUrl(a.bucket ?? "project-audio", a.storagePath),
      mimeType: a.mimeType,
      durationSeconds: a.durationSeconds,
      peaks: a.peaks ?? null,
      loop: a.loop ?? null,
    })),
    credits: p.credits,
    productionNotes: p.productionNotes,
    daw: p.daw,
    externalLinks: p.externalLinks,
    gameAudio: p.gameAudio,
    stemCount: p.stems?.length ?? 0,
    stems: (p.stems ?? [])
      .map((st) => ({
        id: st.id,
        label: st.label,
        url: publicStorageUrl("project-audio", st.storagePath),
        mimeType: st.mimeType,
        durationSeconds: st.durationSeconds,
        sortOrder: st.sortOrder,
        defaultGain: st.defaultGain,
      }))
      .sort((a, b) => a.sortOrder - b.sortOrder),
  };
}

/** All projects visible without Supabase. `includeLocal` is false in "none" mode. */
export function getLocalProjectDetails(includeLocal: boolean): ProjectDetail[] {
  const seedById = new Map(SEED_PROJECTS.map((p) => [p.id, p]));
  const seed: ProjectDetail[] = getSeedExploreProjects().map((p) => ({
    ...p,
    productionNotes: seedById.get(p.id)?.productionNotes ?? "",
    daw: null,
    externalLinks: [],
    stems: (seedById.get(p.id)?.stems ?? []).map((st, i) => ({
      id: `${p.id}:stem${i}`,
      label: st.label,
      url: seedStemPath(p.slug, i),
      mimeType: "audio/flac",
      durationSeconds: st.durationSeconds,
      sortOrder: i,
      defaultGain: null,
    })),
  }));
  const visible = (p: ProjectDetail) => !isLocallyHidden("project", p.id, p.creator.id);
  if (!includeLocal) return seed.filter(visible);
  const creators = new Map([...seedCreatorProfiles(), ...localProfiles()].map((c) => [c.id, c]));
  const local = [...localStore().projects.values()]
    .map((p) => localProjectToDetail(p, creators))
    .filter((p): p is ProjectDetail => p !== null);
  return [...local, ...seed].filter(visible);
}

export function getLocalCreatorProfiles(includeLocal: boolean): CreatorProfile[] {
  const all = includeLocal ? [...seedCreatorProfiles(), ...localProfiles()] : seedCreatorProfiles();
  return all.filter((c) => !isLocallyHidden("profile", c.id));
}

/** Strips detail-only fields so Explore payloads stay small. */
export function toExploreProject(p: ProjectDetail): ExploreProject {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { productionNotes, daw, externalLinks, stems, ...rest } = p;
  return rest;
}
