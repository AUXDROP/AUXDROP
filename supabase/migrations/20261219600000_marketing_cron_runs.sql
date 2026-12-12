-- =============================================================================
-- In-app lead monitors (Dec 12 2026): the n8n workflows are replaced by Vercel
-- Cron routes inside the app (/api/cron/reddit, /itch, /drafts, /digest).
--   * marketing_cron_runs: one row per run (job, status, counts, error) so
--     /admin/leads can show when each job last ran and what went wrong.
--     Also used to skip overlapping runs and duplicate daily digests.
--   * Written only with the secret key (service role); admins can read it.
--     anon has no grants. Rows older than 30 days are deleted by the digest.
-- Nothing else changes: leads still go through ingest_marketing_lead() and
-- the contact guards from 20261219040000_marketing_leads.sql.
-- =============================================================================

create table public.marketing_cron_runs (
  id          bigint generated always as identity primary key,
  job         text not null check (job in ('reddit','itch','drafts','digest')),
  trigger     text not null default 'cron' check (trigger in ('cron','admin')),
  status      text not null default 'running' check (status in ('running','ok','error','skipped')),
  started_at  timestamptz not null default now(),
  finished_at timestamptz,
  stats       jsonb not null default '{}'::jsonb check (jsonb_typeof(stats) = 'object' and pg_column_size(stats) <= 4096),
  error       text check (char_length(error) <= 1000)
);

create index marketing_cron_runs_job_started on public.marketing_cron_runs (job, started_at desc);

alter table public.marketing_cron_runs enable row level security;
revoke all on public.marketing_cron_runs from public, anon, authenticated;
grant select on public.marketing_cron_runs to authenticated;
grant select, insert, update, delete on public.marketing_cron_runs to service_role;

create policy "admins read cron runs" on public.marketing_cron_runs
  for select to authenticated using (public.is_admin());
