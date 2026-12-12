# AUXDROP lead monitors (in-app, Vercel Cron)

Four scheduled jobs inside the AUXDROP app find people who might want AUXDROP and draft a message for **you** to review and send. They replaced the n8n workflows (Dec 12, 2026): same rules, no separate service to run. They implement section 5 of the Technical Architecture doc (Reddit listening, itch.io scanner, alerts, outreach drafting) with one hard rule:

> **Nothing is ever posted, commented, emailed, or DMed automatically.** The jobs only read public data, store leads in AUXDROP, and post alerts to *your own* Discord channel. A person opens each lead at `/admin/leads`, edits the draft, sends it by hand, and clicks **I sent it**.

| Route | Schedule (UTC, `vercel.json`) | What it does |
|---|---|---|
| `/api/cron/reddit` | daily 12:00 | Searches r/GameAudio, r/gamedev, r/Unity3D, r/unrealengine, r/indiegames through Reddit's API (app-only OAuth, a read-only token) for pain points: Unity audio import, loop seams, asset store fees, FMOD banks, freelance pricing, studios looking for audio. Posts from the last 48 h. |
| `/api/cron/itch` | daily 12:30 | Reads itch.io's public RSS feeds for new sound-effect and music asset packs; AUXDROP keeps the ones shipped as raw WAV/ZIP without engine project files. |
| `/api/cron/drafts` | daily 13:00 | Writes a draft for up to 20 new leads (app template, or Claude when turned on) and stores it for review. |
| `/api/cron/digest` | daily 14:00 | Posts counts and the top drafts to Discord; deletes old leads and old run-log rows. |

Each job is also on **Admin → Leads → Scheduled jobs** with its last run and a **Run now** button, so you can test without waiting or using a terminal.

The intake jobs pass raw posts to the same pipeline as before: the app classifies them (`src/lib/marketing/signals.ts`), drops irrelevant ones without storing them, dedupes on (source, post id), skips anyone who opted out or was contacted in the last 30 days, and alerts Discord about the new leads.

**Not ported:** the Discord bot intake (reading #for-hire channels in servers that invited the bot). It needs an always-on listener or bot token polling, which doesn't fit a daily cron. Ask if you want it back.

## Reliability

- **Auth**: every cron call must carry `Authorization: Bearer $CRON_SECRET` (Vercel adds it). Wrong or missing → 401; `CRON_SECRET` unset → 503 and the jobs stay off.
- **Deduplication**: leads are unique on (source, post id) in the database, drafts are only written for leads without one, and the digest is sent at most once per 20 hours from cron (Vercel can deliver an event twice).
- **Overlap**: a job that is still running (started under 10 minutes ago) makes a second call skip.
- **Retries**: each outside request has a 15 s timeout and one retry on network errors, 429 and 5xx. Vercel Cron doesn't retry, so a failed run is picked up the next day; dedupe makes that safe.
- **Run log**: every run is written to `marketing_cron_runs` (job, cron or Run now, status ok / skipped / error, counts, error text) and shown on the Leads page. Failures also go to your Discord channel. Logging never breaks a job; before the migration is applied the jobs still run.

## Guardrails (enforced in the app and the database)

- **Opt-out**: every direct message ends with a link to `https://auxdrop.com/opt-out`. Opting out (there, or **They opted out** on a lead) is permanent: their leads are marked opted out, drafts deleted, and future posts by them are never stored.
- **Contact limits**: the same person at most once per 30 days; at most 25 contacts per 24 hours (database trigger).
- **Honest drafts**: a draft that says "engine-ready", "compatible", "guaranteed", "plug and play", quotes user or sales numbers, or has more than two links is rejected. Public Reddit replies that mention AUXDROP get a disclosure line. Claude drafts that fail fall back to the template.
- **Data kept short**: leads nobody acted on are deleted after 90 days; opted-out leads after 30 days (the opt-out row stays so they aren't added again); run-log rows after 30 days. Only public post text and the public handle are stored. No emails are scraped.
- **Access**: leads and the run log are admin-only (RLS on `is_admin()`); only the server (secret key) writes them.
- **Alerts**: only to the webhook in `DISCORD_ALERT_WEBHOOK_URL`, which must be a `discord.com/api/webhooks/...` URL; mentions are disabled.

## Site rules to follow

- **Reddit**: use the official API with a descriptive User-Agent that names your Reddit username; these jobs make 2 requests a day. Read [Reddit's Data API Terms](https://redditinc.com/policies/data-api-terms) and [Developer Terms](https://redditinc.com/policies/developer-terms): register the app, describe the use case, and note that commercial use can need Reddit's approval. Follow each subreddit's self-promotion rules: lead with help, disclose that you build AUXDROP, and don't DM people who didn't ask.
- **itch.io**: the job only reads the RSS feeds itch.io publishes for browse pages. Contact creators only through a channel they list publicly, and don't bulk-message.

## Setup (about 10 minutes)

1. **Apply the database SQL** (once each, in Supabase → SQL Editor): `stage8_marketing_leads.sql` if you haven't, then `stage10_marketing_cron.sql` from the project files (same as `supabase/migrations/20261219600000_marketing_cron_runs.sql`).
2. **Create a Reddit app** at https://www.reddit.com/prefs/apps → *create another app* → type **script**, any name, redirect URI `https://auxdrop.com` (unused). Copy the client id (under the app name) and the secret.
3. **Create a Discord webhook** in a private channel of your own server: Channel settings → Integrations → Webhooks → New webhook → Copy URL.
4. **Add the environment variables on Vercel** (Settings → Environment Variables, Production, mark each Sensitive), then redeploy:

   | Name | Value |
   |---|---|
   | `CRON_SECRET` | 16+ random characters, e.g. `openssl rand -hex 32` or a password manager's generator. Turns the jobs on. |
   | `REDDIT_CLIENT_ID` | from step 2 |
   | `REDDIT_CLIENT_SECRET` | from step 2 |
   | `REDDIT_USER_AGENT` | `web:com.auxdrop.leads:v1.0 (by /u/your_reddit_username)` |
   | `DISCORD_ALERT_WEBHOOK_URL` | from step 3 |
   | `ANTHROPIC_API_KEY` | optional: a key from https://console.anthropic.com, for Claude-written drafts |
   | `MARKETING_CLAUDE_DRAFTS` | optional: `1` to use Claude (needs the key); otherwise drafts use the template |

5. **Check**: `https://auxdrop.com/api/health` shows `cronConfigured`, `redditConfigured` and `discordAlertsConfigured` as `true`, and Vercel → Settings → **Cron Jobs** lists the four jobs.
6. **Test**: Admin → Leads → **Scheduled jobs** → **Run now** on Reddit monitor, then Outreach drafts. New leads show up and move to **Drafted**, and Discord gets the alerts.

`AUTOMATION_API_TOKEN` is no longer used; you can delete it from Vercel.

## Changing what it watches

- Subreddits, search terms and itch.io feeds: `src/lib/marketing/cron/sources.ts` (`REDDIT_SUBREDDITS`, `REDDIT_QUERY`, `ITCH_FEEDS`). Add `.xml` to any itch.io browse URL to watch another tag.
- What counts as a lead: `src/lib/marketing/signals.ts`. Draft templates and checks: `src/lib/marketing/drafts.ts`.
- Schedules: `crons` in `vercel.json`. The Hobby plan allows each job once a day (and runs it any time within that hour); hourly or every-30-minute schedules need Vercel Pro, otherwise the deploy fails.
