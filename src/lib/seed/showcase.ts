/**
 * Showcase numbers and imagery for the SAMPLE content only (seed creators,
 * projects, and challenges), so the demo matches the Dec 2026 UI mockups.
 *
 * Decision (project owner, 2026-12-08): show the mockups' sample stats,
 * badges, and leaderboards on demo content for now. Everything is keyed by
 * seed id / username / slug, so real accounts and real projects never get
 * these values: their stats rows simply don't render until the schema has
 * real follows, likes, and plays.
 */

export interface ShowcaseProjectStats {
  plays: number;
  likes: number;
  comments: number;
}

export interface ShowcaseBadge {
  label: string;
  tone: "signal" | "electric" | "outline";
}

export interface ShowcaseCreator {
  avatarUrl: string;
  bannerUrl: string;
  verified: boolean;
  followers: number;
  likes: number;
  challengeEntries: number;
  challengeWins: number;
  winRate: number;
  memberSince: number;
  badges: ShowcaseBadge[];
  services: string[];
}

export interface ShowcaseChallenge {
  series: string;
  entries: number;
  interested: number;
  prize: string;
  winner?: string;
  judges: string[];
}

const P = (n: number) => `00000000-0000-4000-b000-${String(n).padStart(12, "0")}`;

const PROJECT_STATS: Record<string, ShowcaseProjectStats> = {
  [P(1)]: { plays: 12_400, likes: 842, comments: 124 },
  [P(2)]: { plays: 8_700, likes: 620, comments: 93 },
  [P(3)]: { plays: 6_100, likes: 481, comments: 71 },
  [P(4)]: { plays: 5_400, likes: 412, comments: 58 },
  [P(5)]: { plays: 4_800, likes: 380, comments: 44 },
  [P(6)]: { plays: 4_200, likes: 310, comments: 37 },
  [P(7)]: { plays: 9_800, likes: 702, comments: 88 },
  [P(8)]: { plays: 3_900, likes: 266, comments: 29 },
  [P(9)]: { plays: 3_100, likes: 214, comments: 22 },
  [P(10)]: { plays: 7_300, likes: 559, comments: 64 },
};

const img = (kind: "avatar" | "banner", u: string) => `/seed/showcase/${kind}-${u}.jpg`;

const CREATORS: Record<string, Omit<ShowcaseCreator, "avatarUrl" | "bannerUrl">> = {
  nightshift: {
    verified: true, followers: 18_400, likes: 32_000, challengeEntries: 12, challengeWins: 3, winRate: 75, memberSince: 2024,
    badges: [{ label: "Game Composer", tone: "signal" }, { label: "Brief Champion ×3", tone: "electric" }, { label: "Loop Specialist", tone: "outline" }],
    services: ["Custom game music", "Seamless loops", "Adaptive layers"],
  },
  "lena.mixes": {
    verified: true, followers: 12_100, likes: 21_500, challengeEntries: 8, challengeWins: 2, winRate: 62, memberSince: 2024,
    badges: [{ label: "Audio Implementer", tone: "signal" }, { label: "Brief Champion ×2", tone: "electric" }],
    services: ["FMOD and Wwise integration", "In-game mixing"],
  },
  foleyform: {
    verified: true, followers: 9_800, likes: 15_200, challengeEntries: 5, challengeWins: 3, winRate: 58, memberSince: 2025,
    badges: [{ label: "Sound Designer", tone: "signal" }, { label: "Brief Champion ×3", tone: "electric" }],
    services: ["Game & UI audio", "Trailer sound design"],
  },
  arcscore: {
    verified: true, followers: 14_200, likes: 18_900, challengeEntries: 9, challengeWins: 4, winRate: 66, memberSince: 2024,
    badges: [{ label: "Composer", tone: "signal" }, { label: "Brief Champion ×4", tone: "electric" }],
    services: ["Game & trailer scoring", "Orchestral mockups"],
  },
  "mira.vox": {
    verified: false, followers: 6_400, likes: 9_700, challengeEntries: 4, challengeWins: 1, winRate: 40, memberSince: 2025,
    badges: [{ label: "Dialogue Editor", tone: "signal" }, { label: "Creature Voices", tone: "outline" }],
    services: ["Dialogue editing", "Creature vocal design"],
  },
  keysforhire: {
    verified: false, followers: 5_100, likes: 7_800, challengeEntries: 6, challengeWins: 1, winRate: 35, memberSince: 2025,
    badges: [{ label: "Foley Artist", tone: "signal" }],
    services: ["Footsteps & cloth passes", "Prop foley"],
  },
};

const CHALLENGES: Record<string, ShowcaseChallenge> = {
  "cozy-farm-ui-set": { series: "Game Audio Brief #18", entries: 342, interested: 1_200, prize: "Featured Spotlight + Explore Feature", judges: ["arcscore", "lena.mixes"] },
  "one-minute-foley": { series: "Foley Brief #6", entries: 184, interested: 640, prize: "Featured Spotlight", judges: ["foleyform"] },
  "cinematic-sting": { series: "Game Music Brief #4", entries: 0, interested: 800, prize: "Featured Spotlight", judges: ["arcscore"] },
  "night-drive-mixdown": { series: "Adaptive Music Brief #11", entries: 412, interested: 900, prize: "Featured Spotlight", winner: "lena.mixes", judges: ["nightshift"] },
};

/** Top contenders across recent challenges (sample content only). */
export const SHOWCASE_LEADERBOARD: { username: string; wins: number; streak: boolean }[] = [
  { username: "nightshift", wins: 3, streak: false },
  { username: "lena.mixes", wins: 2, streak: true },
  { username: "foleyform", wins: 3, streak: true },
  { username: "arcscore", wins: 4, streak: false },
];

export function showcaseProjectStats(projectId: string): ShowcaseProjectStats | null {
  return PROJECT_STATS[projectId] ?? null;
}

export function showcaseCreator(username: string | null | undefined): ShowcaseCreator | null {
  if (!username) return null;
  const c = CREATORS[username];
  return c ? { ...c, avatarUrl: img("avatar", username), bannerUrl: img("banner", username) } : null;
}

export function showcaseChallenge(slug: string): ShowcaseChallenge | null {
  return CHALLENGES[slug] ?? null;
}

/** 12400 -> "12.4K", 842 -> "842". */
export function compactNumber(n: number): string {
  if (n < 1000) return String(n);
  const k = n / 1000;
  return `${k >= 100 ? Math.round(k) : Math.round(k * 10) / 10}K`;
}
