-- AUXDROP Slice 2: auth + publish
--
-- Builds on 20261207000000_init_auxdrop.sql (do not edit that file; it may
-- already be applied to a hosted project). Adds:
--   * projects.daw, projects.external_links, projects.updated_at
--   * safer sign-up (username sanitising + de-duplication), username_available()
--   * tighter RLS: storage paths must sit in the caller's own folder, protected
--     columns (plays_count, created_at, creator_id) cannot be forged by clients
--   * publish_project(): one transaction for project + audio + credits
--   * upload_log + log_upload(): per-user hourly upload quota (DB backstop)
--   * Storage: direct client inserts into the project buckets are replaced by
--     server-issued signed upload URLs (so the quota cannot be bypassed)
--   * export_my_data() v2 (adds account + upload log)
--
-- Apply to the hosted project with: npx supabase db push --remote

-- ---------------------------------------------------------------------------
-- projects: DAW, external links, updated_at
-- ---------------------------------------------------------------------------

create or replace function public.valid_external_links(links jsonb)
returns boolean
language sql
immutable
set search_path = ''
as $$
  select jsonb_typeof(links) = 'array'
     and jsonb_array_length(links) <= 8
     and not exists (
       select 1
       from jsonb_array_elements(links) e
       where jsonb_typeof(e) <> 'object'
          or coalesce(e ->> 'url', '') !~* '^https://[^[:space:]]+$'
          or char_length(coalesce(e ->> 'url', '')) > 500
          or char_length(coalesce(e ->> 'label', '')) not between 1 and 40
     );
$$;

alter table public.projects
  add column daw            text check (daw is null or char_length(daw) between 1 and 80),
  add column external_links jsonb not null default '[]'::jsonb,
  add column updated_at     timestamptz not null default now();

alter table public.projects
  add constraint projects_external_links_valid check (public.valid_external_links(external_links));

alter table public.profiles
  add constraint profiles_external_links_valid check (public.valid_external_links(external_links));

-- Clients (auth.uid() set) cannot forge counters, timestamps, or ownership.
-- The service role and seed scripts (auth.uid() null) are unaffected.
create or replace function public.protect_project_columns()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if auth.uid() is not null then
    if tg_op = 'INSERT' then
      new.plays_count := 0;
      new.created_at := now();
    else
      new.plays_count := old.plays_count;
      new.created_at := old.created_at;
      new.creator_id := old.creator_id;
    end if;
  end if;
  new.updated_at := now();
  return new;
end;
$$;

-- Named so it sorts before projects_rate_limit (triggers fire alphabetically),
-- which means created_at cannot be backdated to dodge the hourly limit.
create trigger projects_protect_columns
  before insert or update on public.projects
  for each row execute function public.protect_project_columns();

-- ---------------------------------------------------------------------------
-- Sign-up: sanitise + de-duplicate usernames so a profile is always created
-- ---------------------------------------------------------------------------

create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  base_username text;
  candidate     text;
  n             int := 0;
  display       text;
begin
  base_username := lower(trim(coalesce(new.raw_user_meta_data ->> 'username', '')));
  if base_username !~ '^[a-z0-9][a-z0-9._-]{2,29}$' then
    base_username := 'user' || substr(replace(new.id::text, '-', ''), 1, 10);
  end if;

  candidate := base_username;
  while exists (select 1 from public.profiles where username = candidate) loop
    n := n + 1;
    candidate := left(base_username, 25) || '-' || n;
  end loop;

  display := left(trim(coalesce(new.raw_user_meta_data ->> 'display_name', '')), 60);

  insert into public.profiles (id, username, display_name)
  values (new.id, candidate, coalesce(nullif(display, ''), candidate))
  on conflict (id) do nothing;

  return new;
end;
$$;

create or replace function public.username_available(p_username text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce(p_username, '') ~ '^[a-z0-9][a-z0-9._-]{2,29}$'
     and not exists (select 1 from public.profiles where username = lower(p_username));
$$;

revoke all on function public.username_available(text) from public;
grant execute on function public.username_available(text) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Tighter RLS
-- ---------------------------------------------------------------------------

-- projects: artwork must live in the caller's own Storage folder; a source
-- challenge entry must be the caller's own.
drop policy "owners insert projects" on public.projects;
create policy "owners insert projects" on public.projects
  for insert to authenticated
  with check (
    (select auth.uid()) = creator_id
    and cover_image_path like (select auth.uid())::text || '/%'
    and (
      source_challenge_submission_id is null
      or exists (
        select 1 from public.challenge_submissions s
        where s.id = source_challenge_submission_id and s.creator_id = (select auth.uid())
      )
    )
  );

drop policy "owners update projects" on public.projects;
create policy "owners update projects" on public.projects
  for update to authenticated
  using ((select auth.uid()) = creator_id)
  with check (
    (select auth.uid()) = creator_id
    and (cover_image_path like (select auth.uid())::text || '/%' or cover_image_path like '/seed/%')
    and (
      source_challenge_submission_id is null
      or exists (
        select 1 from public.challenge_submissions s
        where s.id = source_challenge_submission_id and s.creator_id = (select auth.uid())
      )
    )
  );

-- audio_media: split the old "for all" policy so inserts/updates can require
-- the file to be in the caller's own folder.
drop policy "project owners manage audio" on public.audio_media;
create policy "project owners add audio" on public.audio_media
  for insert to authenticated
  with check (
    public.owns_project(project_id)
    and storage_path like (select auth.uid())::text || '/' || project_id::text || '/%'
  );
create policy "project owners update audio" on public.audio_media
  for update to authenticated
  using (public.owns_project(project_id))
  with check (
    public.owns_project(project_id)
    and (storage_path like (select auth.uid())::text || '/' || project_id::text || '/%'
         or storage_path like '/seed/%')
  );
create policy "project owners delete audio" on public.audio_media
  for delete to authenticated
  using (public.owns_project(project_id));

-- challenge_submissions: audio path must be <challenge_id>/<uid>/..., and a
-- promoted project must belong to the entrant.
drop policy "creators submit to open challenges" on public.challenge_submissions;
create policy "creators submit to open challenges" on public.challenge_submissions
  for insert to authenticated
  with check (
    (select auth.uid()) = creator_id
    and audio_storage_path like challenge_id::text || '/' || (select auth.uid())::text || '/%'
    and (promoted_project_id is null or public.owns_project(promoted_project_id))
    and exists (
      select 1 from public.challenges c
      where c.id = challenge_id and now() between c.starts_at and c.ends_at
    )
  );

drop policy "creators update own submissions" on public.challenge_submissions;
create policy "creators update own submissions" on public.challenge_submissions
  for update to authenticated
  using ((select auth.uid()) = creator_id)
  with check (
    (select auth.uid()) = creator_id
    and (promoted_project_id is null or public.owns_project(promoted_project_id))
  );

-- ---------------------------------------------------------------------------
-- Upload quota (DB backstop for the app limiter in src/lib/rate-limit.ts)
-- 40 files/hour ≈ 10 projects with artwork + up to 3 audio files each.
-- ---------------------------------------------------------------------------

create table public.upload_log (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references public.profiles (id) on delete cascade,
  bucket     text not null check (bucket in ('project-artwork','project-audio','challenge-audio')),
  path       text not null,
  created_at timestamptz not null default now()
);

create index upload_log_user_idx on public.upload_log (user_id, created_at desc);

alter table public.upload_log enable row level security;

create policy "users log their own uploads" on public.upload_log
  for insert to authenticated
  with check (
    (select auth.uid()) = user_id
    and (
      (bucket in ('project-artwork','project-audio') and path like (select auth.uid())::text || '/%')
      or (bucket = 'challenge-audio' and split_part(path, '/', 2) = (select auth.uid())::text)
    )
  );
create policy "users see their own uploads" on public.upload_log
  for select to authenticated
  using ((select auth.uid()) = user_id);

create trigger upload_log_rate_limit
  before insert on public.upload_log
  for each row execute function public.enforce_hourly_limit('user_id', '40');

-- ---------------------------------------------------------------------------
-- publish_project(): project + audio + credits in one transaction.
-- SECURITY INVOKER, so every insert is checked by the RLS policies above.
-- ---------------------------------------------------------------------------

create or replace function public.publish_project(p jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  uid      uuid := auth.uid();
  new_id   uuid;
  new_slug text;
  a        jsonb;
  c        jsonb;
  i        int := 0;
  has_a    boolean;
  has_b    boolean;
begin
  if uid is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;

  insert into public.projects (
    id, creator_id, slug, title, description, production_notes, category, genres,
    bpm, ai_disclosure, cover_image_path, external_links, daw
  )
  values (
    coalesce((p ->> 'id')::uuid, gen_random_uuid()),
    uid,
    p ->> 'slug',
    p ->> 'title',
    coalesce(p ->> 'description', ''),
    coalesce(p ->> 'production_notes', ''),
    p ->> 'category',
    coalesce(array(select jsonb_array_elements_text(coalesce(p -> 'genres', '[]'::jsonb))), '{}'),
    (p ->> 'bpm')::int,
    p ->> 'ai_disclosure',
    p ->> 'cover_image_path',
    coalesce(p -> 'external_links', '[]'::jsonb),
    nullif(p ->> 'daw', '')
  )
  returning id, slug into new_id, new_slug;

  for a in select value from jsonb_array_elements(coalesce(p -> 'audio', '[]'::jsonb)) loop
    insert into public.audio_media (project_id, variant, label, storage_path, mime_type, file_size_bytes, duration_seconds)
    values (
      new_id,
      a ->> 'variant',
      coalesce(nullif(a ->> 'label', ''), 'Main Mix'),
      a ->> 'storage_path',
      a ->> 'mime_type',
      (a ->> 'file_size_bytes')::bigint,
      (a ->> 'duration_seconds')::int
    );
  end loop;

  select bool_or(variant = 'comparison_a'), bool_or(variant = 'comparison_b')
    into has_a, has_b
    from public.audio_media where project_id = new_id;
  if has_a is null then
    raise exception 'A project needs at least one audio file' using errcode = '23514';
  end if;
  if has_a is distinct from has_b then
    raise exception 'A/B comparisons need both an A and a B file' using errcode = '23514';
  end if;

  for c in select value from jsonb_array_elements(coalesce(p -> 'credits', '[]'::jsonb)) loop
    insert into public.project_credits (project_id, credited_profile_id, credited_name, role_label, sort_order)
    values (
      new_id,
      (select pr.id from public.profiles pr where pr.username = lower(nullif(c ->> 'credited_username', ''))),
      c ->> 'credited_name',
      c ->> 'role_label',
      i
    );
    i := i + 1;
  end loop;

  return jsonb_build_object('id', new_id, 'slug', new_slug);
end;
$$;

revoke all on function public.publish_project(jsonb) from public, anon;
grant execute on function public.publish_project(jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- Data export v2
-- ---------------------------------------------------------------------------

create or replace function public.export_my_data()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'format_version', 2,
    'exported_at', now(),
    'account', (select jsonb_build_object('id', u.id, 'email', u.email, 'created_at', u.created_at)
                from auth.users u where u.id = auth.uid()),
    'profile', (select to_jsonb(p) from public.profiles p where p.id = auth.uid()),
    'projects', coalesce((
      select jsonb_agg(to_jsonb(pr) || jsonb_build_object(
        'audio',   (select coalesce(jsonb_agg(to_jsonb(a)), '[]') from public.audio_media a where a.project_id = pr.id),
        'credits', (select coalesce(jsonb_agg(to_jsonb(c) order by c.sort_order), '[]') from public.project_credits c where c.project_id = pr.id)
      ) order by pr.created_at)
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
    ), '[]'),
    'uploads', coalesce((
      select jsonb_agg(jsonb_build_object('bucket', l.bucket, 'path', l.path, 'created_at', l.created_at) order by l.created_at)
      from public.upload_log l where l.user_id = auth.uid()
    ), '[]')
  )
  where auth.uid() is not null;
$$;

revoke all on function public.export_my_data() from public, anon;
grant execute on function public.export_my_data() to authenticated;

-- ---------------------------------------------------------------------------
-- Storage: uploads go through server-issued signed upload URLs
-- (src/app/publish/actions.ts → prepareUploads), which check the hourly quota
-- first. Remove the direct-insert policies so the quota cannot be bypassed.
-- Update/delete-own policies stay so creators can still remove their files.
-- ---------------------------------------------------------------------------

drop policy if exists "users upload to their own artwork/audio folder" on storage.objects;
drop policy if exists "users upload their own challenge entries" on storage.objects;

-- Re-assert bucket limits (idempotent; matches src/lib/validation/audio.ts).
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
