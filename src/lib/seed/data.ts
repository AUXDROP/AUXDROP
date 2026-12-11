/**
 * Sample game-audio creators, projects, and briefs.
 *
 * Explore renders from this file whenever Supabase is not configured, so the
 * app runs (and tests pass) without credentials. `npm run seed:assets`
 * regenerates the matching audio/artwork in public/seed and supabase/seed.sql
 * from this same list, so the local fallback and the database never drift.
 *
 * Everything here is clearly fictional demo content. Display stats for it
 * (plays, likes, followers) live in ./showcase.ts and apply to seed rows only.
 */
import type { AiDisclosure, AudioVariant, CreatorRole, GameAudioDetails, LicenseType, PackFileFormat, ProjectCategory } from "../types";

export interface SeedCreator {
  id: string;
  username: string;
  displayName: string;
  bio: string;
  location: string;
  roles: CreatorRole[];
  openToWork: boolean;
}

export interface SeedAudio {
  variant: AudioVariant;
  label: string;
  /** Synth recipe used by scripts/generate-seed-assets.mjs. */
  tone: "warm" | "bright" | "dark" | "airy";
  durationSeconds: number;
}

/** One mixer layer for a seed project; audio at public/seed/audio/<slug>-stem<N>.mp3. */
export interface SeedStem {
  label: string;
  /** Which part of the synth recipe this stem renders (scripts/generate-seed-assets.mjs). */
  part: "pad" | "bass" | "drums" | "lead";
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
  /** Tempo of the generated sample audio; shown as BPM only for music (see seedDisplayBpm). */
  bpm: number;
  aiDisclosure: AiDisclosure;
  /** Two hex colors for the generated cover gradient. */
  palette: [string, string];
  createdAt: string;
  playsCount: number;
  audio: SeedAudio[];
  credits: { name: string; role: string; creatorId?: string }[];
  /** Optional game credit + technical specs (fictional, like the rest of the seed). */
  gameAudio?: Partial<GameAudioDetails>;
  /** Optional mixer stems, in intensity order (first = always-on base layer). */
  stems?: SeedStem[];
}

export const SEED_CREATORS: SeedCreator[] = [
  { id: "00000000-0000-4000-a000-000000000001", username: "nightshift", displayName: "Nightshift", bio: "Lo-fi loops and cozy themes for indie games.", location: "Detroit, MI", roles: ["composer"], openToWork: true },
  { id: "00000000-0000-4000-a000-000000000002", username: "lena.mixes", displayName: "Lena Ortiz", bio: "Audio implementer. FMOD and Wwise integration, in-game mixing.", location: "Austin, TX", roles: ["audio_implementer", "sound_designer"], openToWork: true },
  { id: "00000000-0000-4000-a000-000000000003", username: "foleyform", displayName: "Foleyform", bio: "Sound design for games, trailers, and UI.", location: "Montreal, QC", roles: ["sound_designer", "foley_artist"], openToWork: false },
  { id: "00000000-0000-4000-a000-000000000004", username: "arcscore", displayName: "Arc Score", bio: "Orchestral hybrid scoring for games and trailers.", location: "London, UK", roles: ["composer"], openToWork: false },
  { id: "00000000-0000-4000-a000-000000000005", username: "mira.vox", displayName: "Mira Vale", bio: "Dialogue editor and creature voice designer.", location: "Atlanta, GA", roles: ["dialogue_editor", "sound_designer"], openToWork: true },
  { id: "00000000-0000-4000-a000-000000000006", username: "keysforhire", displayName: "Theo Banks", bio: "Foley artist. Footsteps, cloth, and props recorded on a home foley pit.", location: "Nashville, TN", roles: ["foley_artist"], openToWork: true },
];

const P = (n: number) => `00000000-0000-4000-b000-${String(n).padStart(12, "0")}`;

export const SEED_PROJECTS: SeedProject[] = [
  {
    id: P(1), slug: "after-hours-tape", creatorId: SEED_CREATORS[0]!.id,
    title: "After Hours Tape", description: "Seamless lo-fi loop for the night shift in a cozy café sim.",
    productionNotes: "Rhodes phrase with tape wobble; the tail is printed back onto the head so the loop never clicks.",
    category: "game_music", genres: ["lo-fi", "cozy"], bpm: 88, aiDisclosure: "Human-Performed",
    palette: ["#7C3AED", "#09090B"], createdAt: "2026-11-28T18:00:00Z", playsCount: 412,
    audio: [{ variant: "primary", label: "Loop", tone: "warm", durationSeconds: 11 }],
    credits: [{ name: "Nightshift", role: "Composer", creatorId: SEED_CREATORS[0]!.id }],
    gameAudio: { gameTitle: "Midnight Café", studioName: "Little Lantern Games", toolsUsed: ["Ableton Live"], loopable: true, sampleRateHz: 48000, bitDepth: 24, channelLayout: "stereo" },
  },
  {
    id: P(2), slug: "glass-district-before-after", creatorId: SEED_CREATORS[1]!.id,
    title: "Glass District (Dry / In-Game)", description: "The same city ambience as a raw source and as mixed in-engine with occlusion and distance.",
    productionNotes: "FMOD event with distance attenuation and a low-pass snapshot for interiors; mixed at -23 LUFS for background beds.",
    category: "implementation", genres: ["city", "occlusion"], bpm: 122, aiDisclosure: "Human-Performed",
    palette: ["#FF3B30", "#18181B"], createdAt: "2026-12-04T15:30:00Z", playsCount: 655,
    audio: [
      { variant: "comparison_a", label: "Dry Source", tone: "dark", durationSeconds: 8 },
      { variant: "comparison_b", label: "In-Game Mix", tone: "bright", durationSeconds: 8 },
    ],
    credits: [
      { name: "Lena Ortiz", role: "Audio Implementation", creatorId: SEED_CREATORS[1]!.id },
      { name: "Theo Banks", role: "Foley", creatorId: SEED_CREATORS[5]!.id },
    ],
    gameAudio: { gameTitle: "Glass District", studioName: "Northwall Interactive", toolsUsed: ["FMOD Studio", "Unity"], loopable: true, sampleRateHz: 48000, bitDepth: 24, channelLayout: "stereo" },
  },
  {
    id: P(3), slug: "reactor-ui-pack", creatorId: SEED_CREATORS[2]!.id,
    title: "Reactor UI Pack", description: "Interface blips, confirms, and alarms for a sci-fi HUD.",
    productionNotes: "FM layers resampled through granular delay; every sound under 400 ms.",
    category: "ui_audio", genres: ["sci-fi", "hud"], bpm: 140, aiDisclosure: "Human-Performed",
    palette: ["#3B82F6", "#09090B"], createdAt: "2026-12-02T09:15:00Z", playsCount: 298,
    audio: [{ variant: "primary", label: "Showcase Reel", tone: "bright", durationSeconds: 7 }],
    credits: [{ name: "Foleyform", role: "Sound Designer", creatorId: SEED_CREATORS[2]!.id }],
    gameAudio: { toolsUsed: ["Reaper"], loopable: false, sampleRateHz: 48000, bitDepth: 24, channelLayout: "mono" },
  },
  {
    id: P(4), slug: "northern-gate-cue", creatorId: SEED_CREATORS[3]!.id,
    title: "Northern Gate (Cue 3M2)", description: "Hybrid orchestral cue for a fantasy game trailer.",
    productionNotes: "Low brass stacked with synth sub, room mics blended at 30%.",
    category: "game_music", genres: ["orchestral", "hybrid"], bpm: 96, aiDisclosure: "AI-Assisted",
    palette: ["#F59E0B", "#18181B"], createdAt: "2026-11-30T21:45:00Z", playsCount: 731,
    audio: [{ variant: "primary", label: "Main Mix", tone: "dark", durationSeconds: 10 }],
    credits: [
      { name: "Arc Score", role: "Composer", creatorId: SEED_CREATORS[3]!.id },
      { name: "Lena Ortiz", role: "Mix Engineer", creatorId: SEED_CREATORS[1]!.id },
    ],
    gameAudio: { gameTitle: "Northern Gate", studioName: "Ember & Oak", toolsUsed: ["Cubase"], loopable: false, sampleRateHz: 48000, bitDepth: 24, channelLayout: "stereo" },
  },
  {
    id: P(5), slug: "hollow-creature-vocals", creatorId: SEED_CREATORS[4]!.id,
    title: "Hollow Creature Vocals", description: "Growls, chitters, and death rattles for a cave creature, cut as one-shots.",
    productionNotes: "Performed vocals pitched and layered with processed animal recordings; each variation trimmed to the transient.",
    category: "sfx", genres: ["creature", "horror"], bpm: 74, aiDisclosure: "Human-Performed",
    palette: ["#EC4899", "#09090B"], createdAt: "2026-12-05T12:00:00Z", playsCount: 389,
    audio: [{ variant: "primary", label: "Showcase Reel", tone: "airy", durationSeconds: 12 }],
    credits: [{ name: "Mira Vale", role: "Voice & Sound Design", creatorId: SEED_CREATORS[4]!.id }],
    gameAudio: { toolsUsed: ["iZotope RX", "Reaper"], loopable: false, sampleRateHz: 96000, bitDepth: 24, channelLayout: "mono" },
  },
  {
    id: P(6), slug: "gravel-footsteps-foley", creatorId: SEED_CREATORS[5]!.id,
    title: "Gravel Footsteps (Two Mics)", description: "Walk and run cycles on gravel, recorded on a close and a room mic to compare.",
    productionNotes: "Shotgun at 30 cm against a small-diaphragm room pair; 24 variations per surface.",
    category: "foley", genres: ["footsteps", "gravel"], bpm: 102, aiDisclosure: "Human-Performed",
    palette: ["#22C55E", "#09090B"], createdAt: "2026-12-01T17:20:00Z", playsCount: 207,
    audio: [
      { variant: "comparison_a", label: "Close Mic", tone: "warm", durationSeconds: 8 },
      { variant: "comparison_b", label: "Room Mic", tone: "dark", durationSeconds: 8 },
    ],
    credits: [{ name: "Theo Banks", role: "Foley Artist", creatorId: SEED_CREATORS[5]!.id }],
    gameAudio: { toolsUsed: ["Pro Tools"], loopable: false, sampleRateHz: 96000, bitDepth: 24, channelLayout: "mono" },
  },
  {
    id: P(7), slug: "neon-runner", creatorId: SEED_CREATORS[0]!.id,
    title: "Neon Runner (Chase Theme)", description: "Synthwave chase music built in layers that come in as the pursuit heats up.",
    productionNotes: "Three intensity layers on the same grid; the game raises an intensity parameter to bring in drums and lead.",
    category: "adaptive_music", genres: ["synthwave", "chase"], bpm: 120, aiDisclosure: "AI-Assisted",
    palette: ["#7C3AED", "#FF3B30"], createdAt: "2026-12-06T08:10:00Z", playsCount: 164,
    audio: [{ variant: "primary", label: "Full Intensity", tone: "bright", durationSeconds: 8 }],
    credits: [{ name: "Nightshift", role: "Composer", creatorId: SEED_CREATORS[0]!.id }],
    gameAudio: { toolsUsed: ["Ableton Live", "Wwise"], loopable: true, sampleRateHz: 48000, bitDepth: 24, channelLayout: "stereo" },
    stems: [
      { label: "Pad", part: "pad", durationSeconds: 8 },
      { label: "Bass", part: "bass", durationSeconds: 8 },
      { label: "Drums", part: "drums", durationSeconds: 8 },
      { label: "Lead", part: "lead", durationSeconds: 8 },
    ],
  },
  {
    id: P(8), slug: "drift-ambience-study", creatorId: SEED_CREATORS[2]!.id,
    title: "Drift (Ambience Study)", description: "Evolving background bed made from processed field recordings.",
    productionNotes: "Generated base layer, hand-edited and re-processed through convolution.",
    category: "ambience", genres: ["ambient", "space"], bpm: 60, aiDisclosure: "AI-Generated",
    palette: ["#0EA5E9", "#18181B"], createdAt: "2026-11-25T14:05:00Z", playsCount: 120,
    audio: [{ variant: "primary", label: "Main Mix", tone: "airy", durationSeconds: 12 }],
    credits: [{ name: "Foleyform", role: "Sound Designer", creatorId: SEED_CREATORS[2]!.id }],
    gameAudio: { loopable: true, sampleRateHz: 48000, bitDepth: 24, channelLayout: "stereo" },
  },
  {
    id: P(9), slug: "concrete-bloom", creatorId: SEED_CREATORS[1]!.id,
    title: "Concrete Bloom (Destruction SFX)", description: "Concrete cracks, debris falls, and rebar groans for a destructible level.",
    productionNotes: "Recorded breaking cinder blocks, layered with sub hits; split into start, sustain, and debris tails.",
    category: "sfx", genres: ["destruction", "impacts"], bpm: 142, aiDisclosure: "Human-Performed",
    palette: ["#FF3B30", "#09090B"], createdAt: "2026-12-03T19:40:00Z", playsCount: 512,
    audio: [{ variant: "primary", label: "Showcase Reel", tone: "dark", durationSeconds: 7 }],
    credits: [{ name: "Lena Ortiz", role: "Sound Design", creatorId: SEED_CREATORS[1]!.id }],
    gameAudio: { toolsUsed: ["Reaper", "Unreal Engine"], loopable: false, sampleRateHz: 48000, bitDepth: 24, channelLayout: "stereo" },
  },
  {
    id: P(10), slug: "harbor-lights-theme", creatorId: SEED_CREATORS[3]!.id,
    title: "Harbor Lights (Main Theme)", description: "Piano-led theme for an indie narrative game.",
    productionNotes: "Felt piano, string quartet samples, minimal processing.",
    category: "game_music", genres: ["cinematic", "piano"], bpm: 80, aiDisclosure: "Human-Performed",
    palette: ["#A78BFA", "#09090B"], createdAt: "2026-11-27T10:30:00Z", playsCount: 344,
    audio: [{ variant: "primary", label: "Main Mix", tone: "airy", durationSeconds: 12 }],
    credits: [{ name: "Arc Score", role: "Composer", creatorId: SEED_CREATORS[3]!.id }],
    gameAudio: { gameTitle: "Harbor Lights", studioName: "Tidewater Studio", toolsUsed: ["Logic Pro"], loopable: false, sampleRateHz: 48000, bitDepth: 24, channelLayout: "stereo" },
  },
];

// ---------------------------------------------------------------------------
// Challenges (shown as free game-audio briefs; admins manage them at /admin/challenges)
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

/** BPM is a music fact; SFX, UI, ambience, foley, and implementation samples show none. */
export const seedDisplayBpm = (p: Pick<SeedProject, "bpm" | "category">): number | null =>
  p.category === "game_music" || p.category === "adaptive_music" ? p.bpm : null;

const CH = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, "0")}`;
const EN = (n: number) => `00000000-0000-4000-9000-${String(n).padStart(12, "0")}`;

const RULES =
  "Free entry. One entry per creator. MP3, WAV, or FLAC up to 25 MB and 10 minutes. Disclose any AI use. Only submit audio you made or have the rights to share.";

export const SEED_CHALLENGES: SeedChallenge[] = [
  {
    id: CH(1), slug: "cozy-farm-ui-set", title: "Cozy Farm UI Set",
    prompt: "Design a set of UI sounds for a cozy farming game: menu open and close, confirm, cancel, harvest, and a coin pickup. Keep them soft, short, and consistent as a family.",
    rules: RULES, category: "ui_audio", startsInDays: -3, endsInDays: 11,
    palette: ["#22C55E", "#7C3AED"], allowPortfolioPromotion: true,
  },
  {
    id: CH(2), slug: "one-minute-foley", title: "One-Minute Foley",
    prompt: "Record and cut a 60-second foley pass for a character crossing a kitchen: footsteps, cloth, and props, using only sounds you recorded at home.",
    rules: RULES, category: "foley", startsInDays: -1, endsInDays: 4,
    palette: ["#3B82F6", "#18181B"], allowPortfolioPromotion: true,
  },
  {
    id: CH(3), slug: "cinematic-sting", title: "Studio Logo Sting",
    prompt: "Score a 5-second logo sting for a fictional indie game studio. It should work over a black screen and end cleanly.",
    rules: RULES, category: "game_music", startsInDays: 5, endsInDays: 19,
    palette: ["#F59E0B", "#09090B"], allowPortfolioPromotion: true,
  },
  {
    id: CH(4), slug: "night-drive-mixdown", title: "Night Drive Chase Loop",
    prompt: "Write a seamless 30-second chase loop for a night-time driving level, and explain in the notes how it would loop in-game.",
    rules: RULES, category: "adaptive_music", startsInDays: -24, endsInDays: -10,
    palette: ["#7C3AED", "#09090B"], allowPortfolioPromotion: true,
  },
];

export const SEED_CHALLENGE_ENTRIES: SeedChallengeEntry[] = [
  { id: EN(1), challengeId: CH(1), creatorId: SEED_CREATORS[0]!.id, title: "Harvest Menu Clicks", notes: "Kalimba plucks for confirms, a muted wood knock for cancel.", aiDisclosure: "Human-Performed", tone: "warm", bpm: 86, durationSeconds: 9, enteredAfterHours: 5 },
  { id: EN(2), challengeId: CH(1), creatorId: SEED_CREATORS[1]!.id, title: "Seed Pouch Confirms", notes: "Cloth rustles layered with a soft bell, all under 300 ms.", aiDisclosure: "Human-Performed", tone: "dark", bpm: 142, durationSeconds: 8, enteredAfterHours: 20 },
  { id: EN(3), challengeId: CH(1), creatorId: SEED_CREATORS[5]!.id, title: "Barnyard Notifications", notes: "Recorded wooden toys and a tin cup, pitched into a set.", aiDisclosure: "AI-Assisted", tone: "airy", bpm: 92, durationSeconds: 10, enteredAfterHours: 44 },
  { id: EN(4), challengeId: CH(2), creatorId: SEED_CREATORS[2]!.id, title: "Kitchen Machines", notes: "Kettle, fridge hum, and a drawer of cutlery.", aiDisclosure: "Human-Performed", tone: "bright", bpm: 120, durationSeconds: 8, enteredAfterHours: 3 },
  { id: EN(5), challengeId: CH(4), creatorId: SEED_CREATORS[1]!.id, title: "Night Drive (Pursuit Loop)", notes: "Loops on bar 16; the reverb tail is printed onto the start.", aiDisclosure: "Human-Performed", tone: "bright", bpm: 118, durationSeconds: 9, enteredAfterHours: 30 },
  { id: EN(6), challengeId: CH(4), creatorId: SEED_CREATORS[3]!.id, title: "Night Drive (Low Intensity)", notes: "A calmer layer meant to sit under the pursuit loop.", aiDisclosure: "Human-Performed", tone: "dark", bpm: 118, durationSeconds: 8, enteredAfterHours: 70 },
];

/** Public path of a seed entry's audio (served from public/). */
export const seedEntryAudioPath = (e: SeedChallengeEntry) => `/seed/challenge/entry-${e.id.slice(-4)}.mp3`;
/**
 * Seed covers: artwork cropped from the Dec 2026 UI mockups (JPG) where a crop
 * was usable; the rest are illustrated SVG scenes from scripts/seed-art.mjs.
 */
export const SEED_PHOTO_COVERS = new Set([
  "after-hours-tape", "glass-district-before-after", "harbor-lights-theme", "neon-runner", "northern-gate-cue",
  "reactor-ui-pack", "challenge-night-drive-mixdown", "challenge-one-minute-foley",
]);
/** Public path of a seed stem file (index = layer order). */
export const seedStemPath = (slug: string, index: number) => `/seed/audio/${slug}-stem${index + 1}.flac`;

export const seedCoverPath = (key: string) => `/seed/art/${key}.${SEED_PHOTO_COVERS.has(key) ? "jpg" : "svg"}`;
export const seedChallengeCoverPath = (c: SeedChallenge) => seedCoverPath(`challenge-${c.slug}`);

// ---------------------------------------------------------------------------
// Packs (Stage 3). Sample listings group a creator's own seed projects as
// previews. Store links point at example.com because the creators are
// fictional, and sample packs carry no engine labels (CLAUDE.md: never claim
// engine compatibility the creator did not test).
// ---------------------------------------------------------------------------

export interface SeedPack {
  id: string;
  slug: string;
  creatorId: string;
  title: string;
  summary: string;
  description: string;
  category: ProjectCategory;
  /** Seed project whose cover the pack uses. */
  coverFrom: string;
  priceLabel: string | null;
  licenseType: LicenseType;
  licenseNotes: string;
  aiDisclosure: AiDisclosure;
  fileCount: number;
  fileFormats: PackFileFormat[];
  sampleRateHz: number;
  bitDepth: number;
  loopable: boolean | null;
  ucsNamed: boolean;
  itemIds: string[];
  createdAt: string;
}

const PK = (n: number) => `00000000-0000-4000-8c00-${String(n).padStart(12, "0")}`;
export const seedStoreUrl = (slug: string) => `https://example.com/auxdrop-sample/${slug}`;

export const SEED_PACKS: SeedPack[] = [
  {
    id: PK(1), slug: "sci-fi-hud-starter", creatorId: SEED_CREATORS[2]!.id,
    title: "Sci-Fi HUD Starter", summary: "Blips, confirms, alarms, and a station ambience bed for a sci-fi interface.",
    description: "A starter set for a spaceship or station HUD: short interface sounds that sit on top of a quiet ambience loop. Every UI sound is under 400 ms with a clean tail, and the bed loops without a click.",
    category: "ui_audio", coverFrom: "reactor-ui-pack", priceLabel: "Pay what you want",
    licenseType: "royalty_free_unlimited", licenseNotes: "", aiDisclosure: "AI-Assisted",
    fileCount: 64, fileFormats: ["wav"], sampleRateHz: 48000, bitDepth: 24, loopable: null, ucsNamed: true,
    itemIds: [P(3), P(8)], createdAt: "2026-12-06T16:00:00Z",
  },
  {
    id: PK(2), slug: "night-shift-music-kit", creatorId: SEED_CREATORS[0]!.id,
    title: "Night Shift Music Kit", summary: "A cozy loop and a layered chase cue with stems for adaptive scoring.",
    description: "Two cues for an indie game that moves from calm to chase: a lo-fi café loop and a synthwave chase theme split into four intensity layers. The stems share one grid, so a game can fade them in as the action heats up.",
    category: "adaptive_music", coverFrom: "neon-runner", priceLabel: "$12",
    licenseType: "royalty_free_single_title", licenseNotes: "", aiDisclosure: "AI-Assisted",
    fileCount: 9, fileFormats: ["wav", "ogg"], sampleRateHz: 48000, bitDepth: 24, loopable: true, ucsNamed: false,
    itemIds: [P(7), P(1)], createdAt: "2026-12-07T10:00:00Z",
  },
  {
    id: PK(3), slug: "city-and-rubble-sfx", creatorId: SEED_CREATORS[1]!.id,
    title: "City & Rubble SFX", summary: "Destruction one-shots and a city bed, dry and as mixed in-game.",
    description: "Concrete cracks, debris tails, and rebar groans, plus a city ambience delivered both dry and as mixed in-engine so you can hear the difference occlusion makes.",
    category: "sfx", coverFrom: "glass-district-before-after", priceLabel: "$18",
    licenseType: "custom", licenseNotes: "Royalty-free for any number of games by one studio. Contact me for publisher-wide terms.", aiDisclosure: "Human-Performed",
    fileCount: 120, fileFormats: ["wav", "flac"], sampleRateHz: 48000, bitDepth: 24, loopable: null, ucsNamed: true,
    itemIds: [P(9), P(2)], createdAt: "2026-12-08T13:30:00Z",
  },
];
