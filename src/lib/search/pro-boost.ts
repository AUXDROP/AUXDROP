/**
 * Creator Pro priority placement (pure, shared by the Supabase and local read
 * models). Mirrors migration 20261216000000_creator_pro_perks.sql:
 *   * search: a Pro creator's match gets +0.1, only after it already passes the
 *     0.5 match threshold, so Pro never brings in a weak match and a clearly
 *     better non-Pro match still ranks first;
 *   * directory ("projects" sort) and the studio page: Pro creators first, and
 *     everyone keeps their usual order inside each group.
 */
import { SEARCH_THRESHOLD } from "./fuzzy";

export const PRO_SEARCH_BOOST = 0.1;

/** Boosted score, or null when the match doesn't pass the threshold on its own. */
export function boostedScore(score: number, pro: boolean): number | null {
  if (!(score > SEARCH_THRESHOLD)) return null;
  return pro ? score + PRO_SEARCH_BOOST : score;
}

/** Stable partition: Pro first, original order kept inside each group. */
export function proFirst<T>(list: T[], isPro: (x: T) => boolean): T[] {
  return [...list.filter((x) => isPro(x)), ...list.filter((x) => !isPro(x))];
}
