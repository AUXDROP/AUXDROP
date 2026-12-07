-- AUXDROP core schema (Slice 1 baseline)
-- Tables: profiles, projects, project_credits, audio_media, challenges,
--         challenge_submissions, moderation_reports
-- Also: RLS policies, Storage buckets + policies, per-user rate limits,
--       data export and account deletion helpers.
--
-- Apply with: npx supabase db push   (after `npx supabase link --project-ref <ref>`)

create extension if not exists pgcrypto;

-- ---------------------------------------------------------------------------
-- Helpers
-- ---------------------------------------------------------------------------

create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- profiles (1:1 with auth.users)
-- ---------------------------------------------------------------------------

create table public.profiles (
  id             uuid primary key references auth.users (id) on delete cascade,
  username       text not null unique
                   check (username ~ '^[a-z0-9][a-z0-9._-]{2,29}$'),
  display_name   text not null check (char_length(display_name) between 1 and 60),
  bio            text not null default '' check (char_length(bio) <= 500),
  location       text check (char_length(location) <= 80),
  avatar_url     text,
  banner_url     text,
  roles          text[] not null default '{}'
                   check (roles <@ array['producer','mixing_engineer','sound_designer','composer',
                                         'vocalist','session_musician','songwriter']::text[]),
  external_links jsonb not null default '[]'::jsonb
                   check (jsonb_typeof(external_links) = 'array'),
  created_at     timestamptz not null default now(),
  updated_at     timestamptz not null default now()
);

create trigger profiles_set_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

-- Create a profile automatically when someone signs up. The app passes
-- username/display_name in options.data during signUp; fall back to a
-- generated handle so sign-up never fails on a missing profile.
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  base_username text;
begin
  base_username := lower(coalesce(
    nullif(new.raw_user_meta_data ->> 'username', ''),
    'user' || substr(replace(new.id::text, '-', ''), 1, 10)
  ));

  insert into public.profiles (id, username, display_name)
  values (
    new.id,
    base_username,
    coalesce(nullif(new.raw_user_meta_data ->> 'display_name', ''), base_username)
  )
  on conflict do nothing;

  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- challenges
-- ---------------------------------------------------------------------------

create table public.challenges (
  id                        uuid primary key default gen_random_uuid(),
  slug                      text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  title                     text not null,
  prompt                    text not null,
  rules                     text not null,
  is_free                   boolean not null default true,
  starts_at                 timestamptz not null,
  ends_at                   timestamptz not null,
  allow_portfolio_promotion boolean not null default true,
  created_at                timestamptz not null default now(),
  check (ends_at > starts_at),
  -- MVP: no paid entry.
  check (is_free)
);

-- ---------------------------------------------------------------------------
-- projects
-- ---------------------------------------------------------------------------

create table public.projects (
  id                             uuid primary key default gen_random_uuid(),
  creator_id                     uuid not null references public.profiles (id) on delete cascade,
  slug                           text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$'),
  title                          text not null check (char_length(title) between 1 and 120),
  description                    text not null default '' check (char_length(description) <= 2000),
  production_notes               text not null default '' check (char_length(production_notes) <= 4000),
  category                       text not null
                                   check (category in ('beat_production','mixing_mastering','sound_design',
                                                       'film_game_audio','vocals','session')),
  genres                         text[] not null default '{}' check (cardinality(genres) <= 8),
  bpm                            integer check (bpm between 20 and 400),
  ai_disclosure                  text not null
                                   check (ai_disclosure in ('Human-Performed','AI-Assisted','AI-Generated')),
  cover_image_path               text not null,
  external_url                   text check (external_url is null or external_url ~* '^https://'),
  is_published                   boolean not null default true,
  source_challenge_submission_id uuid,
  plays_count                    integer not null default 0 check (plays_count >= 0),
  created_at                     timestamptz not null default now()
);

create index projects_creator_idx   on public.projects (creator_id);
create index projects_latest_idx    on public.projects (created_at desc) where is_published;
create index projects_trending_idx  on public.projects (plays_count desc, created_at desc) where is_published;
create index projects_category_idx  on public.projects (category) where is_published;

-- ---------------------------------------------------------------------------
-- project_credits
-- ---------------------------------------------------------------------------

create table public.project_credits (
  id                  uuid primary key default gen_random_uuid(),
  project_id          uuid not null references public.projects (id) on delete cascade,
  credited_profile_id uuid references public.profiles (id) on delete set null,
  credited_name       text not null check (char_length(credited_name) between 1 and 80),
  role_label          text not null check (char_length(role_label) between 1 and 60),
  sort_order          integer not null default 0
);

create index project_credits_project_idx on public.project_credits (project_id, sort_order);
create index project_credits_profile_idx on public.project_credits (credited_profile_id);

-- ---------------------------------------------------------------------------
-- audio_media (one row per playable file; A/B comparison = two rows)
-- Guardrails mirror src/lib/validation/audio.ts: MP3/WAV/FLAC, 25 MB, 600 s.
-- ---------------------------------------------------------------------------

create table public.audio_media (
  id               uuid primary key default gen_random_uuid(),
  project_id       uuid not null references public.projects (id) on delete cascade,
  variant          text not null default 'primary'
                     check (variant in ('primary','comparison_a','comparison_b')),
  label            text not null default 'Main Mix' check (char_length(label) between 1 and 40),
  storage_path     text not null,
  mime_type        text not null
                     check (mime_type in ('audio/mpeg','audio/wav','audio/x-wav','audio/flac')),
  file_size_bytes  bigint not null check (file_size_bytes between 0 and 26214400),
  duration_seconds integer not null check (duration_seconds between 1 and 600),
  created_at       timestamptz not null default now(),
  unique (project_id, variant)
);

-- ---------------------------------------------------------------------------
-- challenge_submissions
-- ---------------------------------------------------------------------------

create table public.challenge_submissions (
  id                  uuid primary key default gen_random_uuid(),
  challenge_id        uuid not null references public.challenges (id) on delete cascade,
  creator_id          uuid not null references public.profiles (id) on delete cascade,
  title               text not null check (char_length(title) between 1 and 120),
  notes               text not null default '' check (char_length(notes) <= 2000),
  ai_disclosure       text not null
                        check (ai_disclosure in ('Human-Performed','AI-Assisted','AI-Generated')),
  audio_storage_path  text not null,
  duration_seconds    integer not null check (duration_seconds between 1 and 600),
  promoted_project_id uuid references public.projects (id) on delete set null,
  created_at          timestamptz not null default now(),
  unique (challenge_id, creator_id)
);

create index challenge_submissions_challenge_idx on public.challenge_submissions (challenge_id, created_at desc);

alter table public.projects
  add constraint projects_source_submission_fk
  foreign key (source_challenge_submission_id)
  references public.challenge_submissions (id) on delete set null;

-- ---------------------------------------------------------------------------
-- moderation_reports
-- ---------------------------------------------------------------------------

create table public.moderation_reports (
  id          uuid primary key default gen_random_uuid(),
  reporter_id uuid references public.profiles (id) on delete set null,
  target_type text not null check (target_type in ('project','profile','challenge_submission')),
  target_id   uuid not null,
  reason      text not null
                check (reason in ('copyright','non_consensual_voice_likeness','spam','misleading_ai','other')),
  details     text not null default '' check (char_length(details) <= 2000),
  status      text not null default 'open'
                check (status in ('open','reviewing','resolved','dismissed')),
  created_at  timestamptz not null default now()
);

create index moderation_reports_status_idx on public.moderation_reports (status, created_at);
create index moderation_reports_target_idx on public.moderation_reports (target_type, target_id);

-- ---------------------------------------------------------------------------
-- Rate limits (database backstop; the app also throttles in src/lib/rate-limit.ts)
-- ---------------------------------------------------------------------------

create or replace function public.enforce_hourly_limit()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  max_per_hour int := tg_argv[1]::int;
  owner_column text := tg_argv[0];
  owner_id uuid;
  recent int;
begin
  -- Service role / seed scripts are not throttled.
  if auth.uid() is null then
    return new;
  end if;

  owner_id := (to_jsonb(new) ->> owner_column)::uuid;
  execute format(
    'select count(*) from %I.%I where %I = $1 and created_at > now() - interval ''1 hour''',
    tg_table_schema, tg_table_name, owner_column
  ) into recent using owner_id;

  if recent >= max_per_hour then
    raise exception 'Rate limit: at most % % per hour', max_per_hour, tg_table_name
      using errcode = 'P0001';
  end if;
  return new;
end;
$$;

create trigger projects_rate_limit
  before insert on public.projects
  for each row execute function public.enforce_hourly_limit('creator_id', '10');

create trigger challenge_submissions_rate_limit
  before insert on public.challenge_submissions
  for each row execute function public.enforce_hourly_limit('creator_id', '10');

create trigger moderation_reports_rate_limit
  before insert on public.moderation_reports
  for each row execute function public.enforce_hourly_limit('reporter_id', '20');

-- ---------------------------------------------------------------------------
-- Row-Level Security
-- ---------------------------------------------------------------------------

alter table public.profiles              enable row level security;
alter table public.projects              enable row level security;
alter table public.project_credits       enable row level security;
alter table public.audio_media           enable row level security;
alter table public.challenges            enable row level security;
alter table public.challenge_submissions enable row level security;
alter table public.moderation_reports    enable row level security;

-- profiles: public read, owner write (insert happens via handle_new_user)
create policy "profiles are public" on public.profiles
  for select using (true);
create policy "owners update their profile" on public.profiles
  for update to authenticated
  using ((select auth.uid()) = id) with check ((select auth.uid()) = id);

-- projects: published are public; owners see/manage their own
create policy "published projects are public" on public.projects
  for select using (is_published or (select auth.uid()) = creator_id);
create policy "owners insert projects" on public.projects
  for insert to authenticated with check ((select auth.uid()) = creator_id);
create policy "owners update projects" on public.projects
  for update to authenticated
  using ((select auth.uid()) = creator_id) with check ((select auth.uid()) = creator_id);
create policy "owners delete projects" on public.projects
  for delete to authenticated using ((select auth.uid()) = creator_id);

-- project_credits + audio_media: readable when the project is; writable by project owner
create or replace function public.owns_project(p_project_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.projects
    where id = p_project_id and creator_id = (select auth.uid())
  );
$$;

create policy "credits follow project visibility" on public.project_credits
  for select using (exists (
    select 1 from public.projects p
    where p.id = project_id and (p.is_published or p.creator_id = (select auth.uid()))
  ));
create policy "project owners manage credits" on public.project_credits
  for all to authenticated
  using (public.owns_project(project_id)) with check (public.owns_project(project_id));

create policy "audio follows project visibility" on public.audio_media
  for select using (exists (
    select 1 from public.projects p
    where p.id = project_id and (p.is_published or p.creator_id = (select auth.uid()))
  ));
create policy "project owners manage audio" on public.audio_media
  for all to authenticated
  using (public.owns_project(project_id)) with check (public.owns_project(project_id));

-- challenges: public read; created by admins via service role only
create policy "challenges are public" on public.challenges
  for select using (true);

-- challenge_submissions: public read; owners submit while the challenge is open
create policy "submissions are public" on public.challenge_submissions
  for select using (true);
create policy "creators submit to open challenges" on public.challenge_submissions
  for insert to authenticated
  with check (
    (select auth.uid()) = creator_id
    and exists (
      select 1 from public.challenges c
      where c.id = challenge_id and now() between c.starts_at and c.ends_at
    )
  );
create policy "creators update own submissions" on public.challenge_submissions
  for update to authenticated
  using ((select auth.uid()) = creator_id) with check ((select auth.uid()) = creator_id);
create policy "creators delete own submissions" on public.challenge_submissions
  for delete to authenticated using ((select auth.uid()) = creator_id);

-- moderation_reports: anyone signed in can file; reporters see their own;
-- triage happens with the service role (admin tooling, later slice)
create policy "signed-in users file reports" on public.moderation_reports
  for insert to authenticated
  with check ((select auth.uid()) = reporter_id and status = 'open');
create policy "reporters see their reports" on public.moderation_reports
  for select to authenticated using ((select auth.uid()) = reporter_id);

-- ---------------------------------------------------------------------------
-- Data export + account deletion
-- ---------------------------------------------------------------------------

-- Returns everything AUXDROP stores about the calling user as one JSON document.
create or replace function public.export_my_data()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'exported_at', now(),
    'profile', (select to_jsonb(p) from public.profiles p where p.id = auth.uid()),
    'projects', coalesce((
      select jsonb_agg(to_jsonb(pr) || jsonb_build_object(
        'audio',   (select coalesce(jsonb_agg(to_jsonb(a)), '[]') from public.audio_media a where a.project_id = pr.id),
        'credits', (select coalesce(jsonb_agg(to_jsonb(c)), '[]') from public.project_credits c where c.project_id = pr.id)
      ))
      from public.projects pr where pr.creator_id = auth.uid()
    ), '[]'),
    'credited_on', coalesce((
      select jsonb_agg(to_jsonb(c)) from public.project_credits c where c.credited_profile_id = auth.uid()
    ), '[]'),
    'challenge_submissions', coalesce((
      select jsonb_agg(to_jsonb(s)) from public.challenge_submissions s where s.creator_id = auth.uid()
    ), '[]'),
    'moderation_reports_filed', coalesce((
      select jsonb_agg(to_jsonb(r)) from public.moderation_reports r where r.reporter_id = auth.uid()
    ), '[]')
  );
$$;

-- Deletes the calling user's auth row. Cascades remove profile, projects,
-- credits/audio on those projects, and challenge submissions. Credits on other
-- people's projects keep the typed name but lose the profile link, and filed
-- moderation reports keep their content but drop the reporter link.
-- Storage objects under <user_id>/ are removed by the app's server-side
-- deletion handler (service role) before this runs.
create or replace function public.delete_my_account()
returns void
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  update public.moderation_reports set details = '' where reporter_id = uid;
  delete from auth.users where id = uid;
end;
$$;

revoke all on function public.export_my_data()   from public, anon;
revoke all on function public.delete_my_account() from public, anon;
grant execute on function public.export_my_data()   to authenticated;
grant execute on function public.delete_my_account() to authenticated;

-- ---------------------------------------------------------------------------
-- Storage buckets (size + MIME limits enforced by Supabase Storage)
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values
  ('project-artwork', 'project-artwork', true,  5242880,
     array['image/jpeg','image/png','image/webp']),
  ('project-audio',   'project-audio',   true,  26214400,
     array['audio/mpeg','audio/wav','audio/x-wav','audio/flac']),
  ('challenge-audio', 'challenge-audio', true,  26214400,
     array['audio/mpeg','audio/wav','audio/x-wav','audio/flac'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

-- project-artwork: <user_id>/<filename>
-- project-audio:   <user_id>/<project_id>/<variant>-<filename>
create policy "users upload to their own artwork/audio folder" on storage.objects
  for insert to authenticated
  with check (
    bucket_id in ('project-artwork', 'project-audio')
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );
create policy "users update their own artwork/audio" on storage.objects
  for update to authenticated
  using (
    bucket_id in ('project-artwork', 'project-audio')
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );
create policy "users delete their own artwork/audio" on storage.objects
  for delete to authenticated
  using (
    bucket_id in ('project-artwork', 'project-audio')
    and (storage.foldername(name))[1] = (select auth.uid())::text
  );

-- challenge-audio: <challenge_id>/<user_id>/<filename>
create policy "users upload their own challenge entries" on storage.objects
  for insert to authenticated
  with check (
    bucket_id = 'challenge-audio'
    and (storage.foldername(name))[2] = (select auth.uid())::text
  );
create policy "users delete their own challenge entries" on storage.objects
  for delete to authenticated
  using (
    bucket_id = 'challenge-audio'
    and (storage.foldername(name))[2] = (select auth.uid())::text
  );
