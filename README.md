# AUXDROP

Portfolio-first discovery and showcase platform for indie game audio: sound designers, game composers, foley artists, and audio implementers (`auxdrop.com`).

**Start with [`CLAUDE.md`](CLAUDE.md)**: product rules, design tokens, tech baseline, commands, and the Supabase + Vercel setup checklist.

```bash
npm install
npm run dev        # http://localhost:3000 (sample data + in-memory demo accounts until Supabase is configured)
npm run test:all   # typecheck + unit + DB/RLS + Playwright
```

- **Slice 1:** dark brand tokens, shared top nav, Explore with filter strip and seed projects, single-stream inline audio with A/B comparison, full schema + RLS + storage buckets, and automated tests.
- **Slice 2:** `/auth` (sign-in/sign-up with `?next=` redirect), `/publish` (audio + artwork upload with client and server validation of type, size, and duration), `/projects/[slug]`, `/u/[username]`, `/account` (data export + account deletion), migration 2 (publish RPC, tighter RLS, upload quota).
