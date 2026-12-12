-- AUXDROP Studio ($49/month subscription for studios that hire).
--   * studio_plans: written only by the Stripe webhook (secret key), like creator_plans.
--   * is_studio(uid), studio_member_ids(uuid[]): the single entitlement check + marker lookup.
--   * check_inquiry() / check_commission(): Studio members get 30 inquiries and
--     15 commission requests per day (free: 10 and 5). The per-creator cap
--     (2 per day to the same creator) is the same for everyone.
--   * studio_shortlist + studio_saved_searches: private to the studio. Adding or
--     editing needs an active Studio plan; reading and deleting your own rows
--     always works (so a lapsed plan never locks anyone out of their data).
--   * export_my_studio_data(): merged into the account export by the app.

-- ---------------------------------------------------------------------------
-- Plan
-- ---------------------------------------------------------------------------

create table public.studio_plans (
  user_id                uuid primary key references public.profiles (id) on delete cascade,
  plan                   text not null default 'free' check (plan in ('free','studio')),
  status                 text not null default 'inactive'
                           check (status in ('active','trialing','past_due','canceled','inactive')),
  stripe_customer_id     text check (stripe_customer_id is null or stripe_customer_id ~ '^cus_[A-Za-z0-9]+$'),
  stripe_subscription_id text unique check (stripe_subscription_id is null or stripe_subscription_id ~ '^sub_[A-Za-z0-9]+$'),
  current_period_end     timestamptz,
  updated_at             timestamptz not null default now()
);
create index studio_plans_customer_idx on public.studio_plans (stripe_customer_id);

alter table public.studio_plans enable row level security;
revoke all on public.studio_plans from anon;
revoke insert, update, delete on public.studio_plans from authenticated;
create policy "users read their studio plan" on public.studio_plans
  for select to authenticated using ((select auth.uid()) = user_id);
-- No client writes: the Stripe webhook (secret key) keeps this table current.

create or replace function public.is_studio(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.studio_plans
    where user_id = p_user_id and plan = 'studio' and status in ('active','trialing')
  );
$$;

-- Which of these users have an active Studio plan (the public "Studio" marker).
create or replace function public.studio_member_ids(p_ids uuid[])
returns setof uuid
language sql
stable
security definer
set search_path = ''
as $$
  select sp.user_id from public.studio_plans sp
  where sp.user_id = any (p_ids[1:500]) and sp.plan = 'studio' and sp.status in ('active','trialing');
$$;

revoke all on function public.is_studio(uuid), public.studio_member_ids(uuid[]) from public;
grant execute on function public.is_studio(uuid), public.studio_member_ids(uuid[]) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Higher contact limits for Studio members
-- ---------------------------------------------------------------------------

create or replace function public.check_inquiry()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  r   public.profiles;
  lim integer;
begin
  if uid is null then
    return new;
  end if;
  new.sender_id := uid;
  new.reply_email := coalesce((select email from auth.users where id = uid), '');
  new.email_status := 'pending';
  new.read_at := null;
  new.created_at := now();

  select * into r from public.profiles where id = new.recipient_id;
  if r.id is null or r.hidden_at is not null then
    raise exception 'Creator not found' using errcode = 'P0002';
  end if;
  if new.pack_id is not null and not exists (
    select 1 from public.packs where id = new.pack_id and creator_id = new.recipient_id and is_published and hidden_at is null
  ) then
    raise exception 'Pack not found' using errcode = 'P0002';
  end if;
  if not r.open_to_work and new.pack_id is null then
    raise exception 'This creator is not taking inquiries' using errcode = '42501';
  end if;
  if exists (select 1 from public.inquiry_blocks where blocker_id = new.recipient_id and blocked_id = uid) then
    raise exception 'This creator is not taking inquiries' using errcode = '42501';
  end if;
  lim := case when public.is_studio(uid) then 30 else 10 end;
  if (select count(*) from public.inquiries where sender_id = uid and created_at > now() - interval '24 hours') >= lim then
    raise exception 'Rate limit: at most % inquiries per day', lim using errcode = 'P0001';
  end if;
  if (select count(*) from public.inquiries
      where sender_id = uid and recipient_id = new.recipient_id and created_at > now() - interval '24 hours') >= 2 then
    raise exception 'Rate limit: at most 2 inquiries to the same creator per day' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

create or replace function public.check_commission()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  r   public.profiles;
  lim integer;
begin
  if uid is null then
    return new;
  end if;
  new.studio_id := uid;
  new.status := 'requested';
  new.quote_cents := null;
  new.quote_note := '';
  new.quote_due := null;
  new.payment_mode := null;
  new.paid_at := null;
  new.delivery_note := '';
  new.delivery_url := null;
  new.created_at := now();
  new.updated_at := now();

  select * into r from public.profiles where id = new.creator_id;
  if r.id is null or r.hidden_at is not null then
    raise exception 'Creator not found' using errcode = 'P0002';
  end if;
  if new.source_pack_id is not null and not exists (
    select 1 from public.packs where id = new.source_pack_id and creator_id = new.creator_id and is_published and hidden_at is null
  ) then
    raise exception 'Pack not found' using errcode = 'P0002';
  end if;
  if not r.open_to_work and new.source_pack_id is null then
    raise exception 'This creator is not taking commissions' using errcode = '42501';
  end if;
  if exists (select 1 from public.inquiry_blocks where blocker_id = new.creator_id and blocked_id = uid) then
    raise exception 'This creator is not taking commissions' using errcode = '42501';
  end if;
  lim := case when public.is_studio(uid) then 15 else 5 end;
  if (select count(*) from public.commissions where studio_id = uid and created_at > now() - interval '24 hours') >= lim then
    raise exception 'Rate limit: at most % commission requests per day', lim using errcode = 'P0001';
  end if;
  if (select count(*) from public.commissions
      where studio_id = uid and creator_id = new.creator_id and created_at > now() - interval '24 hours') >= 2 then
    raise exception 'Rate limit: at most 2 commission requests to the same creator per day' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- Shortlist of creators (private to the studio; creators never see it)
-- ---------------------------------------------------------------------------

create table public.studio_shortlist (
  studio_id  uuid not null references public.profiles (id) on delete cascade,
  creator_id uuid not null references public.profiles (id) on delete cascade,
  note       text not null default '' check (char_length(note) <= 280),
  created_at timestamptz not null default now(),
  primary key (studio_id, creator_id),
  constraint studio_shortlist_not_self check (studio_id <> creator_id)
);
create index studio_shortlist_creator_idx on public.studio_shortlist (creator_id);

create or replace function public.check_studio_shortlist()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    return new;
  end if;
  if tg_op = 'UPDATE' then
    -- Only the note changes.
    new.studio_id := old.studio_id;
    new.creator_id := old.creator_id;
    new.created_at := old.created_at;
    return new;
  end if;
  new.created_at := now();
  if not exists (select 1 from public.profiles where id = new.creator_id and hidden_at is null) then
    raise exception 'Creator not found' using errcode = 'P0002';
  end if;
  if (select count(*) from public.studio_shortlist where studio_id = new.studio_id) >= 200 then
    raise exception 'Shortlist limit: at most 200 creators' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

create trigger studio_shortlist_check
  before insert or update on public.studio_shortlist
  for each row execute function public.check_studio_shortlist();

alter table public.studio_shortlist enable row level security;
revoke all on public.studio_shortlist from anon;
create policy "studios read their shortlist" on public.studio_shortlist
  for select to authenticated using ((select auth.uid()) = studio_id);
create policy "studio members add to their shortlist" on public.studio_shortlist
  for insert to authenticated
  with check ((select auth.uid()) = studio_id and (select public.is_studio(auth.uid())));
create policy "studio members edit shortlist notes" on public.studio_shortlist
  for update to authenticated
  using ((select auth.uid()) = studio_id and (select public.is_studio(auth.uid())))
  with check ((select auth.uid()) = studio_id);
create policy "studios remove from their shortlist" on public.studio_shortlist
  for delete to authenticated using ((select auth.uid()) = studio_id);

-- ---------------------------------------------------------------------------
-- Saved searches (a named /creators or /packs filter; the app normalizes the query)
-- ---------------------------------------------------------------------------

create table public.studio_saved_searches (
  id         uuid primary key default gen_random_uuid(),
  studio_id  uuid not null references public.profiles (id) on delete cascade,
  name       text not null check (char_length(btrim(name)) between 1 and 80),
  scope      text not null check (scope in ('creators','packs')),
  query      text not null default '' check (char_length(query) <= 500 and query !~ '[[:space:]<>"#]' and left(query, 1) <> '?'),
  created_at timestamptz not null default now(),
  constraint studio_saved_searches_name unique (studio_id, name)
);
create index studio_saved_searches_studio_idx on public.studio_saved_searches (studio_id, created_at desc);

create or replace function public.check_studio_saved_search()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if auth.uid() is null then
    return new;
  end if;
  new.created_at := now();
  if (select count(*) from public.studio_saved_searches where studio_id = new.studio_id) >= 25 then
    raise exception 'Saved search limit: at most 25' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

create trigger studio_saved_searches_check
  before insert on public.studio_saved_searches
  for each row execute function public.check_studio_saved_search();

alter table public.studio_saved_searches enable row level security;
revoke all on public.studio_saved_searches from anon;
revoke update on public.studio_saved_searches from authenticated;
create policy "studios read their saved searches" on public.studio_saved_searches
  for select to authenticated using ((select auth.uid()) = studio_id);
create policy "studio members save searches" on public.studio_saved_searches
  for insert to authenticated
  with check ((select auth.uid()) = studio_id and (select public.is_studio(auth.uid())));
create policy "studios delete their saved searches" on public.studio_saved_searches
  for delete to authenticated using ((select auth.uid()) = studio_id);

-- ---------------------------------------------------------------------------
-- Export (the app merges this into /api/account/export under "studio")
-- ---------------------------------------------------------------------------

create or replace function public.export_my_studio_data()
returns jsonb
language sql
stable
security invoker
set search_path = ''
as $$
  select jsonb_build_object(
    'plan', (select to_jsonb(sp) - 'stripe_customer_id' - 'stripe_subscription_id' from public.studio_plans sp where sp.user_id = auth.uid()),
    'shortlist', coalesce((select jsonb_agg(jsonb_build_object('creator_id', s.creator_id, 'note', s.note, 'created_at', s.created_at) order by s.created_at)
                           from public.studio_shortlist s where s.studio_id = auth.uid()), '[]'::jsonb),
    'saved_searches', coalesce((select jsonb_agg(jsonb_build_object('name', q.name, 'scope', q.scope, 'query', q.query, 'created_at', q.created_at) order by q.created_at)
                                from public.studio_saved_searches q where q.studio_id = auth.uid()), '[]'::jsonb)
  );
$$;

revoke all on function public.export_my_studio_data() from public;
grant execute on function public.export_my_studio_data() to authenticated;
