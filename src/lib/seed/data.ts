/**
 * Sample creators and projects for Slice 1.
 *
 * Explore renders from this file whenever Supabase is not configured, so the
 * app runs (and tests pass) without credentials. `npm run seed:assets`
 * regenerates the matching audio/artwork in public/seed and supabase/seed.sql
 * from this same list, so the local fallback and the database never drift.
 *
 * Everything here is clearly fictional demo content. Display stats for it
 * (plays, likes, followers) live in ./showcase.ts and apply to seed rows only.
 */
import type { AiDisclosure, AudioVariant, CreatorRole, ProjectCategory } from "../types";

export interface SeedCreator {
  id: string;
  username: string;
  displayName: string;
  bio: string;
  location: string;
  roles: CreatorRole[];
}

export interface SeedAudio {
  variant: AudioVariant;
  label: string;
  /** Synth recipe used by scripts/generate-seed-assets.mjs. */
  tone: "warm" | "bright" | "dark" | "airy";
  durationSeconds: number;
}

export interface SeedProject {
  id: string;
  slug: string;
  creatorId: string;
  title: string;
  description: string;
  productionNotes: string;
  category: ProjectCategory;
  genres: string[];
  bpm: number;
  aiDisclosure: AiDisclosure;
  /** Two hex colors for the generated cover gradient. */
  palette: [string, string];
  createdAt: string;
  playsCount: number;
  audio: SeedAudio[];
  credits: { name: string; role: string; creatorId?: string }[];
}

export const SEED_CREATORS: SeedCreator[] = [
  { id: "00000000-0000-4000-a000-000000000001", username: "nightshift", displayName: "Nightshift", bio: "Late-night boom bap and dusty chops.", location: "Detroit, MI", roles: ["producer"] },
  { id: "00000000-0000-4000-a000-000000000002", username: "lena.mixes", displayName: "Lena Ortiz", bio: "Mix and master engineer. Analog bus, digital precision.", location: "Austin, TX", roles: ["mixing_engineer", "producer"] },
  { id: "00000000-0000-4000-a000-000000000003", username: "foleyform", displayName: "Foleyform", bio: "Sound design for games, trailers, and UI.", location: "Montreal, QC", roles: ["sound_designer", "composer"] },
  { id: "00000000-0000-4000-a000-000000000004", username: "arcscore", displayName: "Arc Score", bio: "Orchestral hybrid scoring for film and games.", location: "London, UK", roles: ["composer"] },
  { id: "00000000-0000-4000-a000-000000000005", username: "mira.vox", displayName: "Mira Vale", bio: "Topline writer and session vocalist.", location: "Atlanta, GA", roles: ["vocalist", "songwriter"] },
  { id: "00000000-0000-4000-a000-000000000006", username: "keysforhire", displayName: "Theo Banks", bio: "Session keys and bass. Remote sessions welcome.", location: "Nashville, TN", roles: ["session_musician"] },
];

const P = (n: number) => `00000000-0000-4000-b000-${String(n).padStart(12, "0")}`;

export const SEED_PROJECTS: SeedProject[] = [
  {
    id: P(1), slug: "after-hours-tape", creatorId: SEED_CREATORS[0]!.id,
    title: "After Hours Tape", description: "Boom bap loop built from a single chopped Rhodes phrase.",
    productionNotes: "MPC-style swing at 58%, SP-1200 emulation on drums, tape saturation on the bus.",
    category: "beat_production", genres: ["boom bap", "lo-fi"], bpm: 88, aiDisclosure: "Human-Performed",
    palette: ["#7C3AED", "#09090B"], createdAt: "2026-11-28T18:00:00Z", playsCount: 412,
    audio: [{ variant: "primary", label: "Main Mix", tone: "warm", durationSeconds: 11 }],
    credits: [{ name: "Nightshift", role: "Producer", creatorId: SEED_CREATORS[0]!.id }],
  },
  {
    id: P(2), slug: "glass-district-before-after", creatorId: SEED_CREATORS[1]!.id,
    title: "Glass District (Before / After)", description: "Mix revision showing rough balance versus the final master.",
    productionNotes: "Parallel drum bus, mid/side EQ on the master, -9 LUFS integrated.",
    category: "mixing_mastering", genres: ["electronic", "pop"], bpm: 122, aiDisclosure: "Human-Performed",
    palette: ["#FF3B30", "#18181B"], createdAt: "2026-12-04T15:30:00Z", playsCount: 655,
    audio: [
      { variant: "comparison_a", label: "Rough Mix", tone: "dark", durationSeconds: 8 },
      { variant: "comparison_b", label: "Final Master", tone: "bright", durationSeconds: 8 },
    ],
    credits: [
      { name: "Lena Ortiz", role: "Mixing & Mastering", creatorId: SEED_CREATORS[1]!.id },
      { name: "Keys session by Theo Banks", role: "Keys", creatorId: SEED_CREATORS[5]!.id },
    ],
  },
  {
    id: P(3), slug: "reactor-ui-pack", creatorId: SEED_CREATORS[2]!.id,
    title: "Reactor UI Pack", description: "Interface blips, confirms, and alarms for a sci-fi HUD.",
    productionNotes: "FM layers resampled through granular delay; every sound under 400 ms.",
    category: "sound_design", genres: ["sci-fi", "ui"], bpm: 140, aiDisclosure: "Human-Performed",
    palette: ["#3B82F6", "#09090B"], createdAt: "2026-12-02T09:15:00Z", playsCount: 298,
    audio: [{ variant: "primary", label: "Showcase Reel", tone: "bright", durationSeconds: 7 }],
    credits: [{ name: "Foleyform", role: "Sound Designer", creatorId: SEED_CREATORS[2]!.id }],
  },
  {
    id: P(4), slug: "northern-gate-cue", creatorId: SEED_CREATORS[3]!.id,
    title: "Northern Gate (Cue 3M2)", description: "Hybrid orchestral cue for a fantasy game trailer.",
    productionNotes: "Low brass stacked with synth sub, room mics blended at 30%.",
    category: "film_game_audio", genres: ["orchestral", "hybrid"], bpm: 96, aiDisclosure: "AI-Assisted",
    palette: ["#F59E0B", "#18181B"], createdAt: "2026-11-30T21:45:00Z", playsCount: 731,
    audio: [{ variant: "primary", label: "Main Mix", tone: "dark", durationSeconds: 10 }],
    credits: [
      { name: "Arc Score", role: "Composer", creatorId: SEED_CREATORS[3]!.id },
      { name: "Lena Ortiz", role: "Mix Engineer", creatorId: SEED_CREATORS[1]!.id },
    ],
  },
  {
    id: P(5), slug: "slow-burn-topline", creatorId: SEED_CREATORS[4]!.id,
    title: "Slow Burn (Topline Demo)", description: "R&B topline over a sparse keys bed.",
    productionNotes: "Single take lead, comped harmonies, light tape delay throws.",
    category: "vocals", genres: ["r&b", "soul"], bpm: 74, aiDisclosure: "Human-Performed",
    palette: ["#EC4899", "#09090B"], createdAt: "2026-12-05T12:00:00Z", playsCount: 389,
    audio: [{ variant: "primary", label: "Demo", tone: "airy", durationSeconds: 12 }],
    credits: [
      { name: "Mira Vale", role: "Vocals & Topline", creatorId: SEED_CREATORS[4]!.id },
      { name: "Theo Banks", role: "Keys", creatorId: SEED_CREATORS[5]!.id },
    ],
  },
  {
    id: P(6), slug: "pocket-bass-session", creatorId: SEED_CREATORS[5]!.id,
    title: "Pocket Bass Session", description: "Remote session bass, two takes for the client to compare.",
    productionNotes: "P-bass DI into a 1176 clone; flatwound strings.",
    category: "session", genres: ["funk", "neo-soul"], bpm: 102, aiDisclosure: "Human-Performed",
    palette: ["#22C55E", "#09090B"], createdAt: "2026-12-01T17:20:00Z", playsCount: 207,
    audio: [
      { variant: "comparison_a", label: "Take 1", tone: "warm", durationSeconds: 8 },
      { variant: "comparison_b", label: "Take 2", tone: "dark", durationSeconds: 8 },
    ],
    credits: [{ name: "Theo Banks", role: "Bass", creatorId: SEED_CREATORS[5]!.id }],
  },
  {
    id: P(7), slug: "neon-runner", creatorId: SEED_CREATORS[0]!.id,
    title: "Neon Runner", description: "Synthwave beat with gated drums and arpeggiated bass.",
    productionNotes: "Juno-style pads, gated reverb snare, sidechained to the kick.",
    category: "beat_production", genres: ["synthwave", "electronic"], bpm: 118, aiDisclosure: "AI-Assisted",
    palette: ["#7C3AED", "#FF3B30"], createdAt: "2026-12-06T08:10:00Z", playsCount: 164,
    audio: [{ variant: "primary", label: "Main Mix", tone: "bright", durationSeconds: 9 }],
    credits: [{ name: "Nightshift", role: "Producer", creatorId: SEED_CREATORS[0]!.id }],
  },
  {
    id: P(8), slug: "drift-ambience-study", creatorId: SEED_CREATORS[2]!.id,
    title: "Drift (Ambience Study)", description: "Evolving texture generated from processed field recordings.",
    productionNotes: "Generated base layer, hand-edited and re-processed through convolution.",
    category: "sound_design", genres: ["ambient"], bpm: 60, aiDisclosure: "AI-Generated",
    palette: ["#0EA5E9", "#18181B"], createdAt: "2026-11-25T14:05:00Z", playsCount: 120,
    audio: [{ variant: "primary", label: "Main Mix", tone: "airy", durationSeconds: 12 }],
    credits: [{ name: "Foleyform", role: "Sound Designer", creatorId: SEED_CREATORS[2]!.id }],
  },
  {
    id: P(9), slug: "concrete-bloom", creatorId: SEED_CREATORS[1]!.id,
    title: "Concrete Bloom", description: "Drill beat produced and mixed in one session.",
    productionNotes: "808 glides tuned to key, hats humanized by hand, clipper on the master.",
    category: "beat_production", genres: ["drill", "trap"], bpm: 142, aiDisclosure: "Human-Performed",
    palette: ["#FF3B30", "#09090B"], createdAt: "2026-12-03T19:40:00Z", playsCount: 512,
    audio: [{ variant: "primary", label: "Main Mix", tone: "dark", durationSeconds: 7 }],
    credits: [{ name: "Lena Ortiz", role: "Producer & Mix", creatorId: SEED_CREATORS[1]!.id }],
  },
  {
    id: P(10), slug: "harbor-lights-theme", creatorId: SEED_CREATORS[3]!.id,
    title: "Harbor Lights (Main Theme)", description: "Piano-led theme for an indie narrative game.",
    productionNotes: "Felt piano, string quartet samples, minimal processing.",
    category: "film_game_audio", genres: ["cinematic", "piano"], bpm: 80, aiDisclosure: "Human-Performed",
    palette: ["#A78BFA", "#09090B"], createdAt: "2026-11-27T10:30:00Z", playsCount: 344,
    audio: [{ variant: "primary", label: "Main Mix", tone: "airy", durationSeconds: 12 }],
    credits: [{ name: "Arc Score", role: "Composer", creatorId: SEED_CREATORS[3]!.id }],
  },
];

// ---------------------------------------------------------------------------
// Challenges (managed with SQL: supabase/seed.sql or the SQL Editor; no admin UI yet)
// Windows are relative to "now" so the demo always has open, upcoming, and
// closed challenges. seed.sql uses the same offsets with now() + interval.
// ---------------------------------------------------------------------------

export interface SeedChallenge {
  id: string;
  slug: string;
  title: string;
  prompt: string;
  rules: string;
  category: ProjectCategory;
  /** Days from now (negative = past). */
  startsInDays: number;
  endsInDays: number;
  palette: [string, string];
  allowPortfolioPromotion: boolean;
}

export interface SeedChallengeEntry {
  id: string;
  challengeId: string;
  creatorId: string;
  title: string;
  notes: string;
  aiDisclosure: AiDisclosure;
  tone: SeedAudio["tone"];
  bpm: number;
  durationSeconds: number;
  /** Hours after the challenge opened. */
  enteredAfterHours: number;
}

const CH = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const EN = (n: number) => `00000000-0000-4000-9000-${String(n).padStart(12, "0")}`;

const RULES =
  "Free entry. One entry per creator. MP3, WAV, or FLAC up to 25 MB and 10 minutes. Disclose any AI use. Only submit audio you made or have the rights to share.";

export const SEED_CHALLENGES: SeedChallenge[] = [
  {
    id: CH(1), slug: "flip-the-rhodes", title: "Flip the Rhodes",
    prompt: "Build a beat around a single Rhodes chord progression. Chop it, pitch it, resample it: the keys should still be recognisable.",
    rules: RULES, category: "beat_production", startsInDays: -3, endsInDays: 11,
    palette: ["#FF3B30", "#7C3AED"], allowPortfolioPromotion: true,
  },
  {
    id: CH(2), slug: "one-minute-foley", title: "One-Minute Foley",
    prompt: "Design a 60-second soundscape using only sounds you recorded around your home.",
    rules: RULES, category: "sound_design", startsInDays: -1, endsInDays: 4,
    palette: ["#3B82F6", "#18181B"], allowPortfolioPromotion: true,
  },
  {
    id: CH(3), slug: "cinematic-sting", title: "Cinematic Sting",
    prompt: "Score a 15-second logo sting for a fictional film studio.",
    rules: RULES, category: "film_game_audio", startsInDays: 5, endsInDays: 19,
    palette: ["#F59E0B", "#09090B"], allowPortfolioPromotion: true,
  },
  {
    id: CH(4), slug: "night-drive-mixdown", title: "Night Drive Mixdown",
    prompt: "Mix the same synthwave session your way and show your bus processing in the notes.",
    rules: RULES, category: "mixing_mastering", startsInDays: -24, endsInDays: -10,
    palette: ["#7C3AED", "#09090B"], allowPortfolioPromotion: true,
  },
];

export const SEED_CHALLENGE_ENTRIES: SeedChallengeEntry[] = [
  { id: EN(1), challengeId: CH(1), creatorId: SEED_CREATORS[0]!.id, title: "Rhodes in the Rain", notes: "Pitched the chords down a fourth and chopped on the off-beat.", aiDisclosure: "Human-Performed", tone: "warm", bpm: 86, durationSeconds: 9, enteredAfterHours: 5 },
  { id: EN(2), challengeId: CH(1), creatorId: SEED_CREATORS[1]!.id, title: "Electric Piano Drill", notes: "Rhodes through a guitar amp sim, 808 glides underneath.", aiDisclosure: "Human-Performed", tone: "dark", bpm: 142, durationSeconds: 8, enteredAfterHours: 20 },
  { id: EN(3), challengeId: CH(1), creatorId: SEED_CREATORS[5]!.id, title: "Keys Only", notes: "Played the progression live, then resampled the room mic.", aiDisclosure: "AI-Assisted", tone: "airy", bpm: 92, durationSeconds: 10, enteredAfterHours: 44 },
  { id: EN(4), challengeId: CH(2), creatorId: SEED_CREATORS[2]!.id, title: "Kitchen Machines", notes: "Kettle, fridge hum, and a drawer of cutlery.", aiDisclosure: "Human-Performed", tone: "bright", bpm: 120, durationSeconds: 8, enteredAfterHours: 3 },
  { id: EN(5), challengeId: CH(4), creatorId: SEED_CREATORS[1]!.id, title: "Night Drive (Lena's Mix)", notes: "Parallel bus compression, tape on the master.", aiDisclosure: "Human-Performed", tone: "bright", bpm: 118, durationSeconds: 9, enteredAfterHours: 30 },
  { id: EN(6), challengeId: CH(4), creatorId: SEED_CREATORS[3]!.id, title: "Night Drive (Wide Mix)", notes: "Mid/side widening on the pads, mono below 120 Hz.", aiDisclosure: "Human-Performed", tone: "dark", bpm: 118, durationSeconds: 8, enteredAfterHours: 70 },
];

/** Public path of a seed entry's audio (served from public/). */
export const seedEntryAudioPath = (e: SeedChallengeEntry) => `/seed/challenge/entry-${e.id.slice(-4)}.mp3`;
/**
 * Seed covers: artwork cropped from the Dec 2026 UI mockups (JPG) where a crop
 * was usable; the rest are illustrated SVG scenes from scripts/seed-art.mjs.
 */
export const SEED_PHOTO_COVERS = new Set([
  "after-hours-tape", "glass-district-before-after", "harbor-lights-theme", "neon-runner", "northern-gate-cue",
  "pocket-bass-session", "reactor-ui-pack", "challenge-flip-the-rhodes", "challenge-night-drive-mixdown", "challenge-one-minute-foley",
]);
export const seedCoverPath = (key: string) => `/seed/art/${key}.${SEED_PHOTO_COVERS.has(key) ? "jpg" : "svg"}`;
export const seedChallengeCoverPath = (c: SeedChallenge) => seedCoverPath(`challenge-${c.slug}`);
