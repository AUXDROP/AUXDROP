/**
 * Relevance rules for public posts and listings the workflows find. Pure, so
 * the n8n flows stay simple (they send raw text) and the rules are tested here.
 *
 * A post is kept only when it matches at least one phrase below; everything
 * else is dropped as "irrelevant" and never stored.
 */
import type { LeadAudience, LeadSignal, LeadSource } from "./types";

interface SignalRule {
  signal: LeadSignal;
  audience: LeadAudience;
  weight: number;
  phrases: RegExp[];
}

// Phrases come from the architecture doc's monitored keywords, widened to how people actually write them.
const RULES: SignalRule[] = [
  {
    signal: "packaging",
    audience: "creator",
    weight: 30,
    phrases: [
      /unity (audio )?import(er| settings)?/i,
      /audio import settings/i,
      /\.?unitypackage/i,
      /fmod (bank|template|project|event)s?( export)?/i,
      /wwise (sound ?bank|project|import)/i,
      /godot (audio|sound) import/i,
      /unreal (sound|audio) (cue|import)|metasounds?/i,
      /vorbis (quality|settings|compression)/i,
      /(audio|sound) (compression|load type|streaming) settings/i,
      /package (my |the )?(sounds?|sfx|audio) for (unity|unreal|godot)/i,
    ],
  },
  {
    signal: "loop_seams",
    audience: "creator",
    weight: 30,
    phrases: [
      /loop(ing)? seams?/i,
      /(click|pop|gap)s? (at|when|on) (the )?loop/i,
      /seamless loop/i,
      /loop points?/i,
      /gapless (loop|playback)/i,
    ],
  },
  {
    signal: "fees",
    audience: "creator",
    weight: 25,
    phrases: [
      /asset store (fee|cut|commission|revenue)/i,
      /\b(30|50) ?% (cut|fee|commission)/i,
      /(marketplace|platform) (fee|cut)s?/i,
      /fab (fee|cut|revenue)/i,
      /revenue share/i,
      /where (to|should i) sell (my )?(sound|sfx|audio|music)/i,
    ],
  },
  {
    signal: "pricing",
    audience: "creator",
    weight: 25,
    phrases: [
      /(freelance )?game (sound|audio) pricing/i,
      /how much (should i|to|do you) charge/i,
      /(sound design(er)?|composer|audio) rates?\b/i,
      /pric(e|ing) (my |a )?(sfx|sound|audio) pack/i,
    ],
  },
  {
    signal: "hiring",
    audience: "studio",
    weight: 25,
    phrases: [
      /\[hiring\]/i,
      /looking for (a )?(sound designer|composer|audio (designer|person))/i,
      /need (a )?(composer|sound designer|sfx|sound effects|music) for (my|our) game/i,
      /hiring (a )?(sound|audio|composer)/i,
    ],
  },
  {
    signal: "for_hire",
    audience: "creator",
    weight: 20,
    phrases: [
      /\[for hire\]/i,
      /(sound design|audio|composer) (reel|portfolio|showreel)/i,
      /available for (freelance|commissions?|work)/i,
      /open to (work|commissions)/i,
    ],
  },
];

const AUDIO_PACK = /\b(wav|sfx|sound effects?|sound pack|audio pack|foley|ambien(ce|t)|ui sounds?|music loops?)\b/i;
const ENGINE_PACKAGED = /unitypackage|\.uasset|unreal (project|plugin)|fmod (bank|project)|wwise|godot (project|plugin|addon)/i;

export interface Classification {
  signal: LeadSignal;
  audience: LeadAudience;
  matchedKeywords: string[];
  score: number;
}

/** Classify a post or listing; null when it isn't relevant enough to store. */
export function classifyLead(source: LeadSource, title: string, text: string): Classification | null {
  const hay = `${title}\n${text}`;
  let best: { rule: SignalRule; hits: string[] } | null = null;
  const all: string[] = [];
  for (const rule of RULES) {
    const hits: string[] = [];
    for (const re of rule.phrases) {
      const m = hay.match(re);
      if (m) hits.push(m[0].toLowerCase().trim());
    }
    all.push(...hits);
    if (hits.length && (!best || hits.length * rule.weight > best.hits.length * best.rule.weight)) best = { rule, hits };
  }

  if (source === "itch") {
    // itch.io: new audio packs shipped as raw files without engine-ready project files.
    const isAudio = AUDIO_PACK.test(hay);
    if (isAudio && !ENGINE_PACKAGED.test(hay)) {
      const kw = hay.match(AUDIO_PACK)?.[0].toLowerCase() ?? "audio pack";
      return { signal: "unbundled_pack", audience: "creator", matchedKeywords: dedupe([kw, ...all]), score: clamp(40 + all.length * 10) };
    }
    // A listing that already ships engine project files (or isn't audio) isn't a lead.
    return null;
  }

  if (source === "discord" && !best) {
    // Discord intake only reads #for-hire / #portfolio style channels: a post with an audio reel link counts.
    if (/soundcloud\.com|bandcamp\.com|drive\.google\.com|youtu\.?be|vimeo\.com/i.test(hay)) {
      return { signal: "for_hire", audience: "creator", matchedKeywords: ["portfolio link"], score: 35 };
    }
    return null;
  }

  if (!best) return null;
  const score = clamp(best.rule.weight + (best.hits.length - 1) * 15 + (all.length - best.hits.length) * 5 + (title.match(/\?/) ? 5 : 0));
  return { signal: best.rule.signal, audience: best.rule.audience, matchedKeywords: dedupe(all).slice(0, 20), score };
}

const clamp = (n: number) => Math.max(0, Math.min(100, Math.round(n)));
const dedupe = (xs: string[]) => [...new Set(xs)];

/** Plain text excerpt for review (HTML and markdown links stripped, whitespace collapsed). */
export function toExcerpt(text: string, max = 1000): string {
  const plain = text
    .replace(/<[^>]*>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&amp;/g, "&")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&#39;/g, "'")
    .replace(/\s+/g, " ")
    .trim();
  return plain.length > max ? `${plain.slice(0, max - 1).trimEnd()}…` : plain;
}

/**
 * A handle as the opt-out list stores it: lowercase, no "@" / "u/" prefix.
 * Profile links are reduced to the handle (reddit.com/user/x, x.itch.io).
 * Mirrors public.normalize_marketing_handle() plus URL parsing.
 */
export function normalizeHandle(input: string | null | undefined): string | null {
  let v = (input ?? "").trim();
  if (!v) return null;
  const urlish = /^https?:\/\//i.test(v) ? v : /^[\w.-]+\.(com|io|net|org|gg)\//i.test(v) || /\.itch\.io\/?$/i.test(v) ? `https://${v}` : null;
  if (urlish) {
    try {
      const u = new URL(urlish);
      const host = u.hostname.toLowerCase();
      const parts = u.pathname.split("/").filter(Boolean);
      if (host.endsWith(".itch.io")) v = host.slice(0, -".itch.io".length);
      else if (host.endsWith("reddit.com") && (parts[0] === "user" || parts[0] === "u") && parts[1]) v = parts[1];
      else if (parts.length) v = parts[parts.length - 1] ?? v;
    } catch {
      /* keep as typed */
    }
  }
  let out = v.trim().toLowerCase();
  for (let prev = ""; prev !== out; ) {
    prev = out;
    out = out.replace(/^(@|\/?u\/|\/?user\/)/, "").trim();
  }
  out = out.slice(0, 200).trim();
  return out || null;
}
