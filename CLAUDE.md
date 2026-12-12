# AUXDROP — Project Guidelines for Claude

## 1. Brand Positioning & Product Direction
AUXDROP (`auxdrop.com`) is a portfolio-first discovery and showcase platform for **indie game audio**, adapting ArtStation's portfolio and community model to audio. Business plan revision of Dec 9, 2026 (owner decision): the beachhead is indie game-audio creators (sound designers, game composers, foley artists, dialogue editors, audio implementers) and the indie studios that hire them.

### Core Brand & Product Rules
- **Brand Essence & Promise:** Independent game-audio creators show their craft, build a permanent body of work, and get found by indie studios (*Create. Showcase. Discover. Connect.*).
- **Portfolio-First, Commerce Later:** Center the product on game-audio projects and creator portfolios: audio previews, cover art, game credit (game, studio, link), tools used, technical specs (loopable, sample rate, bit depth, channels), production/implementation notes, credits, and external links. Packs can link out to the creator's own store (itch.io, Gumroad, etc.), be free downloads, or be sold on AUXDROP (Stage 5: hosted WAVs, Stripe Connect checkout, 10% fee or 5% with Creator Pro). Studio inquiries are contact only; paid work goes through Scout Desk commissions.
- **Never claim engine compatibility:** Don't label anything Unity/Unreal/Godot/FMOD/Wwise-ready unless the creator supplied and tested those files. The only engine labels are pack "Creator-tested: <Engine> <version>" badges from `pack_deliverables` rows (engine + version + tested date + attestation, all required); never write "compatible" or "engine-ready". Admins can remove a label (`remove_pack_label()`), and "Misleading engine label" is a report reason. `tools_used` says what the creator worked with, not what a buyer's engine can load; show specs as "as described by the creator".
- **Challenges:** Free game-audio briefs (UI sets, foley passes, loops, stings), placed after the core sections in the nav and off the home page. Eligible entries attach to portfolios. No entry fees or cash prizes. No beatmaker battles; keep them only if they pull in the target audience.
- **Target Creators:** Sound designers and game composers first, then foley artists, dialogue editors, and audio implementers. Music roles (producer, vocalist, etc.) stay selectable but aren't featured.
- **Staged Scope:** Stage 1 = game-audio reframe (done). Stage 2 = stem mixer on project pages (done). Stage 3 = pack listings with external store links and Stage 4 = studio inquiries (built Dec 11, 2026 at the owner's request, ahead of the validation interviews; both stay free, with no checkout). Stage 5 (owner decision Dec 11, 2026: build it) = Stripe Connect checkout for packs, hosted pack files with generated engine layouts, Scout Desk commissions, and Creator Pro. Still no R2, FFmpeg workers, n8n, or job boards. Payments stay off until `STRIPE_SECRET_KEY` is set; the site works without it.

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
- **App shell (UI handoff, Dec 2026):** Primary nav = 240px left rail on desktop (logo, `Explore` | `Projects` | `Packs` | `Creators` | `Challenges`, then `About` / `Help`, then `Account` when signed in) that becomes a bottom tab bar on phones (`src/components/layout/SideNav.tsx`, items in `nav-config.ts`). Top bar = global search plus `Sign In` / `Start Portfolio` (or `Publish Project` + avatar when signed in). Keep unbuilt sections out of the navigation. Real accounts and projects never show invented metrics. Exception (owner decision, Dec 2026): the SAMPLE seed content shows the mockups' plays/likes/followers, verified and champion badges, leaderboards, and on-screen-only Follow/Like controls, all from `src/lib/seed/showcase.ts` keyed by seed ids/usernames. Remove or replace them with real data once follows/likes/plays exist in the schema.
- **Dedicated Auth Flow (`/auth` or modal):** Focused sign-in/sign-up without browsing clutter, redirecting back to the user's starting page.
- **Explore (`/explore` or `/`):** Sort/channel filter strip (`Trending`, `Latest`, `SFX`, `UI Audio`, `Ambience`, `Foley`, `Game Music`, `Adaptive Music`, `Implementation`) + dense responsive project card grid with cover artwork, single-stream inline audio play/pause, creator links, and inline action prompts.
- **Project Detail (`/projects/[slug]`):** Large artwork + prominent audio player (including optional A/B comparison toggle where provided), stem mixer when the project has 2+ stems, game credit panel, technical specs sheet (tabular numbers), tools, description, production/signal-chain notes, genre/mood/tool tags, AI disclosure badge (`Human-Performed`, `AI-Assisted`, `AI-Generated`), external links, collaborator credits, and related/creator projects.
- **Creator Profile (`/u/[username]`):** Compact header (avatar, banner, display name, `@handle`, roles, "Open to work" badge, bio, location, external links, shareable URL copy action, follow/edit actions) above a filterable project grid and challenge entries.
- **Challenges (`/challenges`):** Active free challenge spotlight, rules/deadline/entry count, audio submission grid, and portfolio promotion action for eligible entries.
- **Packs (`/packs`, `/packs/[slug]`, `/packs/new`, `/packs/[slug]/edit`):** browse with category / creator-tested engine / format / loopable / open-to-work filters; the detail page shows previews (the creator's own published projects, 1 to 12), the stem mixer for the first preview with stems, "Try it in a scene" (`ScenePreview`: loop one preview as a bed and fire the others), format facts "as described by the creator", license, creator-tested labels, "Get this pack on <store>" (`target="_blank" rel="noopener noreferrer nofollow ugc"`, href only through `safeStoreUrl()`), "Ask the creator", and Report.
- **Selling (`/packs/[slug]/files`, `/account/selling`, `/account/purchases`, `/account/plan`, `/account/analytics`):** creators upload WAVs, set a price (free or $1 to $1,000), connect Stripe payouts, see sales; buyers see orders, license keys, and download links per layout; Creator Pro upgrade / billing portal; Pro analytics (anonymous daily counts + sparklines; upsell for free creators).
- **Scout Desk (`/account/commissions`, `/account/commissions/[id]`):** `HireButton` on open-to-work profiles and pack pages → request (title, brief, budget, deadline) → creator quotes (pay on AUXDROP or direct) → studio accepts or pays → creator delivers (https link + note) → studio completes or asks for changes. Message thread per commission.
- **For studios (`/studios`):** hire by role, open-to-work creators, packs by engine, how contact works. Linked from the Explore intro and the info links.
- **Inquiries (`/account/inquiries`):** signed-in users contact a creator who is open to work (or about one of their packs) with `ContactButton`; received / sent tabs, mark read, delete, block, reply by email.
- **Publish (`/publish`):** Clean studio upload form for audio, cover artwork, project metadata, game credit, tools used, technical specs, DAW/production notes, credits, AI disclosure tag, and external links.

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
- **Audio:** One active playback engine at a time. Single tracks: one `<audio>` element app-wide, owned by `AudioPlayerProvider` and driven by the Zustand store in `src/components/audio/audio-store.ts`. Never render another `<audio>`; call `useAudioStore().toggle/play/selectSource`. A/B = `audio_media` rows with variants `comparison_a` / `comparison_b`.
- **Stem mixer (Stage 2):** `src/components/projects/StemMixer.tsx` (Web Audio: one `AudioContext`, one `GainNode` per stem, all layers started on the same clock; mixing rules in `src/lib/audio/stem-mix.ts`). Stems = `audio_media` rows with variant `stem`, `sort_order` 0..5 (intensity order; first = base layer), optional `default_gain`; 2 to 6 per project, 120 s each, project-audio only, and a `primary` mix is required. They are `ProjectDetail.stems` (Explore only gets `stemCount`) and never appear in the single-track sources. Stems load only when someone presses play in the mixer. Playing claims `stemOwner` in the audio store (pausing the single track); starting a single track clears it and the mixer stops. The server re-reads every stem's length from its header and rejects sets that differ by more than 50 ms. Seed stems are FLAC (MP3 encoder padding breaks loops).
- **Backend modes** (`src/lib/backend.ts`): `supabase` when URL + publishable key are set; otherwise `local` in dev/tests (seed projects + an in-memory auth/publish/storage backend in `src/lib/local/`, `src/lib/auth/local.ts`, `src/lib/publish/local-backend.ts`) or `none` on a production build (seed projects only; /auth says accounts aren't connected). Playwright sets `AUXDROP_LOCAL_DEMO=1`. Keep the app runnable and tests green without credentials, and keep the local backend's rules in step with the migrations.
- **Auth:** `getCurrentUser()` (`src/lib/auth/session.ts`) for the signed-in user in any mode. Server actions in `src/app/auth/actions.ts`; Supabase email links land on `/auth/callback`. Always pass redirect targets through `safeNext()`. Pages that need a user `redirect(authUrl(path))`.
- **Publishing:** `src/lib/publish/service.ts` holds the rules (backend-agnostic): `prepareUploads` (validate + quota + server-chosen paths + signed upload URLs) → browser uploads straight to Storage (keeps 25 MB bodies off Vercel functions) → `publishProject` (re-check real size, magic bytes, and duration from file headers via `src/lib/validation/audio-metadata.ts`, then `publish_project()` RPC as the user so RLS applies). Uploaded files are removed if anything fails.
- **Challenges (Slice 3, admin UI in Slice 4):** admins create, edit, and delete (only when there are no entries) challenges at `/admin/challenges`; RLS allows these writes only when `is_admin()`. Optional cover images upload to `project-artwork/<admin id>/challenge-*` and are verified like project artwork. SQL still works for bulk edits. Entries follow the publish pattern (`prepareEntryUpload` → signed upload into `challenge-audio/<challenge>/<user>/` → `submitEntry` verifies the header). One entry per creator (unique constraint), only while open (RLS), file facts locked by `protect_submission_columns`. "Add to portfolio" calls `promote_challenge_entry()`: the project's `audio_media` row points at the entry file (`bucket = 'challenge-audio'`), so nothing is re-uploaded, and the AI disclosure is copied from the entry.
- **Search:** nav search goes to `/search` (Projects / Creators tabs) via `search_catalog()` (pg_trgm, typo-tolerant). `/` and `/explore` still accept `?q=` as an exact filter. Without Supabase, `src/lib/search/fuzzy.ts` mirrors the scoring.
- **Moderation (Slice 4):** `ReportButton` (`src/components/moderation/`) on project pages, profiles, and challenge entries → `fileReportAction` (`src/app/report-actions.ts`) → `src/lib/moderation/service.ts`. Reasons match the `moderation_reports` CHECK: copyright, non_consensual_voice_likeness, spam, misleading_ai, other (other needs 10+ characters of details). Limits: 20 reports/hour (app limiter + DB trigger), one open report per reporter + target (partial unique index), target must exist and can't be your own (`check_report_target` trigger).
  - **Admins = rows in `public.admin_users`** (decision: a database table, not an env allowlist, so RLS and the SQL functions can check it). No API can write it; add admins in the SQL Editor (§9 A.9). `is_admin()` is the single check. Local demo backend: `AUXDROP_LOCAL_ADMINS` usernames instead (Playwright uses `e2eadmin*`).
  - `/admin` (reports queue: open / reviewing / resolved / dismissed, notes, hide/unhide) and `/admin/challenges`. The layout redirects signed-out visitors to sign in and returns a 404 to non-admins; every server action re-checks, and the database checks again. Pages also check (layouts and pages render in parallel).
  - Hiding sets `hidden_at` on `projects`, `profiles`, or `challenge_submissions` via `set_content_hidden()`; RLS then drops it (and, for a hidden profile, all their projects and entries) from every public read, including `search_catalog()` and `creator_directory()`. Owners and admins still see it; owners can't change `hidden_at` (`protect_moderation_columns`). Hiding resolves the target's open reports. Files stay in their public bucket (URL-reachable if someone kept the link) until the owner or an admin deletes them. Reviews use `review_report()`. Both functions, and challenge changes, write `moderation_actions` (audit log; admins can read it).
  - Without Supabase, `src/lib/moderation/local-backend.ts` mirrors these rules and `isLocallyHidden()` filters the local read models.
- **Web Audio lifecycle (mobile Safari):** `src/lib/audio/web-audio.ts`. At most one live `AudioContext` app-wide: `acquireAudioContext(owner, onDisposed)` disposes every other engine first. `disposeEngine()` stops sources, disconnects every node, and closes the context; components call it on unmount (also mid-load) and `suspendIdle()` when paused. New Web Audio features must use these helpers.
- **Packs (Stage 3):** tables `packs`, `pack_items` (own published projects, `check_pack_item`), `pack_deliverables` (structured `target` enum + `engine_version` NOT NULL + `tested_on` not in the future + `attested` true; one per engine). Writes go through `save_pack(jsonb)` (security invoker, so RLS applies). `store_url` CHECK `^https://`, validated by zod (`src/lib/validation/pack.ts`) and re-checked at render (`safeStoreUrl`). Rules in `src/lib/packs/service.ts`; Supabase/local backends; reads in `queries.ts` (seed fallback); filters in `filters.ts`. 10 new packs per hour. Seed packs (`SEED_PACKS`) link to `https://example.com/auxdrop-sample/<slug>` and carry no engine labels.
- **Inquiries (Stage 4):** `inquiries` + `inquiry_blocks`. `check_inquiry()` sets the sender and `reply_email` from `auth.users` (can't be spoofed), requires the recipient open to work or owning the pack, refuses blocked senders, and limits 10 per sender per 24 h and 2 per sender + creator per 24 h (the app limiter and the local backend mirror it). Clients can only change `read_at`. Anon has no grants. The creator's email is never stored there or sent to browsers: `src/lib/inquiries/mailer.ts` (server-only) looks it up with the secret key and sends through Resend (`RESEND_API_KEY`, `INQUIRY_EMAIL_FROM`) with Reply-To = the studio; the action returns only `emailStatus`. Without Resend the inquiry still lands in the inbox (`email_status = 'not_configured'`).
- **Commerce (Stage 5):** `src/lib/commerce/`. `gateway.ts` picks `stripe` (STRIPE_SECRET_KEY + Supabase secret key), `demo` (local backend: completes orders instantly, no money), or `off`. Stripe calls use plain `fetch` (`stripe.ts`, form-encoded, Stripe-Version 2024-06-20, idempotency keys `checkout-<orderId>` / `acct-<userId>`). Connect = **Express accounts + destination charges** (`application_fee_amount` + `transfer_data.destination`). Fees in `fees.ts`: 1000 bps standard, 500 bps Pro (`platform_fee_bps()` in SQL is the source of truth). `service.ts` holds the rules; `handleStripeEvent` updates orders/commissions/plans from the webhook (`/api/stripe/webhook`, HMAC-verified, 300 s tolerance, 500 on failure so Stripe retries). Orders are written only with the secret key (no client writes); `orders_one_paid_pack` stops double purchases. A payment that can't be honoured (a second checkout for a pack already owned, or a commission already paid, cancelled, declined, or re-quoted while Checkout was open) is refunded in full by the webhook (`reverse_transfer` + `refund_application_fee`, idempotency key `refund-<pi>`); if the refund call fails the webhook returns 500 so Stripe retries. Disputes (chargebacks, migration `20261215000000_order_disputes.sql`): `charge.dispute.created` moves a paid order to `disputed` at once (downloads refused: `loadPackDownload` and `owns_pack_purchase()` only accept `paid`; no second checkout for that pack while open); `charge.dispute.closed` records `dispute_outcome` once: `won` / `warning_closed` / `prevented` restore `paid`, `lost` sets `refunded`, blocks re-buying that pack, and reverses what's left of the creator's transfer (`reverseDisputedTransfer`, idempotency key `dispute-reversal-<dispute id>`, `transfer_reversed_at`; a failed reversal returns 500 so Stripe retries). A late `created` after `closed` does nothing. The creator is emailed on open and on close (`createEmailNotifier`; email failures are logged, never fail the webhook). Only `customer.subscription.*` events can turn a tracked subscription off or back on; an old subscription ending never cancels a newer live one. The webhook only gets platform events; payout status refreshes when the creator returns from onboarding (`/account/selling?connected`).
- **Pack files + packaging (Stage 5):** private bucket `pack-files` (WAV only, 50 MB per file, 200 files and 500 MB per pack, 2 GB with Pro; 300 uploads/hour on their own quota). `src/lib/pack-files/` follows the publish pattern (signed upload → `confirmPackFiles` probes the header with `probeWav` in `src/lib/validation/wav.ts`, which also reads loop points from the `smpl` chunk). Downloads: `/api/packs/[slug]/download?target=wav|unity|unreal|godot|fmod|wwise` streams a stored ZIP built on the fly (`src/lib/packaging/zip.ts` + `layouts.ts`: Unity `.meta`, Godot `.import`, Unreal import script + CSV, FMOD script, Wwise TSV, plus UCS CSV, manifest, README, LICENSE with the buyer's key), or `?file=<id>` for one WAV. Allowed for the owner, admins, free packs, and paid buyers (`loadPackDownload`). Generated layouts are import helpers, never "Creator-tested" labels; those still come only from `pack_deliverables`.
- **Scout Desk (Stage 5):** `commissions` + `commission_messages`. `check_commission()` forces the studio, requires the creator open to work (or a source pack), honours `inquiry_blocks`, and limits 5 per studio per day and 2 per studio + creator per day. Every status change goes through `commission_action()` (security definer; who may do what is in `TRANSITIONS`, `src/lib/commissions/service.ts`). AUXDROP-paid quotes activate from the webhook. Emails via `src/lib/notify/email.ts` (Resend, server-only; no-op without keys); no email address ever reaches the client.
- **Creator Pro:** `creator_plans` (written only by the webhook / secret key), `is_pro()`; $9/month (`STRIPE_PRO_PRICE_ID`) or $79/year (`STRIPE_PRO_YEARLY_PRICE_ID`) subscription Checkout; Pro lowers the fee to 5%, raises pack storage to 2 GB, shows a PRO badge on the profile, and adds the two perks below.
- **Pro priority placement** (migration `20261216000000_creator_pro_perks.sql`, pure rules in `src/lib/search/pro-boost.ts`): `search_catalog()` adds +0.1 to a Pro creator's project/creator/pack match only after it passes the 0.5 threshold (returns a `pro` flag); `creator_directory()` lists Pro creators first in the default "projects" sort (returns `is_pro`; "newest" unchanged); `/studios` puts Pro creators' packs first via `pro_creator_ids()` (`src/lib/creators/pro.ts`). Order inside each group never changes. Cards show a small `ProMarker` only where `creator.isPro` is set (search, directory, studios). The local backend mirrors all three (`isLocalPro`).
- **Pro analytics** (`/account/analytics`, `src/lib/analytics/`): `creator_stats_daily` holds anonymous daily counters per project (`play`, `audition`) or pack (`pack_view`, `store_click`), with no viewer id, IP, or user agent. Only `record_creator_stat()` writes (service role only; skips hidden/unpublished subjects and the creator's own visits via `p_viewer`). Browsers send `sendStat()` beacons (once per subject per page session) to `POST /api/stats`, which drops bots, rate-limits per IP (300/hour) and de-duplicates per account or IP + metric + subject for 30 min in memory, and always answers 204. Plays fire from `AudioPlayerProvider` (tracks with `statsProjectId`), auditions from `StemMixer` (`statsProjectId` prop), views from `<StatBeacon>` and clicks from `<TrackedLink>` on pack pages. Inquiries over time come from `inquiries`. RLS: a creator reads only their own rows and only while `is_pro()`; the page also checks `getCreatorPlan().isPro` server-side and shows free creators an upsell.
- **Profiles:** avatar/banner live in `project-artwork/<user_id>/profile-*` (CHECK `profiles_media_paths`); `username`, `id`, `created_at` cannot be changed by clients.
- **SEO:** `src/lib/seo/` (`pageMetadata()` = title + description + canonical + Open Graph + Twitter for every public page; JSON-LD builders in `structured-data.ts`, rendered with `<JsonLd>`; no plays/likes/follower numbers in structured data). `src/app/sitemap.ts` (static pages + published projects, creators with projects, challenges; RLS hides moderated content), `robots.ts` (blocks /admin, /account, /api, /auth, /publish, /search; blocks everything on Vercel Preview), `manifest.ts`, `apple-icon.tsx`, and generated 1200×630 share cards (`opengraph-image.tsx` at the root and in `projects/[slug]`, `u/[username]`, `challenges/[slug]`). New public pages use `pageMetadata()`; private ones set `robots: { index: false }`.
- **Hosting:** Vercel (repo-linked; PRs get Preview deployments).

## 7. Repo Map
```
src/app/                 routes: / (Explore), /explore, /projects, /about, /help, /auth (+ /auth/callback), /publish, /projects/[slug], /u/[username], /account,
                         /account/profile (profile editor), /challenges, /challenges/[slug], /creators, /search,
                         /admin (reports queue), /admin/challenges (+ /new, /[id]),
                         /packs (+ /new, /[slug], /[slug]/edit, /[slug]/files), /studios, /account/inquiries,
                         /account/selling, /account/purchases, /account/plan, /account/analytics, /account/commissions (+ /[id]),
                         /api/stripe/webhook, /api/packs/[slug]/download, /api/stats,
                         /api/health, /api/account/export, /api/local-storage + /api/local-media (local demo backend only)
src/components/          layout/ (TopNav, AuthLinks, nav-config, SearchField), challenges/ (Countdown, EntryCard, EnterChallengeForm, YourEntry, PromoteForm), creators/, explore/, projects/ (ProjectCard, PlayButton, ProjectPlayer, AiBadge), publish/ (PublishForm), auth/, profile/, forms/, audio/, brand/
src/lib/types.ts         domain enums + types (categories, AI disclosure, roles, variants)
src/lib/validation/      audio.ts (MIME/size/duration guardrails, storage paths), audio-metadata.ts (magic bytes + WAV/FLAC/MP3 duration),
                         project.ts (slugify, Explore params), publish.ts (publish/credit/link/AI-disclosure schemas)
src/lib/projects/        explore filtering/sorting; queries.ts (Supabase reads), local-source.ts (seed + local demo reads)
src/lib/auth/            redirect.ts (safeNext), schemas.ts, session.ts (getCurrentUser), local.ts (demo auth)
src/lib/publish/         service.ts (rules), supabase-backend.ts, local-backend.ts
src/lib/account/         data export + account deletion (Supabase and local)
src/lib/moderation/      service.ts (report / review / hide / challenge admin rules), supabase-backend.ts, local-backend.ts, backend-for-user.ts (getAdminContext)
src/lib/challenges/      service.ts (enter / withdraw / promote rules), queries.ts, local-source.ts (seed windows relative to now), status.ts
src/lib/commerce/        fees, Stripe client, gateway, checkout/webhook rules, stores;  src/lib/pack-files/ upload + download rules;  src/lib/packaging/ zip + engine layouts;  src/lib/commissions/ Scout Desk rules + backends
src/lib/packs/           pack rules (service.ts), filters, queries, Supabase/local backends;  src/lib/inquiries/ inquiry rules, mailer (Resend, server-only), backends
src/lib/audio/           stem-mix.ts (mixer math), web-audio.ts (one live AudioContext, dispose/suspend helpers)
src/lib/analytics/       Pro analytics: metrics + aggregation (pure), service (record + read), beacon (client)
src/lib/creators/        directory query + filters, pro.ts (pro_creator_ids);  src/lib/profile/ profile editor rules;  src/lib/search/ fuzzy.ts (trigram mirror of pg_trgm) + queries.ts
src/lib/upload-client.ts browser helpers: measureDuration, uploadToTarget (signed URL or local demo route)
src/lib/backend.ts       supabase | local | none
src/lib/seed/            sample creators/projects/challenges/entries (source for public/seed/* and supabase/seed.sql)
src/lib/rate-limit.ts    app-level limiter (DB triggers are the authoritative backstop)
supabase/migrations/     schema, RLS, storage buckets + policies, rate-limit triggers, export/delete functions
supabase/seed.sql        generated by `npm run seed:assets`; do not hand-edit
src/tests/               unit/ (Vitest), integration/ (publish flow on the local backend; schema/RLS on real Postgres), e2e/ (Playwright), helpers/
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

**Upload guardrails (keep client, server, DB, buckets, and the local backend in sync):** MP3 `audio/mpeg`, WAV `audio/wav`/`audio/x-wav`, FLAC `audio/flac`; 25 MB and 600 s max per audio file (the server reads duration from the file header, never trusts the client); stems: 2 to 6 per project, 120 s each, same length within 50 ms (server header check); artwork JPEG/PNG/WebP up to 5 MB; 10 projects per user per hour, 40 uploaded files per user per hour (`upload_log`), 10 challenge entries per hour, 20 reports per hour, 10 new packs per hour, 10 inquiries per day per sender and 2 per day to the same creator; pack files WAV only, 50 MB each, 200 and 500 MB per pack (2 GB Pro), 300 per hour on their own quota; 20 checkouts per hour, 60 downloads per hour, 5 commission requests per day (2 to one creator), 60 commission messages per hour; analytics beacons 300 per hour per IP and one count per visitor + metric + subject per 30 min. Direct client inserts into the buckets are disabled; uploads use server-issued signed URLs.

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
   CLI v3 targets the **local** stack by default, so `--remote` is required for the hosted project. Migrations run in filename order: `20261207000000_init_auxdrop.sql` (tables, RLS, buckets, rate limits, export/delete) then `20261207100000_slice2_auth_publish.sql` (publish RPC, folder-scoped RLS, protected columns, upload quota, username handling, export v2), then `20261207110000_slice3_challenges_creators_search.sql` (revokes public execute on Supabase's `rls_auto_enable()`, entry audio format/size/label, `promote_challenge_entry()`, profile guards, pg_trgm `search_catalog()`, `creator_directory()`), then `20261207120000_slice4_moderation_admin.sql` (`admin_users` + `is_admin()`, `hidden_at` on projects/profiles/entries with RLS, report review fields + one-open-report index + target check, `review_report()`, `set_content_hidden()`, `moderation_actions` audit log, admin challenge policies), then `20261211000000_game_audio_reframe.sql` (game-audio categories with remap of old rows, project game credit + technical columns, new roles + `open_to_work`, `publish_project()` / `search_catalog()` / `creator_directory()` updates), then `20261212000000_stem_mixer.sql` (`stem` variant, `sort_order` + `default_gain`, partial unique indexes, stem rules, `publish_project()` stem checks), then `20261213000000_packs_inquiries.sql` (`packs`, `pack_items`, `pack_deliverables`, `save_pack()`, `inquiries` + `inquiry_blocks` with `check_inquiry()`, pack report target + `misleading_compatibility` reason, `remove_pack_label()`, `search_catalog()` with packs, export v3), then `20261214000000_commerce_packaging_commissions.sql` (nullable `store_url` + `price_cents`, `creator_plans`, `payout_accounts`, `pack-files` bucket + `pack_files`, upload quota split, `commissions` + `commission_action()` + `commission_messages`, `orders`, `pack_sale()`, export v4), then `20261215000000_order_disputes.sql` (`disputed` order status, dispute id/status/outcome/timestamps, `transfer_reversed_at`, `orders_one_paid_pack` covers disputed), then `20261216000000_creator_pro_perks.sql` (`creator_stats_daily` + `record_creator_stat()`, `pro_creator_ids()`, Pro boost in `search_catalog()` and `creator_directory()`). Never edit a migration that has been pushed; add a new one with `npx supabase migration new <name>`.
5. Sample data (dev/staging projects only, not production): `npx supabase db push --remote --include-seed`, or paste `supabase/seed.sql` into the SQL Editor. Seed users have no password and cannot sign in. Re-running the seed refreshes the sample challenge windows relative to `now()`. For production challenges, use `/admin/challenges` once you are an admin (step 9).
6. **Storage:** the migrations create `project-artwork` (public, 5 MB, JPEG/PNG/WebP), `project-audio` (public, 25 MB, MP3/WAV/FLAC), and `challenge-audio` (public, 25 MB, MP3/WAV/FLAC). Confirm under Storage → Buckets (size limit + allowed MIME types shown per bucket); do not create them by hand. Browsers can't insert into these buckets directly: the app issues signed upload URLs with the **secret key** after checking the hourly quota, then verifies each file. Owners can still update/delete files in their own `<user_id>/` folder. The 600 s duration limit is enforced by the app (header inspection) and the `audio_media.duration_seconds` CHECK, not by Storage.
7. **Auth:**
   - Authentication → **URL Configuration**: Site URL `https://auxdrop.com` (or the Vercel production URL until the domain is attached). Redirect URLs: `http://localhost:3000/**`, `https://auxdrop.com/**`, and for Vercel Previews `https://*-<vercel-team-slug>.vercel.app/**`. Sign-up confirmation links go to `<origin>/auth/callback?next=<page>`, which these wildcards cover.
   - Authentication → **Sign In / Providers → Email**: keep **Confirm email** on for production (users see "Check your email" and the link brings them back to where they started). Set **Minimum password length** to 8 to match the form. For quick testing on a dev project you can turn Confirm email off; sign-up then signs in immediately.
   - The default confirmation email works when the link is opened in the same browser used to sign up. To allow confirming on another device, edit Authentication → **Emails → Confirm signup** so the link is `{{ .SiteURL }}/auth/callback?token_hash={{ .TokenHash }}&type=email` (the user then lands on Explore, signed in).
   - The built-in Supabase email sender is rate-limited and meant for testing; add custom SMTP (Authentication → Emails → SMTP) before launch.
8. Check: `npm run dev`, then open http://localhost:3000/api/health and confirm `"backend": "supabase"`, `"supabaseConfigured": true`, `"secretKeyConfigured": true`. Explore stops showing "Showing sample projects." once it reads from the database. Then sign up at `/auth`, publish at `/publish`, and confirm the project page, your `/u/<username>` profile, and Storage → `project-audio/<your user id>/` all show it.
9. **Make yourself an admin** (after the Slice 4 migration is pushed and you have signed up on the site). SQL Editor → New query → run, with your own username:
   ```sql
   insert into public.admin_users (user_id, note)
   select id, 'founder' from public.profiles where username = 'your-username';
   ```
   Then sign in and open `/admin` (or **Account → Open admin**). To remove an admin: `delete from public.admin_users where user_id = (select id from public.profiles where username = 'their-username');`. The app has no screen for this on purpose.

### B. Vercel project
1. https://vercel.com/new → Import `AUXDROP/AUXDROP` from GitHub. Framework preset: Next.js (auto-detected). Leave build/output settings at defaults; Node 22.
2. Project → Settings → **Environment Variables**:
   | Key (either name works) | Production | Preview | Development |
   |---|---|---|---|
   | `NEXT_PUBLIC_SUPABASE_URL` or `SUPABASE_URL` | ✓ | ✓ | ✓ |
   | `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` or `SUPABASE_ANON_KEY` (or `SUPABASE_PUBLISHABLE_KEY`) | ✓ | ✓ | ✓ |
   | `SUPABASE_SECRET_KEY` or `SUPABASE_SERVICE_ROLE_KEY` (mark **Sensitive**; required for publishing + account deletion) | ✓ | ✓ | — |
   | `NEXT_PUBLIC_SITE_URL` or `SITE_URL` | `https://auxdrop.com` | (leave unset) | `http://localhost:3000` |
   The unprefixed public names are copied onto `NEXT_PUBLIC_*` by `next.config.ts` at build time, so the browser still gets the URL and anon key. The service-role/secret key is never copied, and must never be given a `NEXT_PUBLIC_` name. `RESEND_API_KEY` (Sensitive, Production + Preview) sends studio inquiry emails; set `INQUIRY_EMAIL_FROM` (e.g. `AUXDROP <inquiries@auxdrop.com>`) to an address on a domain verified in Resend. Auth emails still go through Supabase Auth SMTP. Payments (all Sensitive, Production + Preview): `STRIPE_SECRET_KEY`, `STRIPE_WEBHOOK_SECRET` (webhook endpoint `https://auxdrop.com/api/stripe/webhook`, events `checkout.session.completed`, `checkout.session.async_payment_succeeded`, `checkout.session.async_payment_failed`, `checkout.session.expired`, `charge.refunded`, `charge.dispute.created`, `charge.dispute.closed`, `customer.subscription.created/updated/deleted`), `STRIPE_PRO_PRICE_ID`, `STRIPE_PRO_YEARLY_PRICE_ID`. In Stripe, enable Connect as a marketplace (platform collects, pays out sellers) with Express accounts.
   Alternatively, install the Supabase integration from the Vercel Marketplace to sync these automatically, then confirm the names match the table.
3. Deploy: the import triggers the first deployment; later, every push to `main` deploys Production and every PR gets a Preview URL. `NEXT_PUBLIC_*` values are inlined at build time, so **redeploy after changing them** (Deployments → ⋯ → Redeploy).
4. Domain: Settings → Domains → add `auxdrop.com` (and `www.auxdrop.com` → redirect), then update the Supabase Site URL.
5. Verify: open `<deployment-url>/api/health` (`backend: "supabase"`, `secretKeyConfigured: true`), play two tracks on Explore and confirm only one plays at a time, then run the Slice 2 smoke test below.
   Do **not** set `AUXDROP_LOCAL_DEMO` on Vercel.
6. Optional: `npx vercel link` and `npx vercel env pull .env.local` to sync env vars to your machine.
7. **If the live URL shows Vercel's plain `404: NOT_FOUND` page** (not the AUXDROP-styled 404), the deployment isn't serving the app. `vercel.json` pins framework `nextjs`, `npm ci`, and `npm run build`; also check in the dashboard:
   - Settings → **Build and Deployment**: Framework Preset **Next.js**; Root Directory **empty** (the app is at the repo root); Output Directory override **off**; Node.js **22.x**.
   - Settings → **Environments → Production**: branch tracking is **`main`**.
   - Deployments: the newest **Production** deployment is from `main` at the latest commit and is **Ready** (a failed build serves nothing). Open its Build Logs if not.
   - Settings → **Domains**: the URL you open is attached to this project (a `*.vercel.app` alias from a deleted or other project also returns `NOT_FOUND`).
   - Then Deployments → newest Production → ⋯ → **Redeploy** (untick "Use existing Build Cache"). `/api/health` reports the deployed `commit`.

### C. Slice 2 smoke test (Preview or Production, after A + B)
1. Signed out, open `/publish` → you land on `/auth?next=%2Fpublish`. Create an account → confirm the email → you return to `/publish` and the nav shows **Publish** + your avatar.
2. Publish a WAV/MP3/FLAC (≤ 25 MB, ≤ 10 min) with artwork, BPM, DAW, a credit with an `@username`, an AI disclosure, and an https link → you land on `/projects/<slug>`; it plays, and A/B switches if you uploaded two versions.
3. The project appears on Explore (Latest) and on `/u/<username>`.
4. Try a 12-minute file or a renamed `.txt` → rejected with a clear message, and nothing is left in Storage.
5. `/account` → **Download my data** returns JSON; **Delete my account** removes the profile, projects, and Storage files.

### D. Slice 3 smoke test (after the Slice 3 migration is pushed)
1. The nav shows **Explore | Projects | Creators | Challenges**. `/challenges` shows an open spotlight with a ticking countdown and entry count (with seed data, or after you insert a challenge).
2. Signed in, open an open challenge → upload a WAV/MP3/FLAC → it appears under **Your entry** and in the entries grid; the form is gone (one entry per creator). Play two entries: only one plays.
3. **Add to portfolio** → add artwork → you land on the new project; its audio plays from `challenge-audio` (Storage shows no second copy in `project-audio`).
4. `/u/<you>` → **Edit profile**: set avatar, banner, roles, bio, location, a link → they show on your profile and in `/creators` (try the role and location filters and the Newest sort).
5. Nav search: type a misspelled creator name (e.g. `nightshfit` with seed data) → Projects and Creators tabs both find it.


### E. Slice 4 smoke test (after the Slice 4 migration is pushed and you are an admin)
1. With a second account (or a private window), open any project → **Report** → pick **Spam** → **Send report** → "Thanks". Report it again → "You've already reported this".
2. As the admin: **Account → Open admin** → the report is under **Open** with the details. Tap **Mark reviewing**, then **Hide project** → the report moves to Resolved, and the project 404s and disappears from Explore, search, and the creator's profile.
3. **Resolved** tab → **Unhide** → the project is back.
4. **Challenges → New challenge** → fill title + prompt, set **Closes** in the future → it appears on `/challenges` as Open. Edit the title, then delete it (only possible while it has no entries).
5. Signed in as a non-admin, `/admin` shows the 404 page.

### F. Stage 1 (game-audio reframe) smoke test (after `20261211000000_game_audio_reframe.sql` is applied)
1. Explore shows the channels SFX, UI Audio, Ambience, Foley, Game Music, Adaptive Music, Implementation; the nav reads **Explore | Projects | Creators | Challenges**; no beatmaker wording anywhere.
2. `/publish` → fill **Game credit** (game, studio, https link), **Tools used**, and **Technical specs** → the project page shows the Game credit panel, a Technical specs sheet, and the tools.
3. **Edit profile** → pick **Audio Implementer**, tick **Open to work** → the badge shows on your profile; `/creators?open=1` lists you.
4. Search for a game title or a tool (e.g. `fmod` with seed data) → matching projects appear.

### G. Stage 2 (stem mixer) smoke test (after `20261212000000_stem_mixer.sql` is applied)
1. With seed data, Explore shows a **4 stems** chip on Neon Runner; its project page shows the **Stem mixer** with Pad, Bass, Drums, Lead.
2. Press play in the mixer: the layers play together and loop without a gap. **S** on Drums plays only drums; **M** mutes a layer; the faders change levels; dragging **Intensity** to 0 leaves only the first layer.
3. Press the main player's play: the mixer stops. Press the mixer's play: the main player pauses. Only one ever plays.
4. `/publish` → main audio + **Add stems** (two or more files of the same length, WAV or FLAC) → the new project page shows the mixer. One stem alone, or stems of different lengths, are refused with a clear message.

### H. Stage 3/4 (packs + inquiries) smoke test (after `20261213000000_packs_inquiries.sql` is applied)
1. The nav shows **Packs**. `/packs` lists packs (seed data shows three samples); the engine chips filter by creator-tested engine.
2. Signed in with a published project: **List a pack** → pick the project, title, an `http://` store link → refused; change it to `https://` → tick Unity, version `6.0`, a past date, and the attestation → the pack page shows **Creator-tested: Unity 6.0** and **Get this pack** opens the store in a new tab.
3. Tick **Open to work** on your profile. From a second account, open your profile → **Contact** → send → "Sent". A third message to you the same day is refused.
4. First account → **Account → Inquiries**: the message is there; **Reply by email** opens a reply to the second account's address. With `RESEND_API_KEY` set, the email also arrives, and replying goes to the studio.
5. `/studios` lists open-to-work creators and packs by engine.

### I. Stage 5 (checkout, pack files, Scout Desk, Pro) smoke test (after `20261214000000_commerce_packaging_commissions.sql` is applied and the Stripe test keys are set)
1. `/api/health` shows `payments: "stripe"`, `stripeConfigured: true`, `stripeWebhookConfigured: true`.
2. Creator: **Account → Selling & payouts** → **Connect payouts with Stripe** → finish Stripe's test onboarding → back on Selling it says payouts are ready.
3. Open your pack → **Files & pricing** → upload two WAVs → set a price of $12 → the pack page shows **$12.00** and **Buy**.
4. Second account: **Buy** → Stripe test card `4242 4242 4242 4242` → **Account → Purchases** shows the order and a license key; **Unity** downloads a zip with `.meta` files next to the WAVs.
5. Creator: Selling shows the sale with your share and the fee. Stripe dashboard shows the transfer to the connected account.
6. Second account: open the creator's profile → **Hire for custom audio** → send a request. Creator quotes "pay on AUXDROP" → studio pays → status **In progress** → creator delivers a link → studio **Complete**.
7. **Account → Creator Pro** → **$9 / month** → test card → the plan shows Pro and the fee drops to 5%.

### J. Creator Pro perks smoke test (after `20261216000000_creator_pro_perks.sql` is applied)
1. Free account: **Account → Analytics** shows the Creator Pro upsell, not numbers.
2. Upgrade to Pro → **Account → Analytics** shows five totals (all 0) and your projects and packs.
3. From a private window (signed out), play one of your projects, press play in its stem mixer if it has one, open one of your packs, and click **Get this pack**. Reload your analytics: Plays, Stem auditions, Pack views, and clicks each show 1, with a sparkline on the row. Your own plays don't count.
4. Search for your username: your creator result shows a small **PRO** marker; `/creators` lists you first under the default sort, and `/studios` shows your packs first.
