import type { Challenge, CreatorProfile, ExploreProject, PackDetail, ProjectCategory, ProjectDetail } from "../types";
import { CATEGORY_LABELS, ROLE_LABELS } from "../types";
import { absoluteUrl, SITE_DESCRIPTION, SITE_NAME } from "./metadata";

/*
 * schema.org JSON-LD builders. Pure functions of public page data, so they can
 * be unit-tested. They never include plays, likes, follower counts, or other
 * engagement numbers: real accounts don't have those yet, and the sample
 * showcase numbers must not reach search engines as facts.
 */

type Json = Record<string, unknown>;

const ORG_ID = () => absoluteUrl("/#organization");
const SITE_ID = () => absoluteUrl("/#website");

/** "PT3M25S" style duration for schema.org. */
export function isoDuration(totalSeconds: number): string | undefined {
  if (!Number.isFinite(totalSeconds) || totalSeconds <= 0) return undefined;
  const s = Math.round(totalSeconds);
  const h = Math.floor(s / 3600);
  const m = Math.floor((s % 3600) / 60);
  const sec = s % 60;
  return `PT${h ? `${h}H` : ""}${m ? `${m}M` : ""}${sec || (!h && !m) ? `${sec}S` : ""}`;
}

function abs(url: string | null | undefined): string | undefined {
  if (!url) return undefined;
  return /^https?:\/\//.test(url) ? url : absoluteUrl(url);
}

export function organizationJsonLd(): Json {
  return {
    "@context": "https://schema.org",
    "@type": "Organization",
    "@id": ORG_ID(),
    name: SITE_NAME,
    url: absoluteUrl("/"),
    logo: absoluteUrl("/icons/auxdrop_original_icon.svg"),
    description: SITE_DESCRIPTION,
  };
}

/** WebSite with a sitelinks search box pointing at /search. */
export function websiteJsonLd(): Json {
  return {
    "@context": "https://schema.org",
    "@type": "WebSite",
    "@id": SITE_ID(),
    name: SITE_NAME,
    url: absoluteUrl("/"),
    description: SITE_DESCRIPTION,
    publisher: { "@id": ORG_ID() },
    inLanguage: "en",
    potentialAction: {
      "@type": "SearchAction",
      target: { "@type": "EntryPoint", urlTemplate: `${absoluteUrl("/search")}?q={search_term_string}` },
      "query-input": "required name=search_term_string",
    },
  };
}

function personRef(c: { username: string; displayName: string }): Json {
  return { "@type": "Person", name: c.displayName, alternateName: `@${c.username}`, url: absoluteUrl(`/u/${c.username}`) };
}

export function breadcrumbJsonLd(items: { name: string; path: string }[]): Json {
  return {
    "@context": "https://schema.org",
    "@type": "BreadcrumbList",
    itemListElement: items.map((it, i) => ({ "@type": "ListItem", position: i + 1, name: it.name, item: absoluteUrl(it.path) })),
  };
}

/** Music projects are MusicRecordings; SFX, UI, ambience, foley, and implementation work are AudioObjects. */
export function isMusicCategory(c: ProjectCategory): boolean {
  return c === "game_music" || c === "adaptive_music";
}

/** A project page by its creator, with credits as contributors (MusicRecording or AudioObject). */
export function projectJsonLd(p: ProjectDetail): Json {
  const music = isMusicCategory(p.category);
  const primary = p.audio.find((a) => a.variant === "primary") ?? p.audio[0];
  const contributors = p.credits
    .filter((c) => c.creditedUsername !== p.creator.username)
    .map((c) => ({
      "@type": "Person",
      name: c.creditedName,
      ...(c.creditedUsername ? { url: absoluteUrl(`/u/${c.creditedUsername}`) } : {}),
      description: c.roleLabel,
    }));
  const keywords = [
    CATEGORY_LABELS[p.category],
    ...p.genres,
    ...(p.daw ? [p.daw] : []),
    ...p.gameAudio.toolsUsed,
    ...(p.gameAudio.gameTitle ? [p.gameAudio.gameTitle] : []),
  ];
  return {
    "@context": "https://schema.org",
    "@type": music ? "MusicRecording" : "AudioObject",
    "@id": absoluteUrl(`/projects/${p.slug}#recording`),
    name: p.title,
    url: absoluteUrl(`/projects/${p.slug}`),
    description: p.description || undefined,
    image: abs(p.coverImageUrl),
    datePublished: p.createdAt,
    genre: p.genres.length ? p.genres : CATEGORY_LABELS[p.category],
    keywords: keywords.join(", "),
    duration: primary ? isoDuration(primary.durationSeconds) : undefined,
    ...(music ? { byArtist: personRef(p.creator) } : { creator: personRef(p.creator) }),
    ...(contributors.length ? { contributor: contributors } : {}),
    ...(primary && !music ? { contentUrl: abs(primary.url), encodingFormat: primary.mimeType } : {}),
    ...(primary && music
      ? { audio: { "@type": "AudioObject", contentUrl: abs(primary.url), encodingFormat: primary.mimeType, duration: isoDuration(primary.durationSeconds) } }
      : {}),
    isPartOf: { "@id": SITE_ID() },
  };
}

/** A creator profile page (ProfilePage → Person) with their recent projects. */
export function creatorJsonLd(profile: CreatorProfile, projects: ExploreProject[]): Json {
  return {
    "@context": "https://schema.org",
    "@type": "ProfilePage",
    url: absoluteUrl(`/u/${profile.username}`),
    isPartOf: { "@id": SITE_ID() },
    mainEntity: {
      "@type": "Person",
      name: profile.displayName,
      alternateName: `@${profile.username}`,
      identifier: profile.username,
      url: absoluteUrl(`/u/${profile.username}`),
      description: profile.bio || undefined,
      image: abs(profile.avatarUrl),
      jobTitle: profile.roles.length ? profile.roles.map((r) => ROLE_LABELS[r]).join(", ") : undefined,
      ...(profile.location ? { homeLocation: { "@type": "Place", name: profile.location } } : {}),
      ...(profile.externalLinks.length ? { sameAs: profile.externalLinks.map((l) => l.url) } : {}),
    },
    ...(projects.length
      ? {
          hasPart: projects.slice(0, 12).map((p) => ({
            "@type": isMusicCategory(p.category) ? "MusicRecording" : "AudioObject",
            name: p.title,
            url: absoluteUrl(`/projects/${p.slug}`),
            image: abs(p.coverImageUrl),
          })),
        }
      : {}),
  };
}

/** A challenge (game audio brief) as an online Event organized by AUXDROP. */
export function challengeJsonLd(c: Challenge): Json {
  const url = absoluteUrl(`/challenges/${c.slug}`);
  return {
    "@context": "https://schema.org",
    "@type": "Event",
    name: c.title,
    description: c.prompt,
    url,
    image: abs(c.coverImageUrl),
    startDate: c.startsAt,
    endDate: c.endsAt,
    eventStatus: "https://schema.org/EventScheduled",
    eventAttendanceMode: "https://schema.org/OnlineEventAttendanceMode",
    location: { "@type": "VirtualLocation", url },
    organizer: { "@type": "Organization", name: SITE_NAME, url: absoluteUrl("/") },
    keywords: CATEGORY_LABELS[c.category],
  };
}

/**
 * A pack page: a CreativeWork collection of its preview recordings. No price,
 * offers, or engine-compatibility claims (the creator's store sets prices, and
 * creator-tested labels are not AUXDROP facts).
 */
export function packJsonLd(pack: PackDetail): Json {
  return {
    "@context": "https://schema.org",
    "@type": "CreativeWork",
    "@id": absoluteUrl(`/packs/${pack.slug}#pack`),
    name: pack.title,
    description: pack.summary || pack.description || undefined,
    url: absoluteUrl(`/packs/${pack.slug}`),
    image: abs(pack.coverImageUrl),
    genre: CATEGORY_LABELS[pack.category],
    creator: personRef(pack.creator),
    dateCreated: pack.createdAt,
    isPartOf: { "@id": SITE_ID() },
    hasPart: pack.items.map((i) => ({
      "@type": isMusicCategory(i.category) ? "MusicRecording" : "AudioObject",
      name: i.title,
      url: absoluteUrl(`/projects/${i.slug}`),
    })),
  };
}
