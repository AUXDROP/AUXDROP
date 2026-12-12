# AUXDROP marketing automation (n8n)

Five importable n8n workflows that find people who might want AUXDROP and draft a message for **you** to review and send. They implement section 5 of the Technical Architecture doc (Reddit listening, itch.io scanner, Discord intake and alerts, outreach drafting) with one hard rule:

> **Nothing is ever posted, commented, emailed, or DMed automatically.** The workflows only read public data, store leads in AUXDROP, and post alerts to *your own* Discord channel. A person opens each lead at `/admin/leads`, edits the draft, sends it by hand, and clicks **I sent it**.

| File | Schedule | What it does |
|---|---|---|
| `n8n/reddit-monitor.json` | every 30 min | Searches r/GameAudio, r/gamedev, r/Unity3D, r/unrealengine, r/indiegames through Reddit's OAuth API for pain points (Unity audio import, loop seams, asset store fees, FMOD banks, freelance pricing, studios looking for audio) |
| `n8n/itch-scanner.json` | hourly | Reads itch.io's public RSS feeds for new sound-effect and music asset packs; AUXDROP keeps the ones shipped as raw WAV/ZIP without engine project files |
| `n8n/discord-intake.json` | every 30 min (optional) | Reads #for-hire / #portfolio channels **only in servers whose moderators invited your bot** |
| `n8n/outreach-drafts.json` | hourly | Writes a draft for each new lead (app template, or Claude when `useClaude` is on) and stores it for review |
| `n8n/daily-digest.json` | daily 9:00 | Posts counts and the top drafts to Discord; applies the retention purge |

Every intake workflow sends raw posts to AUXDROP, which classifies them (`src/lib/marketing/signals.ts`), drops irrelevant ones without storing them, dedupes, skips anyone who opted out or was contacted in the last 30 days, and returns a Discord alert for the new leads.

## Guardrails (enforced in the app and the database)

- **Opt-out**: every direct message ends with a link to `https://auxdrop.com/opt-out`. Opting out (there, or **They opted out** on a lead) is permanent: their leads are marked opted out, drafts deleted, and future posts by them are never stored.
- **Contact limits**: the same person at most once per 30 days; at most 25 contacts per 24 hours (database trigger).
- **Honest drafts**: a draft that says "engine-ready", "compatible", "guaranteed", "plug and play", quotes user or sales numbers, or has more than two links is rejected. Public Reddit replies that mention AUXDROP get a disclosure line. Claude drafts that fail fall back to the template.
- **Data kept short**: leads nobody acted on are deleted after 90 days; opted-out leads after 30 days (the opt-out row stays so they aren't added again). Only public post text and the public handle are stored. No emails are scraped.
- **Access**: leads are admin-only (RLS on `is_admin()`); the workflows authenticate with a shared token and can only add leads and drafts.

## Site rules to follow

- **Reddit**: use the official API with OAuth and a descriptive User-Agent that names your Reddit username; stay under 100 requests per minute (these flows use about 2 per hour). Read [Reddit's Data API Terms](https://redditinc.com/policies/data-api-terms) and [Developer Terms](https://redditinc.com/policies/developer-terms): register the app, describe the use case, and note that commercial use can need Reddit's approval. Follow each subreddit's self-promotion rules: lead with help, disclose that you build AUXDROP, and don't DM people who didn't ask.
- **itch.io**: the flow only reads the RSS feeds itch.io publishes for browse pages. Contact creators only through a channel they list publicly, and don't bulk-message.
- **Discord**: only add your bot to servers where the moderators agree, and only read the channels they approve. Follow each server's rules on DMs.

## Setup (about 20 minutes)

1. **Run n8n.** Either [n8n Cloud](https://n8n.io/cloud/) (no server to run) or self-host with Docker: `docker run -it --rm -p 5678:5678 -v n8n_data:/home/node/.n8n docker.n8n.io/n8nio/n8n`. Set the instance time zone (Settings, or `GENERIC_TIMEZONE`) so the digest runs at your 9:00.
2. **Create the shared token** and add it to Vercel as `AUTOMATION_API_TOKEN` (Production; mark it Sensitive), then redeploy. Any 32+ character random string works, e.g. `openssl rand -hex 32`. `https://auxdrop.com/api/health` then shows `"automationConfigured": true`.
3. **Apply the database migration** `supabase/migrations/20261219040000_marketing_leads.sql` (or paste `sql/stage7_marketing_leads.sql` from the project files into the Supabase SQL Editor).
4. **Create credentials in n8n** (Credentials → Add credential):
   - **AUXDROP automation token**: type *Header Auth*, Name `Authorization`, Value `Bearer <your token>`.
   - **Reddit account**: type *Reddit OAuth2 API*. First create a "web app" at https://www.reddit.com/prefs/apps with the redirect URI n8n shows you, then paste the client id and secret and connect.
   - **Discord bot token** (only for Discord intake): type *Header Auth*, Name `Authorization`, Value `Bot <bot token>`. Create the bot at https://discord.com/developers/applications, turn on the *Message Content Intent*, and invite it with *Read Messages / View Channels* and *Read Message History* only.
   - **Anthropic API key** (only if you turn on Claude drafts): type *Header Auth*, Name `x-api-key`, Value your key from https://console.anthropic.com.
5. **Create a Discord webhook** for alerts in a private channel of your own server: Channel settings → Integrations → Webhooks → New webhook → Copy URL.
6. **Import the workflows**: in n8n, Workflows → Import from file → pick each JSON in `automation/n8n/`. In each one, open **Config** and set `siteUrl` (`https://auxdrop.com`) and `discordWebhookUrl`; in the Reddit one also put your Reddit username in `userAgent`; in Discord intake list `channels` as `guildId/channelId/label`. Pick the matching credential on each node that shows a warning.
7. **Test**: click **Run now (test)** → *Execute workflow* on the Reddit monitor. New leads show up at `https://auxdrop.com/admin/leads?status=new` and in Discord. Run the outreach drafts workflow and they move to **Drafted**.
8. **Activate** each workflow (toggle top right).

Keep the workflows private in n8n: the Config node holds your Discord webhook URL.

## App endpoints (all need `Authorization: Bearer $AUTOMATION_API_TOKEN`)

| Method + path | Body / query | Returns |
|---|---|---|
| `POST /api/automation/leads` | `{ leads: [{ source: "reddit" \| "itch" \| "discord", externalId, url (https), title, text, author?, authorUrl?, community?, postedAt? }] }` (1 to 50) | `{ results: [{ externalId, result: created \| duplicate \| opted_out \| irrelevant \| invalid, id?, signal?, score? }], created, alert }` |
| `GET /api/automation/leads?limit=10` | | `{ leads: [{ id, source, signal, url, title, channel, templateDraft, prompt }] }`: new leads without a draft, best first |
| `POST /api/automation/leads/{id}/draft` | `{ draft?, source: "claude" \| "template" }` | `{ ok, usedTemplate, problems }` |
| `GET /api/automation/digest` | | `{ counts, purged, message }` |

Answers 503 when `AUTOMATION_API_TOKEN` (32+ characters) or the Supabase secret key is missing, 401 for a wrong token, and 429 above 600 calls per hour.
