# AUXDROP

Portfolio-first discovery, showcase, and free-challenge platform for music creators (`auxdrop.com`).

**Start with [`CLAUDE.md`](CLAUDE.md)**: product rules, design tokens, tech baseline, commands, and the Supabase + Vercel setup checklist.

```bash
npm install
npm run dev        # http://localhost:3000 (runs on sample data until Supabase is configured)
npm run test:all   # typecheck + unit + DB/RLS + Playwright
```

Slice 1 (this build): dark brand tokens, shared top nav, Explore with filter strip and seed projects, single-stream inline audio with A/B comparison, full schema + RLS + storage buckets, and automated tests.
