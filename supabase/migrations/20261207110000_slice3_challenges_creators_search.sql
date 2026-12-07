-- AUXDROP Slice 3: challenges, creator profiles, search
--
-- Builds on the Slice 1 + 2 migrations (do not edit those; they may already be
-- applied to a hosted project). Adds:
--   * revoke public execute on Supabase's public.rls_auto_enable() (advisor fix)
--   * challenges: cover art + the channel promoted entries land in
--   * challenge_submissions: file type/size, protected columns, withdraw rules
--   * audio_media.bucket so a promoted entry reuses its challenge audio file
--   * promote_challenge_entry(): entry -> portfolio project in one transaction
--   * profiles: avatar/banner must sit in the owner's folder; id/username locked
--   * pg_trgm fuzzy search_catalog() over projects + creators
--   * creator_directory() with role + location filters, newest / most-projects sort
--
-- Challenges are created and edited with SQL (supabase/seed.sql or the SQL
-- Editor) using the service role; there is no admin UI yet.
--
-- Apply to the hosted project with: npx supabase db push --remote

-- ---------------------------------------------------------------------------
-- Supabase creates public.rls_auto_enable() on new projects; the security
-- advisor flags it as callable by anon/authenticated. It only needs to run
-- from its event trigger, so remove the public grants. No-op where it is absent.
-- ---------------------------------------------------------------------------

do $$
begin
  if to_regprocedure('public.rls_auto_enable()') is not null then
    revoke execute on function public.rls_auto_enable() from public, anon, authenticated;
  end if;
end;
$$;

-- ---------------------------------------------------------------------------
-- challenges
-- ---------------------------------------------------------------------------

alter table public.challenges
  add column cover_image_path text check (cover_image_path is null or char_length(cover_image_path) <= 300),
  add column category text not null default 'beat_production'
    check (category in ('beat_production','mixing_mastering','sound_design','film_game_audio','vocals','session'));

create index challenges_window_idx on public.challenges (ends_at desc, starts_at);

-- ---------------------------------------------------------------------------
-- challenge_submissions: file facts the server verified, and column guards
-- ---------------------------------------------------------------------------

alter table public.challenge_submissions
  add column mime_type text not null default 'audio/mpeg'
    check (mime_type in ('audio/mpeg','audio/wav','audio/x-wav','audio/flac')),
  add column file_size_bytes bigint not null default 0
    check (file_size_bytes between 0 and 26214400),
  add column audio_label text check (audio_label is null or char_length(audio_label) between 1 and 40);

create index challenge_submissions_creator_idx on public.challenge_submissions (creator_id, created_at desc);

-- Clients cannot move an entry to another challenge, swap its audio, forge
-- timestamps (to dodge the hourly limit), or detach it from a promoted project.
create or replace function public.protect_submission_columns()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.created_at := now();
    new.promoted_project_id := null;
    return new;
  end if;
  new.challenge_id       := old.challenge_id;
  new.creator_id         := old.creator_id;
  new.audio_storage_path := old.audio_storage_path;
  new.duration_seconds   := old.duration_seconds;
  new.mime_type          := old.mime_type;
  new.file_size_bytes    := old.file_size_bytes;
  -- audio_label stays editable (it is display text, not a file fact).
  new.created_at         := old.created_at;
  -- Once promoted, the link stays until the project itself is deleted
  -- (the FK's ON DELETE SET NULL arrives here after the project row is gone).
  if old.promoted_project_id is not null
     and new.promoted_project_id is distinct from old.promoted_project_id
     and exists (select 1 from public.projects where id = old.promoted_project_id) then
    new.promoted_project_id := old.promoted_project_id;
  end if;
  return new;
end;
$$;

-- Sorts before challenge_submissions_rate_limit (triggers fire alphabetically).
create trigger challenge_submissions_protect_columns
  before insert or update on public.challenge_submissions
  for each row execute function public.protect_submission_columns();

-- Withdraw only while the challenge is open and the entry is not in a portfolio.
drop policy "creators delete own submissions" on public.challenge_submissions;
create policy "creators withdraw open entries" on public.challenge_submissions
  for delete to authenticated
  using (
    (select auth.uid()) = creator_id
    and promoted_project_id is null
    and exists (
      select 1 from public.challenges c
      where c.id = challenge_id and now() between c.starts_at and c.ends_at
    )
  );

-- One portfolio project per entry.
create unique index projects_source_submission_key
  on public.projects (source_challenge_submission_id)
  where source_challenge_submission_id is not null;

-- ---------------------------------------------------------------------------
-- audio_media.bucket: promoted entries play their challenge-audio file
-- directly instead of copying it into project-audio.
-- ---------------------------------------------------------------------------

alter table public.audio_media
  add column bucket text not null default 'project-audio'
    check (bucket in ('project-audio','challenge-audio'));

-- True when p_path is the audio of the caller's own entry that p_project_id was promoted from.
create or replace function public.is_own_promoted_entry_audio(p_project_id uuid, p_path text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1
    from public.projects p
    join public.challenge_submissions s on s.id = p.source_challenge_submission_id
    where p.id = p_project_id
      and p.creator_id = (select auth.uid())
      and s.creator_id = (select auth.uid())
      and s.audio_storage_path = p_path
  );
$$;

drop policy "project owners add audio" on public.audio_media;
create policy "project owners add audio" on public.audio_media
  for insert to authenticated
  with check (
    public.owns_project(project_id)
    and (
      (bucket = 'project-audio'
        and storage_path like (select auth.uid())::text || '/' || project_id::text || '/%')
      or (bucket = 'challenge-audio' and public.is_own_promoted_entry_audio(project_id, storage_path))
    )
  );

drop policy "project owners update audio" on public.audio_media;
create policy "project owners update audio" on public.audio_media
  for update to authenticated
  using (public.owns_project(project_id))
  with check (
    public.owns_project(project_id)
    and (
      (bucket = 'project-audio'
        and (storage_path like (select auth.uid())::text || '/' || project_id::text || '/%'
             or storage_path like '/seed/%'))
      or (bucket = 'challenge-audio' and public.is_own_promoted_entry_audio(project_id, storage_path))
    )
  );

-- ---------------------------------------------------------------------------
-- promote_challenge_entry(): portfolio project from a challenge entry.
-- SECURITY INVOKER so the projects/audio/credits RLS policies apply. The AI
-- disclosure always comes from the entry so it cannot be changed on the way.
-- ---------------------------------------------------------------------------

create or replace function public.promote_challenge_entry(p jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  uid      uuid := auth.uid();
  s        public.challenge_submissions;
  ch       public.challenges;
  new_id   uuid;
  new_slug text;
  c        jsonb;
  i        int := 0;
begin
  if uid is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;

  select * into s
  from public.challenge_submissions
  where id = (p ->> 'submission_id')::uuid and creator_id = uid
  for update;
  if not found then
    raise exception 'Entry not found' using errcode = 'P0002';
  end if;
  if s.promoted_project_id is not null then
    raise exception 'This entry is already in your portfolio' using errcode = '23505';
  end if;

  select * into ch from public.challenges where id = s.challenge_id;
  if not ch.allow_portfolio_promotion then
    raise exception 'This challenge does not allow portfolio promotion' using errcode = '42501';
  end if;

  insert into public.projects (
    id, creator_id, slug, title, description, production_notes, category, genres,
    bpm, ai_disclosure, cover_image_path, external_links, daw, source_challenge_submission_id
  )
  values (
    coalesce((p ->> 'id')::uuid, gen_random_uuid()),
    uid,
    p ->> 'slug',
    coalesce(nullif(p ->> 'title', ''), s.title),
    coalesce(p ->> 'description', ''),
    coalesce(p ->> 'production_notes', ''),
    coalesce(nullif(p ->> 'category', ''), ch.category),
    coalesce(array(select jsonb_array_elements_text(coalesce(p -> 'genres', '[]'::jsonb))), '{}'),
    (p ->> 'bpm')::int,
    s.ai_disclosure,
    p ->> 'cover_image_path',
    coalesce(p -> 'external_links', '[]'::jsonb),
    nullif(p ->> 'daw', ''),
    s.id
  )
  returning id, slug into new_id, new_slug;

  insert into public.audio_media (project_id, variant, label, storage_path, bucket, mime_type, file_size_bytes, duration_seconds)
  values (new_id, 'primary', coalesce(s.audio_label, 'Challenge Entry'), s.audio_storage_path, 'challenge-audio', s.mime_type, s.file_size_bytes, s.duration_seconds);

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

  update public.challenge_submissions set promoted_project_id = new_id where id = s.id;

  return jsonb_build_object('id', new_id, 'slug', new_slug);
end;
$$;

revoke all on function public.promote_challenge_entry(jsonb) from public, anon;
grant execute on function public.promote_challenge_entry(jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- profiles: images live in the owner's project-artwork folder; identity is fixed
-- ---------------------------------------------------------------------------

alter table public.profiles
  add constraint profiles_media_paths check (
    (avatar_url is null or avatar_url like id::text || '/%' or avatar_url like '/seed/%')
    and (banner_url is null or banner_url like id::text || '/%' or banner_url like '/seed/%')
    and char_length(coalesce(avatar_url, '')) <= 300
    and char_length(coalesce(banner_url, '')) <= 300
  );

create or replace function public.protect_profile_columns()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if auth.uid() is not null then
    new.id := old.id;
    new.username := old.username;
    new.created_at := old.created_at;
  end if;
  return new;
end;
$$;

create trigger profiles_protect_columns
  before update on public.profiles
  for each row execute function public.protect_profile_columns();

create index profiles_roles_idx on public.profiles using gin (roles);

-- ---------------------------------------------------------------------------
-- Fuzzy search (pg_trgm). Scans are fine at MVP size; add trigram indexes and
-- switch to the % operators if the catalogue grows past ~100k rows.
-- ---------------------------------------------------------------------------

create schema if not exists extensions;
create extension if not exists pg_trgm with schema extensions;

create or replace function public.search_catalog(p_query text, p_limit int default 24)
returns table (kind text, id uuid, score real)
language sql
stable
security invoker
set search_path = ''
as $$
  with q as (
    select lower(trim(left(coalesce(p_query, ''), 80))) as t,
           least(greatest(coalesce(p_limit, 24), 1), 50) as lim
  ),
  projects as (
    select 'project'::text as kind, p.id, greatest(
             case when position(q.t in lower(p.title)) > 0 then 1.0 else 0 end,
             case when position(q.t in lower(c.display_name)) > 0
                    or position(q.t in c.username) > 0 then 0.8 else 0 end,
             case when position(q.t in lower(array_to_string(p.genres, ' '))) > 0 then 0.85 else 0 end,
             case when position(q.t in lower(p.description)) > 0 then 0.6 else 0 end,
             extensions.word_similarity(q.t, lower(p.title)),
             extensions.word_similarity(q.t, lower(c.display_name)) * 0.8,
             extensions.word_similarity(q.t, c.username) * 0.8,
             extensions.word_similarity(q.t, lower(array_to_string(p.genres, ' '))) * 0.85
           )::real as score
    from public.projects p
    join public.profiles c on c.id = p.creator_id
    cross join q
    where p.is_published and char_length(q.t) >= 2
  ),
  creators as (
    select 'creator'::text as kind, c.id, greatest(
             case when position(q.t in lower(c.display_name)) > 0
                    or position(q.t in c.username) > 0 then 1.0 else 0 end,
             case when position(q.t in lower(coalesce(c.location, ''))) > 0 then 0.7 else 0 end,
             case when position(q.t in replace(array_to_string(c.roles, ' '), '_', ' ')) > 0 then 0.7 else 0 end,
             extensions.word_similarity(q.t, lower(c.display_name)),
             extensions.word_similarity(q.t, c.username),
             extensions.word_similarity(q.t, lower(coalesce(c.location, ''))) * 0.7
           )::real as score
    from public.profiles c
    cross join q
    where char_length(q.t) >= 2
  )
  select r.kind, r.id, r.score
  from (
    (select * from projects where score > 0.5 order by score desc limit (select lim from q))
    union all
    (select * from creators where score > 0.5 order by score desc limit (select lim from q))
  ) r
  order by r.score desc, r.kind;
$$;

revoke all on function public.search_catalog(text, int) from public;
grant execute on function public.search_catalog(text, int) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Creator directory: role + location filters, creators with work first.
-- ---------------------------------------------------------------------------

create or replace function public.creator_directory(
  p_role text default null,
  p_location text default null,
  p_limit int default 48,
  p_offset int default 0,
  p_sort text default 'projects'
)
returns table (
  id uuid,
  username text,
  display_name text,
  bio text,
  location text,
  avatar_url text,
  banner_url text,
  roles text[],
  project_count bigint,
  recent_covers text[],
  created_at timestamptz
)
language sql
stable
security invoker
set search_path = ''
as $$
  select pr.id, pr.username, pr.display_name, pr.bio, pr.location, pr.avatar_url, pr.banner_url, pr.roles,
         (select count(*) from public.projects p where p.creator_id = pr.id and p.is_published) as project_count,
         array(
           select p.cover_image_path from public.projects p
           where p.creator_id = pr.id and p.is_published
           order by p.created_at desc limit 3
         ) as recent_covers,
         pr.created_at
  from public.profiles pr
  where (nullif(p_role, '') is null or p_role = any (pr.roles))
    and (nullif(trim(coalesce(p_location, '')), '') is null
         or position(lower(trim(p_location)) in lower(coalesce(pr.location, ''))) > 0)
  order by
    case when p_sort = 'newest' then null else
      (select count(*) from public.projects p where p.creator_id = pr.id and p.is_published) end desc nulls last,
    pr.created_at desc,
    pr.username
  limit least(greatest(coalesce(p_limit, 48), 1), 100)
  offset greatest(coalesce(p_offset, 0), 0);
$$;

revoke all on function public.creator_directory(text, text, int, int, text) from public;
grant execute on function public.creator_directory(text, text, int, int, text) to anon, authenticated;
