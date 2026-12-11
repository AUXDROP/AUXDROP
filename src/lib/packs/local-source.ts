/**
 * Pack read model without Supabase: seed packs plus (in "local" mode) packs
 * saved to the in-memory store. Mirrors the RLS rule that hidden packs and
 * packs by hidden creators are not public.
 */
import type { CreatorProfile, PackDetail, PackSummary, ProjectDetail } from "../types";
import { SEED_PACKS, seedCoverPath, seedStoreUrl } from "../seed/data";
import { isLocallyHidden, localStore, type LocalPack } from "../local/store";
import { getLocalCreatorProfiles, getLocalProjectDetails } from "../projects/local-source";
import { publicStorageUrl } from "../storage-url";

function seedAsLocal(): LocalPack[] {
  return SEED_PACKS.map((p) => ({
    id: p.id,
    creatorId: p.creatorId,
    slug: p.slug,
    title: p.title,
    summary: p.summary,
    description: p.description,
    category: p.category,
    coverImagePath: seedCoverPath(p.coverFrom),
    storeUrl: seedStoreUrl(p.slug),
    priceLabel: p.priceLabel,
    licenseType: p.licenseType,
    licenseNotes: p.licenseNotes,
    aiDisclosure: p.aiDisclosure,
    fileCount: p.fileCount,
    fileFormats: p.fileFormats,
    sampleRateHz: p.sampleRateHz,
    bitDepth: p.bitDepth,
    loopable: p.loopable,
    ucsNamed: p.ucsNamed,
    itemIds: p.itemIds,
    deliverables: [],
    createdAt: p.createdAt,
    updatedAt: p.createdAt,
  }));
}

export function localPackToDetail(
  p: LocalPack,
  creators: Map<string, CreatorProfile>,
  projects: Map<string, ProjectDetail>,
): PackDetail | null {
  const c = creators.get(p.creatorId);
  if (!c) return null;
  const items = p.itemIds.map((id) => projects.get(id)).filter((x): x is ProjectDetail => !!x);
  return {
    id: p.id,
    slug: p.slug,
    title: p.title,
    summary: p.summary,
    description: p.description,
    category: p.category,
    coverImageUrl: publicStorageUrl("project-artwork", p.coverImagePath),
    coverImagePath: p.coverImagePath,
    storeUrl: p.storeUrl,
    priceLabel: p.priceLabel,
    priceCents: p.priceCents ?? null,
    licenseType: p.licenseType,
    licenseNotes: p.licenseNotes,
    aiDisclosure: p.aiDisclosure,
    fileCount: p.fileCount,
    fileFormats: p.fileFormats,
    sampleRateHz: p.sampleRateHz,
    bitDepth: p.bitDepth,
    loopable: p.loopable,
    ucsNamed: p.ucsNamed,
    createdAt: p.createdAt,
    creator: { id: c.id, username: c.username, displayName: c.displayName, roles: c.roles },
    creatorOpenToWork: c.openToWork,
    itemCount: items.length,
    items,
    itemIds: p.itemIds,
    deliverables: [...p.deliverables].sort((a, b) => a.target.localeCompare(b.target)),
  };
}

/** All public packs without Supabase. `includeLocal` is false in "none" mode. */
export function getLocalPackDetails(includeLocal: boolean): PackDetail[] {
  const creators = new Map(getLocalCreatorProfiles(includeLocal).map((c) => [c.id, c]));
  const projects = new Map(getLocalProjectDetails(includeLocal).map((p) => [p.id, p]));
  const all = includeLocal ? [...localStore().packs.values(), ...seedAsLocal()] : seedAsLocal();
  return all
    .filter((p) => !isLocallyHidden("pack", p.id, p.creatorId))
    .map((p) => localPackToDetail(p, creators, projects))
    .filter((p): p is PackDetail => p !== null && p.itemCount > 0);
}

/** Drops detail-only fields for list pages. */
export function toPackSummary(p: PackDetail): PackSummary & { creatorOpenToWork: boolean } {
  // eslint-disable-next-line @typescript-eslint/no-unused-vars
  const { description, licenseNotes, items, itemIds, coverImagePath, ...rest } = p;
  return rest;
}
