-- =============================================================================
-- Creator Pro perks (Dec 12 2026): priority placement + creator analytics.
--   * creator_stats_daily: privacy-safe daily counters per project / pack
--     (plays, stem-mixer auditions, pack views, "Get this pack" clicks).
--     No viewer ids, IPs, or user agents are stored; only a count per day.
--     Only the server (secret key) writes, through record_creator_stat().
--     Creators read only their own rows, and only while they are on Pro.
--     Inquiries over time come from public.inquiries (already recipient-only).
--   * search_catalog(): Pro creators' matches get a +0.1 score boost (only
--     after a result already passes the 0.5 match threshold) and a `pro` flag.
--   * creator_directory(): Pro creators come first in the default
--     ("projects") sort and carry an `is_pro` flag; "newest" is unchanged.
--   * pro_creator_ids(): which of the given creators are on Pro (public, same
--     facts as the profile PRO badge).
-- =============================================================================

-- ---------------------------------------------------------------------------
-- Analytics counters
-- ---------------------------------------------------------------------------

create table public.creator_stats_daily (
  creator_id uuid not null references public.profiles (id) on delete cascade,
  day        date not null,
  metric     text not null check (metric in ('play','audition','pack_view','store_click')),
  project_id uuid references public.projects (id) on delete cascade,
  pack_id    uuid references public.packs (id) on delete cascade,
  subject_id uuid generated always as (coalesce(project_id, pack_id)) stored,
  count      integer not null default 0 check (count between 0 and 100000),
  primary key (subject_id, day, metric),
  constraint creator_stats_subject check (
    (metric in ('play','audition') and project_id is not null and pack_id is null)
    or (metric in ('pack_view','store_click') and pack_id is not null and project_id is null)
  )
);

create index creator_stats_daily_creator_day on public.creator_stats_daily (creator_id, day);

alter table public.creator_stats_daily enable row level security;
revoke all on public.creator_stats_daily from public, anon, authenticated;
grant select on public.creator_stats_daily to authenticated;

create policy "pro creators read their own stats" on public.creator_stats_daily
  for select to authenticated
  using ((select auth.uid()) = creator_id and public.is_pro((select auth.uid())));
-- No client writes. record_creator_stat() (service role only) adds to the counters;
-- p_viewer = the signed-in visitor, so creators' own plays and views don't count.

create or replace function public.record_creator_stat(p_metric text, p_subject_id uuid, p_viewer uuid default null)
returns boolean
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  owner uuid;
begin
  if p_metric in ('play','audition') then
    select p.creator_id into owner from public.projects p
    where p.id = p_subject_id and p.is_published and p.hidden_at is null
      and not public.is_profile_hidden(p.creator_id);
    if owner is null or owner = p_viewer then return false; end if;
    insert into public.creator_stats_daily as s (creator_id, day, metric, project_id, count)
    values (owner, (now() at time zone 'utc')::date, p_metric, p_subject_id, 1)
    on conflict (subject_id, day, metric)
      do update set count = least(s.count + 1, 100000);
  elsif p_metric in ('pack_view','store_click') then
    select k.creator_id into owner from public.packs k
    where k.id = p_subject_id and k.is_published and k.hidden_at is null
      and not public.is_profile_hidden(k.creator_id);
    if owner is null or owner = p_viewer then return false; end if;
    insert into public.creator_stats_daily as s (creator_id, day, metric, pack_id, count)
    values (owner, (now() at time zone 'utc')::date, p_metric, p_subject_id, 1)
    on conflict (subject_id, day, metric)
      do update set count = least(s.count + 1, 100000);
  else
    raise exception 'unknown metric' using errcode = '22023';
  end if;
  return true;
end;
$$;

revoke all on function public.record_creator_stat(text, uuid, uuid) from public, anon, authenticated;
grant execute on function public.record_creator_stat(text, uuid, uuid) to service_role;

-- ---------------------------------------------------------------------------
-- Which creators are on Pro (public: the profile already shows a PRO badge)
-- ---------------------------------------------------------------------------

create or replace function public.pro_creator_ids(p_ids uuid[])
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select cp.user_id from public.creator_plans cp
  where cp.user_id = any (p_ids[1:200])
    and cp.plan = 'pro' and cp.status in ('active','trialing');
$$;

revoke all on function public.pro_creator_ids(uuid[]) from public;
grant execute on function public.pro_creator_ids(uuid[]) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- search_catalog(): Pro boost (+0.1 after the threshold) and a `pro` column.
-- The return type changes, so the old function is dropped first.
-- ---------------------------------------------------------------------------

drop function if exists public.search_catalog(text, int);

create function public.search_catalog(p_query text, p_limit int default 24)
returns table (kind text, id uuid, score real, pro boolean)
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
    select 'project'::text as kind, p.id, p.creator_id, greatest(
             case when position(q.t in lower(p.title)) > 0 then 1.0 else 0 end,
             case when position(q.t in lower(c.display_name)) > 0
                    or position(q.t in c.username) > 0 then 0.8 else 0 end,
             case when position(q.t in lower(array_to_string(p.genres, ' '))) > 0 then 0.85 else 0 end,
             case when position(q.t in lower(coalesce(p.game_title, '') || ' ' || coalesce(p.studio_name, ''))) > 0 then 0.85 else 0 end,
             case when position(q.t in lower(array_to_string(p.tools_used, ' '))) > 0 then 0.75 else 0 end,
             case when position(q.t in lower(p.description)) > 0 then 0.6 else 0 end,
             extensions.word_similarity(q.t, lower(p.title)),
             extensions.word_similarity(q.t, lower(c.display_name)) * 0.8,
             extensions.word_similarity(q.t, c.username) * 0.8,
             extensions.word_similarity(q.t, lower(array_to_string(p.genres, ' '))) * 0.85,
             extensions.word_similarity(q.t, lower(coalesce(p.game_title, ''))) * 0.85
           )::real as score
    from public.projects p
    join public.profiles c on c.id = p.creator_id
    cross join q
    where p.is_published and char_length(q.t) >= 2
  ),
  creators as (
    select 'creator'::text as kind, c.id, c.id as creator_id, greatest(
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
  ),
  packs as (
    select 'pack'::text as kind, k.id, k.creator_id, greatest(
             case when position(q.t in lower(k.title)) > 0 then 1.0 else 0 end,
             case when position(q.t in lower(c.display_name)) > 0
                    or position(q.t in c.username) > 0 then 0.8 else 0 end,
             case when position(q.t in lower(k.summary)) > 0 then 0.7 else 0 end,
             case when exists (select 1 from public.pack_deliverables d where d.pack_id = k.id and position(q.t in d.target) > 0)
                  then 0.75 else 0 end,
             case when position(q.t in lower(k.description)) > 0 then 0.6 else 0 end,
             extensions.word_similarity(q.t, lower(k.title)),
             extensions.word_similarity(q.t, lower(c.display_name)) * 0.8
           )::real as score
    from public.packs k
    join public.profiles c on c.id = k.creator_id
    cross join q
    where k.is_published and char_length(q.t) >= 2
  ),
  matched as (
    select m.kind, m.id, public.is_pro(m.creator_id) as pro, m.score
    from (
      select * from projects where score > 0.5
      union all select * from creators where score > 0.5
      union all select * from packs where score > 0.5
    ) m
  ),
  boosted as (
    select kind, id, pro, (score + case when pro then 0.1 else 0 end)::real as score,
           row_number() over (partition by kind order by score + case when pro then 0.1 else 0 end desc, id) as rn
    from matched
  )
  select b.kind, b.id, b.score, b.pro
  from boosted b
  where b.rn <= (select lim from q)
  order by b.score desc, b.kind, b.id;
$$;

revoke all on function public.search_catalog(text, int) from public;
grant execute on function public.search_catalog(text, int) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- creator_directory(): Pro creators first in the default sort, `is_pro` column.
-- ---------------------------------------------------------------------------

drop function if exists public.creator_directory(text, text, int, int, text, boolean);

create function public.creator_directory(
  p_role text default null,
  p_location text default null,
  p_limit int default 48,
  p_offset int default 0,
  p_sort text default 'projects',
  p_open_to_work boolean default false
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
  created_at timestamptz,
  open_to_work boolean,
  is_pro boolean
)
language sql
stable
security invoker
set search_path = ''
as $$
  select d.id, d.username, d.display_name, d.bio, d.location, d.avatar_url, d.banner_url, d.roles,
         d.project_count, d.recent_covers, d.created_at, d.open_to_work, d.is_pro
  from (
    select pr.id, pr.username, pr.display_name, pr.bio, pr.location, pr.avatar_url, pr.banner_url, pr.roles,
           (select count(*) from public.projects p where p.creator_id = pr.id and p.is_published) as project_count,
           array(
             select p.cover_image_path from public.projects p
             where p.creator_id = pr.id and p.is_published
             order by p.created_at desc limit 3
           ) as recent_covers,
           pr.created_at,
           pr.open_to_work,
           public.is_pro(pr.id) as is_pro
    from public.profiles pr
    where (nullif(p_role, '') is null or p_role = any (pr.roles))
      and (nullif(trim(coalesce(p_location, '')), '') is null
           or position(lower(trim(p_location)) in lower(coalesce(pr.location, ''))) > 0)
      and (not coalesce(p_open_to_work, false) or pr.open_to_work)
  ) d
  order by
    case when p_sort = 'newest' then false else d.is_pro end desc,
    case when p_sort = 'newest' then null else d.project_count end desc nulls last,
    d.created_at desc,
    d.username
  limit least(greatest(coalesce(p_limit, 48), 1), 100)
  offset greatest(coalesce(p_offset, 0), 0);
$$;

revoke all on function public.creator_directory(text, text, int, int, text, boolean) from public;
grant execute on function public.creator_directory(text, text, int, int, text, boolean) to anon, authenticated;
