#!/usr/bin/env node
/**
 * Regenerates Slice 1 demo assets from src/lib/seed/data.ts:
 *   - public/seed/audio/<slug>-<variant>.mp3  (synthesized loops; needs ffmpeg, else .wav)
 *   - public/seed/art/<slug>.svg               (generated cover artwork)
 *   - supabase/seed.sql                        (same creators/projects for the database)
 *
 * Node >= 22.18 (native TypeScript type-stripping) is required to import the seed file.
 */
import { writeFileSync, mkdirSync, rmSync, existsSync } from "node:fs";
import { execFileSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const { SEED_CREATORS, SEED_PROJECTS, SEED_CHALLENGES, SEED_CHALLENGE_ENTRIES, seedEntryAudioPath, seedChallengeCoverPath } =
  await import(path.join(root, "src/lib/seed/data.ts"));
// Existing audio is kept (encoder output can differ between ffmpeg builds); pass --force to rebuild it.
const FORCE = process.argv.includes("--force");

const audioDir = path.join(root, "public/seed/audio");
const artDir = path.join(root, "public/seed/art");
mkdirSync(audioDir, { recursive: true });
mkdirSync(artDir, { recursive: true });

let hasFfmpeg = true;
try { execFileSync("ffmpeg", ["-version"], { stdio: "ignore" }); } catch { hasFfmpeg = false; }
export const AUDIO_EXT = hasFfmpeg ? "mp3" : "wav";

// ---------- audio ----------
const SR = 22050;
function seeded(n) { let s = n >>> 0; return () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32); }
function hash(str) { let h = 2166136261; for (const c of str) h = Math.imul(h ^ c.charCodeAt(0), 16777619); return h >>> 0; }

const TONES = {
  warm:   { root: 110.0, wave: "tri",  bright: 0.25, hat: 0.10 },
  bright: { root: 146.8, wave: "saw",  bright: 0.55, hat: 0.18 },
  dark:   { root: 82.4,  wave: "sq",   bright: 0.15, hat: 0.08 },
  airy:   { root: 130.8, wave: "sine", bright: 0.35, hat: 0.05 },
};
const osc = (w, ph) => {
  const x = ph % 1;
  if (w === "saw") return 2 * x - 1;
  if (w === "sq") return x < 0.5 ? 0.6 : -0.6;
  if (w === "tri") return 4 * Math.abs(x - 0.5) - 1;
  return Math.sin(2 * Math.PI * x);
};

function synth(bpm, tone, seconds, seed) {
  const t = TONES[tone];
  const rnd = seeded(seed);
  const n = Math.floor(SR * seconds);
  const out = new Float32Array(n);
  const beat = 60 / bpm;
  const prog = [0, 5, 3, 7].map((s) => t.root * 2 ** ((s + Math.floor(rnd() * 3) - 1) / 12));
  let lp = 0;
  for (let i = 0; i < n; i++) {
    const time = i / SR;
    const b = time / beat;
    const inBeat = (b % 1) * beat;
    const bar = Math.floor(b / 4) % prog.length;
    const f = prog[bar];
    // pad chord
    let pad = (osc(t.wave, time * f) + osc(t.wave, time * f * 1.26) * 0.7 + osc(t.wave, time * f * 1.5) * 0.6) * 0.12;
    lp += (pad - lp) * t.bright;
    let s = lp;
    // kick on 1 and 3
    const kb = b % 2;
    const kt = (kb % 2) * beat;
    if (kt < 0.25) s += Math.sin(2 * Math.PI * (50 + 90 * Math.exp(-kt * 30)) * kt) * Math.exp(-kt * 12) * 0.7;
    // snare/clap on 2 and 4
    const st = ((b + 1) % 2) * beat;
    if (st < 0.18) s += (rnd() * 2 - 1) * Math.exp(-st * 25) * 0.3;
    // hats on 8ths
    const ht = ((b * 2) % 1) * beat / 2;
    if (ht < 0.04) s += (rnd() * 2 - 1) * Math.exp(-ht * 120) * t.hat;
    // bass
    if (inBeat < beat * 0.8) s += osc("sine", time * f / 2) * 0.22;
    // fade in/out
    const env = Math.min(1, time / 0.05, (seconds - time) / 0.4);
    out[i] = Math.max(-1, Math.min(1, s * env));
  }
  return out;
}

function wav(samples) {
  const buf = Buffer.alloc(44 + samples.length * 2);
  buf.write("RIFF", 0); buf.writeUInt32LE(36 + samples.length * 2, 4); buf.write("WAVE", 8);
  buf.write("fmt ", 12); buf.writeUInt32LE(16, 16); buf.writeUInt16LE(1, 20); buf.writeUInt16LE(1, 22);
  buf.writeUInt32LE(SR, 24); buf.writeUInt32LE(SR * 2, 28); buf.writeUInt16LE(2, 32); buf.writeUInt16LE(16, 34);
  buf.write("data", 36); buf.writeUInt32LE(samples.length * 2, 40);
  samples.forEach((v, i) => buf.writeInt16LE(Math.round(v * 32767), 44 + i * 2));
  return buf;
}

function writeAudio(base, data) {
  if (!FORCE && existsSync(`${base}.${AUDIO_EXT}`)) return;
  mkdirSync(path.dirname(base), { recursive: true });
  {
    if (hasFfmpeg) {
      writeFileSync(`${base}.wav`, data);
      execFileSync("ffmpeg", ["-y", "-loglevel", "error", "-i", `${base}.wav`, "-codec:a", "libmp3lame", "-b:a", "96k", `${base}.mp3`]);
      rmSync(`${base}.wav`);
    } else {
      writeFileSync(`${base}.wav`, data);
    }
  }
}

for (const p of SEED_PROJECTS) {
  for (const a of p.audio) {
    writeAudio(path.join(audioDir, `${p.slug}-${a.variant}`), wav(synth(p.bpm, a.tone, a.durationSeconds, hash(p.slug))));
  }
}
for (const e of SEED_CHALLENGE_ENTRIES) {
  const rel = seedEntryAudioPath(e).replace(/\.mp3$/, "");
  writeAudio(path.join(root, "public", rel), wav(synth(e.bpm, e.tone, e.durationSeconds, hash(e.id))));
}

// ---------- artwork ----------
function coverSvg(key, palette) {
  const rnd = seeded(hash(key));
  const [c1, c2] = palette;
  const bars = Array.from({ length: 24 }, (_, i) => {
    const h = 40 + rnd() * 260;
    return `<rect x="${60 + i * 20}" y="${300 - h / 2}" width="10" height="${h.toFixed(0)}" rx="5" fill="#F7F7F5" opacity="${(0.25 + rnd() * 0.6).toFixed(2)}"/>`;
  }).join("");
  const cx = (150 + rnd() * 300).toFixed(0), cy = (150 + rnd() * 300).toFixed(0);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 600 600" width="600" height="600">
<defs><linearGradient id="g" x1="0" y1="0" x2="1" y2="1"><stop offset="0" stop-color="${c1}"/><stop offset="1" stop-color="${c2}"/></linearGradient>
<radialGradient id="r" cx="${cx}" cy="${cy}" r="320" gradientUnits="userSpaceOnUse"><stop offset="0" stop-color="#F7F7F5" stop-opacity="0.18"/><stop offset="1" stop-color="#F7F7F5" stop-opacity="0"/></radialGradient></defs>
<rect width="600" height="600" fill="url(#g)"/><rect width="600" height="600" fill="url(#r)"/>${bars}</svg>\n`;
  return svg;
}
for (const p of SEED_PROJECTS) writeFileSync(path.join(artDir, `${p.slug}.svg`), coverSvg(p.slug, p.palette));
for (const c of SEED_CHALLENGES) writeFileSync(path.join(root, "public", seedChallengeCoverPath(c)), coverSvg(c.slug, c.palette));

// ---------- supabase/seed.sql ----------
const q = (v) => (v === null || v === undefined ? "null" : `'${String(v).replace(/'/g, "''")}'`);
const arr = (xs) => `array[${xs.map(q).join(", ")}]::text[]`;
const lines = [
  "-- AUXDROP seed data (generated by scripts/generate-seed-assets.mjs from src/lib/seed/data.ts).",
  "-- Demo creators/projects only. Audio + artwork paths starting with '/' are served by the",
  "-- Next.js app from public/seed, so no Storage upload is needed for seed content.",
  "-- Seed users have no password and cannot sign in.",
  "",
  "begin;",
  "",
];
for (const c of SEED_CREATORS) {
  lines.push(
    `insert into auth.users (instance_id, id, aud, role, email, encrypted_password, email_confirmed_at, raw_app_meta_data, raw_user_meta_data, created_at, updated_at)`,
    `values ('00000000-0000-0000-0000-000000000000', ${q(c.id)}, 'authenticated', 'authenticated', ${q(`${c.username.replace(/\./g, "-")}@seed.auxdrop.invalid`)}, '', now(), '{"provider":"email","providers":["email"]}', ${q(JSON.stringify({ username: c.username, display_name: c.displayName }))}, now(), now())`,
    `on conflict (id) do nothing;`,
    `insert into public.profiles (id, username, display_name, bio, location, roles)`,
    `values (${q(c.id)}, ${q(c.username)}, ${q(c.displayName)}, ${q(c.bio)}, ${q(c.location)}, ${arr(c.roles)})`,
    `on conflict (id) do update set username = excluded.username, display_name = excluded.display_name, bio = excluded.bio, location = excluded.location, roles = excluded.roles;`,
    "",
  );
}
for (const p of SEED_PROJECTS) {
  lines.push(
    `insert into public.projects (id, creator_id, slug, title, description, production_notes, category, genres, bpm, ai_disclosure, cover_image_path, plays_count, created_at)`,
    `values (${q(p.id)}, ${q(p.creatorId)}, ${q(p.slug)}, ${q(p.title)}, ${q(p.description)}, ${q(p.productionNotes)}, ${q(p.category)}, ${arr(p.genres)}, ${p.bpm}, ${q(p.aiDisclosure)}, ${q(`/seed/art/${p.slug}.svg`)}, ${p.playsCount}, ${q(p.createdAt)})`,
    `on conflict (id) do nothing;`,
  );
  p.audio.forEach((a) => {
    lines.push(
      `insert into public.audio_media (project_id, variant, label, storage_path, mime_type, file_size_bytes, duration_seconds)`,
      `values (${q(p.id)}, ${q(a.variant)}, ${q(a.label)}, ${q(`/seed/audio/${p.slug}-${a.variant}.${AUDIO_EXT}`)}, ${q(AUDIO_EXT === "mp3" ? "audio/mpeg" : "audio/wav")}, 0, ${a.durationSeconds})`,
      `on conflict (project_id, variant) do nothing;`,
    );
  });
  p.credits.forEach((c, i) => {
    lines.push(
      `insert into public.project_credits (project_id, credited_profile_id, credited_name, role_label, sort_order)`,
      `select ${q(p.id)}, ${q(c.creatorId ?? null)}, ${q(c.name)}, ${q(c.role)}, ${i}`,
      `where not exists (select 1 from public.project_credits where project_id = ${q(p.id)} and sort_order = ${i});`,
    );
  });
  lines.push("");
}
// Challenges are SQL-managed (no admin UI yet). Re-running the seed refreshes
// their windows relative to now(), which keeps a demo database lively.
const days = (n) => `now() + interval '${n} days'`;
lines.push("-- Challenges (edit or add rows here or in the SQL Editor; there is no admin UI yet).");
for (const c of SEED_CHALLENGES) {
  lines.push(
    "insert into public.challenges (id, slug, title, prompt, rules, category, cover_image_path, allow_portfolio_promotion, starts_at, ends_at)",
    `values (${q(c.id)}, ${q(c.slug)}, ${q(c.title)}, ${q(c.prompt)}, ${q(c.rules)}, ${q(c.category)}, ${q(seedChallengeCoverPath(c))}, ${c.allowPortfolioPromotion}, ${days(c.startsInDays)}, ${days(c.endsInDays)})`,
    "on conflict (slug) do update set title = excluded.title, prompt = excluded.prompt, rules = excluded.rules, category = excluded.category,",
    "  cover_image_path = excluded.cover_image_path, allow_portfolio_promotion = excluded.allow_portfolio_promotion, starts_at = excluded.starts_at, ends_at = excluded.ends_at;",
  );
}
lines.push("");
const slugById = new Map(SEED_CHALLENGES.map((c) => [c.id, c.slug]));
const startById = new Map(SEED_CHALLENGES.map((c) => [c.id, c.startsInDays]));
for (const e of SEED_CHALLENGE_ENTRIES) {
  lines.push(
    "insert into public.challenge_submissions (id, challenge_id, creator_id, title, notes, ai_disclosure, audio_storage_path, mime_type, file_size_bytes, duration_seconds, created_at)",
    `select ${q(e.id)}, c.id, ${q(e.creatorId)}, ${q(e.title)}, ${q(e.notes)}, ${q(e.aiDisclosure)}, ${q(seedEntryAudioPath(e))}, 'audio/mpeg', 0, ${e.durationSeconds}, ${days(startById.get(e.challengeId))} + interval '${e.enteredAfterHours} hours'`,
    `from public.challenges c where c.slug = ${q(slugById.get(e.challengeId))}`,
    "on conflict (challenge_id, creator_id) do nothing;",
  );
}
lines.push("", "commit;", "");
writeFileSync(path.join(root, "supabase/seed.sql"), lines.join("\n"));
console.log(`Generated ${SEED_PROJECTS.length} projects, ${SEED_CHALLENGES.length} challenges, ${SEED_CHALLENGE_ENTRIES.length} entries (${AUDIO_EXT} audio), artwork, and supabase/seed.sql`);
