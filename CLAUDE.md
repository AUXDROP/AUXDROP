# AUXDROP — Project Guidelines for Claude

## 1. Brand Positioning & Product Direction
AUXDROP (`auxdrop.com`) is a portfolio-first discovery, showcase, and creative-challenge platform built for music creators—adapting ArtStation's portfolio and community ecosystem to audio.

### Core Brand & Product Rules
- **Brand Essence & Promise:** Built for independent music creators to showcase their craft, build a permanent body of work, get discovered, and connect with collaborators and future opportunities (*Create. Showcase. Discover. Connect.*).
- **Portfolio-First, Not a Beat Store or Tournament Site:** Center the product on structured music projects and creator portfolios (audio previews, cover artwork, production/signal-chain notes, DAW/gear details, verified collaborator credits, and external links)—not beat-lease checkouts or ELO/bracket tournament stats.
- **Role of Creative Challenges:** Free beatmaker and audio challenges act as an ongoing participation and discovery engine. Eligible entries attach to a creator's permanent portfolio rather than disappearing when a challenge ends. Keep entry free at launch—no paid entry fees or cash prizes in MVP.
- **Target Creators:** Music producers and beatmakers first, expanding to mixing/mastering engineers, sound designers, film and game composers, session musicians, vocalists, and songwriters.
- **Staged Scope:** Focus MVP on portfolios, Explore discovery, creator profiles, free challenges, and platform safeguards. Do not build native payments, seller payouts, paid subscriptions, or job boards in MVP; support external storefront/release links instead.

## 2. Visual Identity & Design System
- **Show, Don't Tell, Start Immediately:** Open straight into real work and clear actions (ArtStation + Airbnb UX style)—do not put a tall marketing hero wall above the fold blocking the project grid.
- **Brand Attributes:** Precise, modern, credible, energetic, studio-grade, and creator-focused.
- **Logo Mark:** Use `public/icons/auxdrop_original_icon.svg` (`fill="currentColor"`; inline React version in `src/components/brand/Logo.tsx`) (`A` monogram + vertical waveform bars), rendering `#F7F7F5` on dark surfaces and `#09090B` on light surfaces.
- **Color Palette (Dark-Mode First):**
  - Primary Background (`Auxdrop Black`): `#09090B`
  - Elevated Surface / Cards (`Auxdrop Dark`): `#18181B`
  - Hairline Borders: `#27272A`
  - Primary Text (`Auxdrop White`): `#F7F7F5`
  - Secondary Text (`Auxdrop Silver`): `#A1A1AA`
  - Muted Text: `#71717A`
  - Primary Action / Signal Accent (`Auxdrop Signal`): `#FF3B30`
  - Secondary Brand Accent (`Auxdrop Electric`): `#7C3AED`
  - Functional Status (keep distinct from brand accents): Success `#22C55E`, Warning `#F59E0B`, Error `#EF4444`, Info `#3B82F6`
- **Typography & Information Design:**
  - Bold contemporary sans-serif display headings with tabular numerals for track durations, BPM, submission counts, and challenge timers.
  - Crisp, legible UI sans-serif for navigation, role/genre tags, production notes, and credit sheets.
  - Subtle, functional motion only (hover states, audio scrubber feedback, smooth transitions).

## 3. Shared Navigation & Page Blueprints
- **Shared Top Bar (Core Pages):** `Explore` | `Challenges` | `Creators` on the left, plus search and `Sign In` / `Start Portfolio` (or `Publish` when signed in) on the right. Keep unbuilt sections out of active top navigation.
- **Dedicated Auth Flow (`/auth` or modal):** Focused sign-in/sign-up without browsing clutter, redirecting back to the user's starting page.
- **Explore (`/explore` or `/`):** Sort/channel filter strip (`Trending`, `Latest`, `Beat Production`, `Mixing & Mastering`, `Sound Design`, `Film & Game Audio`, `Vocals`, `Session`) + dense responsive project card grid with cover artwork, single-stream inline audio play/pause, creator links, and inline action prompts.
- **Project Detail (`/projects/[slug]`):** Large artwork + prominent audio player (including optional A/B comparison toggle where provided), description, production/signal-chain notes, genre/mood/tool tags, AI disclosure badge (`Human-Performed`, `AI-Assisted`, `AI-Generated`), external links, collaborator credits, and related/creator projects.
- **Creator Profile (`/u/[username]`):** Compact header (avatar, banner, display name, `@handle`, roles, bio, location, external links, shareable URL copy action, follow/edit actions) above a filterable project grid and challenge entries.
- **Challenges (`/challenges`):** Active free challenge spotlight, rules/deadline/entry count, audio submission grid, and portfolio promotion action for eligible entries.
- **Publish (`/publish`):** Clean studio upload form for audio, cover artwork, project metadata, DAW/production notes, credits, AI disclosure tag, and external links.

## 4. Added Dev Items (Required Engineering Priorities)
1. **Audio Streaming, Storage & Upload Guardrails:** Implement strict server/client file-type, size, and duration validation, safe storage/CDN delivery, smooth single-stream playback and A/B switching, and bandwidth/storage cost controls from day one.
2. **Automated Test Suite & Release Verification:** Build automated unit, integration, and end-to-end tests covering auth, project publishing, audio playback, search/filtering, challenge submissions/portfolio promotion, rate limiting, reporting/moderation, and user data export/deletion before calling any slice complete.

## 5. Platform Safeguards & Working Conventions
- Enforce authentication, rate limiting, abuse/copyright reporting, admin moderation workflows, and user data export/deletion.
- Build in vertical, end-to-end slices (schema -> API/actions -> UI -> automated tests -> verification).
- Document environment variables, database migrations, and seed data, and never invent fake metrics, revenue figures, or unverified legal/rights claims.

## 6. Technical Baseline
- **App:** Next.js 15 (App Router), React 19, TypeScript strict, Tailwind CSS v4 (tokens in `src/app/globals.css` under `@theme`, used as `bg-ax-black`, `text-ax-silver`, `bg-ax-signal`, `text-status-error`, etc.).
- **Fonts:** Space Grotesk (display, `font-display`) + Inter (UI/body) via `next/font`. Use the `tabular` utility on BPM, durations, counts, and timers.
- **Backend:** Supabase Postgres + RLS, Auth, Storage (`@supabase/ssr`). Clients in `src/lib/supabase/`: `client.ts` (browser), `server.ts` (RSC/actions, plus a cookie-free public reader), `admin.ts` (secret key, server-only; never import from UI).
- **Audio:** One `<audio>` element app-wide, owned by `AudioPlayerProvider` and driven by the Zustand store in `src/components/audio/audio-store.ts`. Never render another `<audio>`; call `useAudioStore().toggle/play/selectSource`. A/B = `audio_media` rows with variants `comparison_a` / `comparison_b`.
- **Data fallback:** With no Supabase env vars, Explore serves `src/lib/seed/data.ts`. Keep the app runnable and tests green without credentials.
- **Hosting:** Vercel (repo-linked; PRs get Preview deployments).

## 7. Repo Map
```
src/app/                 routes: / (Explore), /explore (alias), /auth (stub), /api/health
src/components/          layout/ (TopNav, nav-config), explore/ (FilterBar), projects/ (ProjectCard, PlayButton), audio/ (provider, store, NowPlayingBar), brand/ (Logo)
src/lib/types.ts         domain enums + types (categories, AI disclosure, roles, variants)
src/lib/validation/      audio.ts (MIME/size/duration guardrails, storage paths), project.ts (Zod schemas, slugify, Explore params)
src/lib/projects/        explore filtering/sorting + Supabase queries
src/lib/seed/            sample creators/projects (source for public/seed/* and supabase/seed.sql)
src/lib/rate-limit.ts    app-level limiter (DB triggers are the authoritative backstop)
supabase/migrations/     schema, RLS, storage buckets + policies, rate-limit triggers, export/delete functions
supabase/seed.sql        generated by `npm run seed:assets`; do not hand-edit
src/tests/               unit/ (Vitest), integration/ (real Postgres), e2e/ (Playwright)
```

## 8. Commands
| Task | Command |
|---|---|
| Dev server | `npm run dev` |
| Type check | `npm run typecheck` |
| Unit tests | `npm test` |
| DB migration + RLS tests (throwaway local Postgres, no Docker) | `npm run test:db` |
| E2E (builds + serves on :3100) | `npm run test:e2e` |
| Everything | `npm run test:all` |
| Regenerate seed audio/art + `supabase/seed.sql` | `npm run seed:assets` (needs ffmpeg for MP3) |
| New migration | `npx supabase migration new <name>` |

**Definition of done for a slice:** schema → actions/API → UI → tests (unit + integration + e2e) all green in CI → checked on the Vercel Preview URL.

**Upload guardrails (keep client, server, DB, and buckets in sync):** MP3 `audio/mpeg`, WAV `audio/wav`/`audio/x-wav`, FLAC `audio/flac`; 25 MB and 600 s max per audio file; artwork JPEG/PNG/WebP up to 5 MB; 10 projects/uploads and 10 challenge entries per user per hour, 20 reports per hour.

## 9. Setup Checklist (Supabase + Vercel)
Never commit real keys. `.env.local` is gitignored; Vercel stores production values.

### A. Supabase project
1. Create a project at https://supabase.com/dashboard (pick the region closest to your users; save the database password in a password manager).
2. Collect three values:
   - **Project Reference ID**: Project Settings → General → "Project ID" (20 lowercase letters; also the subdomain in the project URL).
   - **Project URL**: click **Connect** in the top bar (or Project Settings → Data API) → `https://<project-ref>.supabase.co`.
   - **Keys**: Project Settings → **API Keys**. Copy the **publishable** key (`sb_publishable_...`) and the **secret** key (`sb_secret_...`). Legacy `anon` / `service_role` JWT keys also work (see `.env.example`).
3. Local env: `cp .env.example .env.local` and fill in `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`, `SUPABASE_SECRET_KEY`, `NEXT_PUBLIC_SITE_URL=http://localhost:3000`.
4. Link the CLI (installed as a dev dependency) and apply the schema:
   ```bash
   npx supabase login                       # opens the browser; or --token <personal access token>
   npx supabase link --project-ref <project-ref>   # asks for the database password
   npx supabase db push --remote --dry-run  # preview
   npx supabase db push --remote            # apply supabase/migrations/*
   ```
   CLI v3 targets the **local** stack by default, so `--remote` is required for the hosted project.
5. Sample data (dev/staging projects only, not production): `npx supabase db push --remote --include-seed`, or paste `supabase/seed.sql` into the SQL Editor. Seed users have no password and cannot sign in.
6. **Storage:** the migration creates `project-artwork` (public, 5 MB, JPEG/PNG/WebP), `project-audio` (public, 25 MB, MP3/WAV/FLAC), and `challenge-audio` (public, 25 MB, MP3/WAV/FLAC) with per-user folder policies. Confirm under Storage → Buckets; do not create them by hand.
7. **Auth URLs:** Authentication → URL Configuration.
   - Site URL: `https://auxdrop.com` (or the Vercel production URL until the domain is attached).
   - Redirect URLs: `http://localhost:3000/**`, `https://auxdrop.com/**`, and for Vercel Previews `https://*-<vercel-team-slug>.vercel.app/**`.
8. Check: `npm run dev`, then open http://localhost:3000/api/health and confirm `"supabaseConfigured": true`. Explore stops showing "Showing sample projects." once it reads from the database.

### B. Vercel project
1. https://vercel.com/new → Import `AUXDROP/AUXDROP` from GitHub. Framework preset: Next.js (auto-detected). Leave build/output settings at defaults; Node 22.
2. Project → Settings → **Environment Variables**:
   | Key | Production | Preview | Development |
   |---|---|---|---|
   | `NEXT_PUBLIC_SUPABASE_URL` | ✓ | ✓ | ✓ |
   | `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | ✓ | ✓ | ✓ |
   | `SUPABASE_SECRET_KEY` (mark **Sensitive**) | ✓ | ✓ | — |
   | `NEXT_PUBLIC_SITE_URL` | `https://auxdrop.com` | (leave unset) | `http://localhost:3000` |
   Alternatively, install the Supabase integration from the Vercel Marketplace to sync these automatically, then confirm the names match the table.
3. Deploy: the import triggers the first deployment; later, every push to `main` deploys Production and every PR gets a Preview URL. `NEXT_PUBLIC_*` values are inlined at build time, so **redeploy after changing them** (Deployments → ⋯ → Redeploy).
4. Domain: Settings → Domains → add `auxdrop.com` (and `www.auxdrop.com` → redirect), then update the Supabase Site URL.
5. Verify: open `<deployment-url>/api/health` (`supabaseConfigured: true`), play two tracks on Explore and confirm only one plays at a time.
6. Optional: `npx vercel link` and `npx vercel env pull .env.local` to sync env vars to your machine.
