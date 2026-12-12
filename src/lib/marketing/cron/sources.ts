/**
 * Pure parsers for the in-app lead monitors (ported from the n8n workflows).
 * They turn Reddit search results and itch.io RSS items into raw leads; the
 * app then classifies, dedupes and stores them (ingestLeads in ../service.ts).
 * Only public post / listing data is read. No emails, no profile scraping.
 */
import type { RawLead } from "../types";

/** Subreddits and search terms the Reddit monitor watches. Edit here and deploy to change them. */
export const REDDIT_SUBREDDITS = ["GameAudio", "gamedev", "Unity3D", "unrealengine", "indiegames"] as const;
export const REDDIT_QUERY = [
  '"unity audio"',
  '"audio import"',
  '"loop seam"',
  '"looping seam"',
  '"seamless loop"',
  '"loop point"',
  '"asset store fee"',
  '"asset store commission"',
  '"fmod bank"',
  '"fmod template"',
  '"wwise soundbank"',
  '"game sound pricing"',
  '"sound designer rates"',
  '"how much to charge"',
  '"looking for a sound designer"',
  '"looking for a composer"',
].join(" OR ");

/** itch.io's public RSS feeds for new audio game assets (add `.xml` to any itch.io browse URL to watch another tag). */
export const ITCH_FEEDS = [
  "https://itch.io/game-assets/newest/tag-sound-effects.xml",
  "https://itch.io/game-assets/newest/tag-music.xml",
] as const;

/** Posts older than this are ignored (the jobs run daily; dedupe handles the overlap). */
export const REDDIT_MAX_AGE_HOURS = 48;
export const ITCH_MAX_AGE_HOURS = 72;

interface RedditPost {
  name?: string;
  permalink?: string;
  title?: string;
  selftext?: string;
  author?: string;
  subreddit?: string;
  created_utc?: number;
  locked?: boolean;
  archived?: boolean;
  over_18?: boolean;
  removed_by_category?: string | null;
}

/** Reddit search listing → raw leads. Skips locked, archived, NSFW, removed and deleted posts, and old ones. */
export function redditListingToLeads(listing: unknown, now = Date.now()): RawLead[] {
  const children = (listing as { data?: { children?: { data?: RedditPost }[] } })?.data?.children ?? [];
  const cutoff = now / 1000 - REDDIT_MAX_AGE_HOURS * 3600;
  const out: RawLead[] = [];
  for (const child of children) {
    const p = child?.data;
    if (!p || p.locked || p.archived || p.over_18 || p.removed_by_category) continue;
    if (!p.name || !p.permalink || !p.author || p.author === "[deleted]") continue;
    if (typeof p.created_utc !== "number" || p.created_utc < cutoff) continue;
    out.push({
      source: "reddit",
      externalId: p.name.slice(0, 200),
      url: `https://www.reddit.com${p.permalink}`.slice(0, 500),
      title: (p.title ?? "").slice(0, 1000),
      text: (p.selftext ?? "").slice(0, 4000),
      author: p.author.slice(0, 100),
      authorUrl: `https://www.reddit.com/user/${encodeURIComponent(p.author)}`,
      community: p.subreddit ? `r/${p.subreddit}`.slice(0, 100) : null,
      postedAt: new Date(p.created_utc * 1000).toISOString(),
    });
  }
  return out;
}

export interface RssItem {
  title: string;
  link: string;
  description: string;
  pubDate: string;
}

function decodeXml(s: string): string {
  return s
    .replace(/<!\[CDATA\[([\s\S]*?)\]\]>/g, "$1")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;|&#39;/g, "'")
    .replace(/&#(\d+);/g, (_, n: string) => String.fromCodePoint(Math.min(Number(n), 0x10ffff)))
    .replace(/&amp;/g, "&")
    .trim();
}

function tag(block: string, name: string): string {
  const m = new RegExp(`<${name}(?:\\s[^>]*)?>([\\s\\S]*?)</${name}>`, "i").exec(block);
  return m ? decodeXml(m[1] ?? "") : "";
}

/** Minimal RSS 2.0 reader (title, link, description, pubDate); enough for itch.io's feeds. */
export function parseRssItems(xml: string, max = 100): RssItem[] {
  const items: RssItem[] = [];
  const re = /<item(?:\s[^>]*)?>([\s\S]*?)<\/item>/gi;
  for (let m = re.exec(xml); m && items.length < max; m = re.exec(xml)) {
    const block = m[1] ?? "";
    items.push({ title: tag(block, "title"), link: tag(block, "link"), description: tag(block, "description"), pubDate: tag(block, "pubDate") });
  }
  return items;
}

const ITCH_PAGE = /^https:\/\/([a-z0-9-]+)\.itch\.io\/[^\s]*$/i;

/** itch.io RSS items → raw leads. Only the public listing (title, description, page link). */
export function itchItemsToLeads(items: RssItem[], now = Date.now()): RawLead[] {
  const cutoff = now - ITCH_MAX_AGE_HOURS * 3600 * 1000;
  const seen = new Set<string>();
  const out: RawLead[] = [];
  for (const it of items) {
    const link = it.link.trim().replace(/^http:/i, "https:");
    const m = ITCH_PAGE.exec(link);
    if (!m || link.length > 200 || seen.has(link)) continue;
    const posted = Date.parse(it.pubDate);
    if (Number.isFinite(posted) && posted < cutoff) continue;
    seen.add(link);
    const sub = m[1]!.toLowerCase();
    out.push({
      source: "itch",
      externalId: link,
      url: link,
      title: it.title.slice(0, 1000),
      text: it.description.slice(0, 4000),
      author: sub,
      authorUrl: `https://${sub}.itch.io`,
      community: "itch.io game assets",
      postedAt: Number.isFinite(posted) ? new Date(posted).toISOString() : null,
    });
  }
  return out;
}
