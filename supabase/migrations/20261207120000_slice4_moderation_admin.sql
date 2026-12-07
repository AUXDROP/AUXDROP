-- AUXDROP Slice 4: reporting, moderation, and the admin area
--
-- Builds on the Slice 1-3 migrations (do not edit those; they may already be
-- applied to a hosted project). Adds:
--   * admin_users + is_admin(): who can moderate. Admins are added with SQL
--     only (SQL Editor / service role); there is no client write policy.
--   * hidden_at / hidden_by on projects, profiles, challenge_submissions.
--     Hidden content disappears from every public read (RLS); owners and
--     admins still see it. Clients cannot set or clear these columns.
--   * moderation_reports: review fields, one open report per reporter +
--     target, target must exist, no self-reports, review via review_report().
--   * set_content_hidden(): hide / unhide (hiding resolves open reports on
--     that target).
--   * moderation_actions: audit log of every admin action.
--   * challenges: admins create / edit / delete (delete only without entries)
--     from /admin/challenges, replacing SQL-only challenge management.
--
-- Apply to the hosted project with: npx supabase db push --remote

-- ---------------------------------------------------------------------------
-- Admins
-- ---------------------------------------------------------------------------

create table public.admin_users (
  user_id    uuid primary key references public.profiles (id) on delete cascade,
  note       text not null default '' check (char_length(note) <= 200),
  created_at timestamptz not null default now()
);

alter table public.admin_users enable row level security;

-- An admin can see that they are one; nobody can write through the API.
create policy "admins see their own admin row" on public.admin_users
  for select to authenticated using ((select auth.uid()) = user_id);

create or replace function public.is_admin()
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.admin_users where user_id = (select auth.uid()));
$$;

revoke all on function public.is_admin() from public;
-- anon needs execute because the public read policies below call it.
grant execute on function public.is_admin() to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Hidden content
-- ---------------------------------------------------------------------------

alter table public.projects
  add column hidden_at timestamptz,
  add column hidden_by uuid references public.profiles (id) on delete set null;
alter table public.profiles
  add column hidden_at timestamptz,
  add column hidden_by uuid references public.profiles (id) on delete set null;
alter table public.challenge_submissions
  add column hidden_at timestamptz,
  add column hidden_by uuid references public.profiles (id) on delete set null;

-- Clients other than admins cannot hide, unhide, or pre-hide anything.
-- The service role and seed scripts (auth.uid() null) are unaffected.
create or replace function public.protect_moderation_columns()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null or public.is_admin() then
    return new;
  end if;
  if tg_op = 'INSERT' then
    new.hidden_at := null;
    new.hidden_by := null;
  else
    new.hidden_at := old.hidden_at;
    new.hidden_by := old.hidden_by;
  end if;
  return new;
end;
$$;

create trigger projects_protect_moderation
  before insert or update on public.projects
  for each row execute function public.protect_moderation_columns();
create trigger profiles_protect_moderation
  before insert or update on public.profiles
  for each row execute function public.protect_moderation_columns();
create trigger challenge_submissions_protect_moderation
  before insert or update on public.challenge_submissions
  for each row execute function public.protect_moderation_columns();

create or replace function public.is_profile_hidden(p_profile_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select hidden_at is not null from public.profiles where id = p_profile_id), false);
$$;

revoke all on function public.is_profile_hidden(uuid) from public;
grant execute on function public.is_profile_hidden(uuid) to anon, authenticated;

-- Public reads skip hidden rows (and everything by a hidden creator).
-- search_catalog() and creator_directory() are SECURITY INVOKER, so they
-- follow these policies without changes.
drop policy "profiles are public" on public.profiles;
create policy "visible profiles are public" on public.profiles
  for select using (
    hidden_at is null
    or (select auth.uid()) = id
    or (select public.is_admin())
  );

drop policy "published projects are public" on public.projects;
create policy "published projects are public" on public.projects
  for select using (
    (is_published and hidden_at is null and not public.is_profile_hidden(creator_id))
    or (select auth.uid()) = creator_id
    or (select public.is_admin())
  );

drop policy "submissions are public" on public.challenge_submissions;
create policy "visible submissions are public" on public.challenge_submissions
  for select using (
    (hidden_at is null and not public.is_profile_hidden(creator_id))
    or (select auth.uid()) = creator_id
    or (select public.is_admin())
  );

-- ---------------------------------------------------------------------------
-- Moderation reports
-- ---------------------------------------------------------------------------

alter table public.moderation_reports
  add column reviewed_by     uuid references public.profiles (id) on delete set null,
  add column reviewed_at     timestamptz,
  add column resolution_note text not null default '' check (char_length(resolution_note) <= 1000),
  add column updated_at      timestamptz not null default now();

-- One open report per reporter and target (stops repeat-click spam).
create unique index moderation_reports_one_open_per_target
  on public.moderation_reports (reporter_id, target_type, target_id)
  where status in ('open', 'reviewing') and reporter_id is not null;

-- On insert by a client: the target must exist, must not be the reporter's
-- own content, and review fields start empty. Named so it sorts before
-- moderation_reports_rate_limit (triggers fire alphabetically).
create or replace function public.check_report_target()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  owner_id uuid;
begin
  if auth.uid() is null then
    return new;
  end if;
  owner_id := case new.target_type
    when 'project' then (select creator_id from public.projects where id = new.target_id)
    when 'profile' then (select id from public.profiles where id = new.target_id)
    when 'challenge_submission' then (select creator_id from public.challenge_submissions where id = new.target_id)
  end;
  if owner_id is null then
    raise exception 'Report target not found' using errcode = 'P0002';
  end if;
  if owner_id = auth.uid() then
    raise exception 'You cannot report your own content' using errcode = '42501';
  end if;
  new.status := 'open';
  new.reviewed_by := null;
  new.reviewed_at := null;
  new.resolution_note := '';
  new.created_at := now();
  new.updated_at := now();
  return new;
end;
$$;

create trigger moderation_reports_check_target
  before insert on public.moderation_reports
  for each row execute function public.check_report_target();

create policy "admins see all reports" on public.moderation_reports
  for select to authenticated using ((select public.is_admin()));

-- ---------------------------------------------------------------------------
-- Audit log
-- ---------------------------------------------------------------------------

create table public.moderation_actions (
  id          uuid primary key default gen_random_uuid(),
  admin_id    uuid references public.profiles (id) on delete set null,
  action      text not null check (action in (
                'report_status', 'hide', 'unhide',
                'challenge_create', 'challenge_update', 'challenge_delete')),
  target_type text not null check (target_type in ('project', 'profile', 'challenge_submission', 'challenge', 'report')),
  target_id   uuid not null,
  report_id   uuid references public.moderation_reports (id) on delete set null,
  detail      text not null default '' check (char_length(detail) <= 1000),
  created_at  timestamptz not null default now()
);

create index moderation_actions_created_idx on public.moderation_actions (created_at desc);
create index moderation_actions_target_idx on public.moderation_actions (target_type, target_id);

alter table public.moderation_actions enable row level security;

-- Written only by the SECURITY DEFINER functions/triggers below.
create policy "admins read the moderation log" on public.moderation_actions
  for select to authenticated using ((select public.is_admin()));

-- ---------------------------------------------------------------------------
-- review_report(): set a report's status (open / reviewing / resolved / dismissed)
-- ---------------------------------------------------------------------------

create or replace function public.review_report(p_report_id uuid, p_status text, p_note text default '')
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  r   public.moderation_reports;
begin
  if uid is null or not public.is_admin() then
    raise exception 'Admins only' using errcode = '42501';
  end if;
  if p_status not in ('open', 'reviewing', 'resolved', 'dismissed') then
    raise exception 'Unknown status %', p_status using errcode = '22023';
  end if;

  update public.moderation_reports
     set status = p_status,
         resolution_note = left(coalesce(p_note, ''), 1000),
         reviewed_by = case when p_status = 'open' then null else uid end,
         reviewed_at = case when p_status = 'open' then null else now() end,
         updated_at = now()
   where id = p_report_id
  returning * into r;
  if not found then
    raise exception 'Report not found' using errcode = 'P0002';
  end if;

  insert into public.moderation_actions (admin_id, action, target_type, target_id, report_id, detail)
  values (uid, 'report_status', 'report', r.id, r.id, p_status || coalesce(': ' || nullif(left(p_note, 900), ''), ''));

  return jsonb_build_object('id', r.id, 'status', r.status);
end;
$$;

revoke all on function public.review_report(uuid, text, text) from public, anon;
grant execute on function public.review_report(uuid, text, text) to authenticated;

-- ---------------------------------------------------------------------------
-- set_content_hidden(): hide or unhide a project, profile, or challenge entry.
-- Hiding resolves every open/reviewing report on that target.
-- ---------------------------------------------------------------------------

create or replace function public.set_content_hidden(
  p_target_type text,
  p_target_id uuid,
  p_hidden boolean,
  p_report_id uuid default null,
  p_note text default ''
)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid     uuid := auth.uid();
  stamp   timestamptz := case when p_hidden then now() else null end;
  by_whom uuid := case when p_hidden then uid else null end;
  n       int;
begin
  if uid is null or not public.is_admin() then
    raise exception 'Admins only' using errcode = '42501';
  end if;

  if p_target_type = 'project' then
    update public.projects set hidden_at = stamp, hidden_by = by_whom where id = p_target_id;
  elsif p_target_type = 'profile' then
    update public.profiles set hidden_at = stamp, hidden_by = by_whom where id = p_target_id;
  elsif p_target_type = 'challenge_submission' then
    update public.challenge_submissions set hidden_at = stamp, hidden_by = by_whom where id = p_target_id;
  else
    raise exception 'Unknown target type %', p_target_type using errcode = '22023';
  end if;
  get diagnostics n = row_count;
  if n = 0 then
    raise exception 'Content not found' using errcode = 'P0002';
  end if;

  if p_hidden then
    update public.moderation_reports
       set status = 'resolved',
           reviewed_by = uid,
           reviewed_at = now(),
           resolution_note = case when resolution_note = '' then 'Content hidden' else resolution_note end,
           updated_at = now()
     where target_type = p_target_type
       and target_id = p_target_id
       and status in ('open', 'reviewing');
  end if;

  insert into public.moderation_actions (admin_id, action, target_type, target_id, report_id, detail)
  values (uid, case when p_hidden then 'hide' else 'unhide' end, p_target_type, p_target_id,
          p_report_id, left(coalesce(p_note, ''), 1000));

  return jsonb_build_object('target_type', p_target_type, 'target_id', p_target_id, 'hidden', p_hidden);
end;
$$;

revoke all on function public.set_content_hidden(text, uuid, boolean, uuid, text) from public, anon;
grant execute on function public.set_content_hidden(text, uuid, boolean, uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- Challenges: admin create / edit / delete
-- ---------------------------------------------------------------------------

-- Same limits as src/lib/validation/moderation.ts (challengeSchema).
-- NOT VALID: existing rows are not re-checked, new writes are.
alter table public.challenges
  add constraint challenges_text_lengths check (
    char_length(title) between 1 and 120
    and char_length(prompt) between 1 and 2000
    and char_length(rules) between 1 and 4000
  ) not valid;

alter table public.challenges
  add column updated_at timestamptz not null default now();

create trigger challenges_set_updated_at
  before update on public.challenges
  for each row execute function public.set_updated_at();

create policy "admins create challenges" on public.challenges
  for insert to authenticated with check ((select public.is_admin()));
create policy "admins edit challenges" on public.challenges
  for update to authenticated
  using ((select public.is_admin())) with check ((select public.is_admin()));
-- Deleting would cascade to entries, so only empty challenges can be deleted.
create policy "admins delete empty challenges" on public.challenges
  for delete to authenticated
  using (
    (select public.is_admin())
    and not exists (select 1 from public.challenge_submissions s where s.challenge_id = challenges.id)
  );

create or replace function public.log_challenge_change()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is not null then
    insert into public.moderation_actions (admin_id, action, target_type, target_id, detail)
    values (
      auth.uid(),
      case tg_op when 'INSERT' then 'challenge_create' when 'UPDATE' then 'challenge_update' else 'challenge_delete' end,
      'challenge',
      coalesce(new.id, old.id),
      coalesce(new.slug, old.slug)
    );
  end if;
  return coalesce(new, old);
end;
$$;

create trigger challenges_log_change
  after insert or update or delete on public.challenges
  for each row execute function public.log_challenge_change();
