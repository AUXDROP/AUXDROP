/**
 * Trigram fuzzy matching for the no-Supabase backends. Mirrors the scoring in
 * search_catalog() (supabase/migrations/20261207110000_slice3_challenges_creators_search.sql):
 * pg_trgm-style trigrams, substring hits score high, typos still match.
 */

/** pg_trgm trigrams: lowercase alphanumeric words padded with two leading spaces and one trailing. */
export function trigrams(text: string): Set<string> {
  const out = new Set<string>();
  for (const word of text.toLowerCase().split(/[^\p{L}\p{N}]+/u)) {
    if (!word) continue;
    const padded = `  ${word} `;
    for (let i = 0; i + 3 <= padded.length; i++) out.add(padded.slice(i, i + 3));
  }
  return out;
}

/** Share of the query's trigrams found in the text (close to pg_trgm word_similarity for short queries). */
export function wordSimilarity(query: string, text: string): number {
  const q = trigrams(query);
  if (q.size === 0) return 0;
  const t = trigrams(text);
  let common = 0;
  for (const g of q) if (t.has(g)) common++;
  return common / q.size;
}

export const SEARCH_THRESHOLD = 0.5;
export const MIN_QUERY_LENGTH = 2;

/** Normalises a user query the same way the SQL does (trim, lowercase, 80 chars). */
export function normalizeQuery(q: string): string {
  return q.slice(0, 80).trim().toLowerCase();
}

/**
 * Score a record: each field is [text, weight]. A substring hit counts as the
 * field's weight, otherwise trigram similarity × weight. Returns the best field.
 */
export function scoreFields(query: string, fields: [string | null | undefined, number][]): number {
  const q = normalizeQuery(query);
  if (q.length < MIN_QUERY_LENGTH) return 0;
  let best = 0;
  for (const [raw, weight] of fields) {
    if (!raw) continue;
    const text = raw.toLowerCase();
    const s = text.includes(q) ? weight : wordSimilarity(q, text) * weight;
    if (s > best) best = s;
  }
  return best;
}
