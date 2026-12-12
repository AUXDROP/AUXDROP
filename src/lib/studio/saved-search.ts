/**
 * Saved searches store a normalized query string: the raw filters are parsed
 * with the same parsers the /creators and /packs pages use, then written back
 * with only the known keys, so nothing else can be stored or linked to.
 */
import { parseCreatorParams, type CreatorParams } from "../creators/queries";
import { packFilterQuery, parsePackFilters } from "../packs/filters";

export const SAVED_SEARCH_SCOPES = ["creators", "packs"] as const;
export type SavedSearchScope = (typeof SAVED_SEARCH_SCOPES)[number];

export function creatorFilterQuery(p: CreatorParams): string {
  const qs = new URLSearchParams();
  if (p.sort !== "projects") qs.set("sort", p.sort);
  if (p.role) qs.set("role", p.role);
  if (p.location) qs.set("location", p.location);
  if (p.openToWork) qs.set("open", "1");
  return qs.toString();
}

function toRecord(query: string): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of new URLSearchParams(query.replace(/^\?/, ""))) if (!(k in out)) out[k] = v;
  return out;
}

/** Canonical query string (no leading "?") for a scope, or "" for no filters. */
export function normalizeSavedQuery(scope: SavedSearchScope, raw: string): string {
  const rec = toRecord(raw.slice(0, 2000));
  const q = scope === "creators" ? creatorFilterQuery(parseCreatorParams(rec)) : packFilterQuery(parsePackFilters(rec)).replace(/^\?/, "");
  return q.slice(0, 500);
}

export function savedSearchHref(scope: SavedSearchScope, query: string): string {
  const q = normalizeSavedQuery(scope, query);
  return q ? `/${scope}?${q}` : `/${scope}`;
}

/** Default name for a saved search, from its filters. */
export function describeSavedQuery(scope: SavedSearchScope, query: string): string {
  const parts = [...new URLSearchParams(normalizeSavedQuery(scope, query))]
    .filter(([k]) => k !== "sort")
    .map(([k, v]) => (v === "1" ? k : v));
  const base = scope === "creators" ? "Creators" : "Packs";
  return (parts.length ? `${base}: ${parts.join(", ")}` : `All ${base.toLowerCase()}`).slice(0, 80);
}
