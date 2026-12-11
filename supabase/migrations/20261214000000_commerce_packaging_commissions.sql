-- =============================================================================
-- Stage 5 (owner decision, Dec 11 2026): selling on AUXDROP.
--   * packs: optional external store link, optional AUXDROP price (USD).
--   * pack_files + private 'pack-files' bucket: the creator's WAVs, read by the
--     server to build engine folder layouts at download time (no FFmpeg, no R2).
--   * payout_accounts (Stripe Connect Express), creator_plans (Creator Pro),
--     platform_fee_bps(): 10% standard, 5% Pro.
--   * orders: pack purchases and commission payments. Only the server writes
--     them (secret key), after Stripe confirms payment by webhook.
--   * commissions + commission_messages (Scout Desk): request, quote, accept
--     (pay on AUXDROP or directly), deliver, complete. Status changes go
--     through commission_action() so each side can only take its own steps.
--   * upload quota: pack files get their own 300/hour budget.
--   * export_my_data() v4.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- Packs: store link optional, AUXDROP price
-- ---------------------------------------------------------------------------

alter table public.packs alter column store_url drop not null;
alter table public.packs
  add column price_cents integer
    check (price_cents is null or price_cents = 0 or price_cents between 100 and 100000),
  add column currency text not null default 'usd' check (currency = 'usd');

-- ---------------------------------------------------------------------------
-- Plans and fees
-- ---------------------------------------------------------------------------

create table public.creator_plans (
  user_id                uuid primary key references public.profiles (id) on delete cascade,
  plan                   text not null default 'free' check (plan in ('free','pro')),
  status                 text not null default 'inactive'
                           check (status in ('active','trialing','past_due','canceled','inactive')),
  stripe_customer_id     text unique check (stripe_customer_id is null or stripe_customer_id ~ '^cus_[A-Za-z0-9]+$'),
  stripe_subscription_id text unique check (stripe_subscription_id is null or stripe_subscription_id ~ '^sub_[A-Za-z0-9]+$'),
  current_period_end     timestamptz,
  updated_at             timestamptz not null default now()
);

alter table public.creator_plans enable row level security;
revoke all on public.creator_plans from anon;
create policy "users read their plan" on public.creator_plans
  for select to authenticated using ((select auth.uid()) = user_id);
-- No client writes: the Stripe webhook (secret key) keeps this table current.

create or replace function public.is_pro(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.creator_plans
    where user_id = p_user_id and plan = 'pro' and status in ('active','trialing')
  );
$$;

-- Basis points: 1000 = 10% standard, 500 = 5% for Creator Pro.
create or replace function public.platform_fee_bps(p_user_id uuid)
returns integer
language sql
stable
security definer
set search_path = ''
as $$
  select case when public.is_pro(p_user_id) then 500 else 1000 end;
$$;

revoke all on function public.is_pro(uuid), public.platform_fee_bps(uuid) from public;
grant execute on function public.is_pro(uuid), public.platform_fee_bps(uuid) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Payout accounts (Stripe Connect Express)
-- ---------------------------------------------------------------------------

create table public.payout_accounts (
  user_id           uuid primary key references public.profiles (id) on delete cascade,
  stripe_account_id text not null unique check (stripe_account_id ~ '^acct_[A-Za-z0-9]+$'),
  charges_enabled   boolean not null default false,
  payouts_enabled   boolean not null default false,
  details_submitted boolean not null default false,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now()
);

alter table public.payout_accounts enable row level security;
revoke all on public.payout_accounts from anon;
create policy "users read their payout account" on public.payout_accounts
  for select to authenticated using ((select auth.uid()) = user_id);

create or replace function public.can_receive_payments(p_user_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select coalesce((select charges_enabled from public.payout_accounts where user_id = p_user_id), false);
$$;

revoke all on function public.can_receive_payments(uuid) from public;
grant execute on function public.can_receive_payments(uuid) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- Hosted pack files (private bucket; downloads go through the server)
-- ---------------------------------------------------------------------------

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('pack-files', 'pack-files', false, 52428800, array['audio/wav','audio/x-wav'])
on conflict (id) do update
  set public = excluded.public,
      file_size_limit = excluded.file_size_limit,
      allowed_mime_types = excluded.allowed_mime_types;

create table public.pack_files (
  id                uuid primary key default gen_random_uuid(),
  pack_id           uuid not null references public.packs (id) on delete cascade,
  creator_id        uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  storage_path      text not null unique check (char_length(storage_path) between 1 and 500),
  original_name     text not null check (char_length(original_name) between 1 and 200),
  display_name      text not null check (char_length(btrim(display_name)) between 1 and 80),
  folder            text not null default '' check (folder ~ '^([A-Za-z0-9][A-Za-z0-9 _-]{0,39})?$'),
  ucs_cat_id        text check (ucs_cat_id is null or ucs_cat_id ~ '^[A-Z][A-Za-z]{1,15}$'),
  file_size_bytes   bigint not null check (file_size_bytes between 1 and 52428800),
  duration_seconds  numeric(10, 3) not null check (duration_seconds > 0 and duration_seconds <= 3600),
  sample_rate_hz    integer not null check (sample_rate_hz between 8000 and 192000),
  bit_depth         integer not null check (bit_depth in (8, 16, 24, 32)),
  channels          smallint not null check (channels between 1 and 8),
  loopable          boolean not null default false,
  loop_start_sample bigint check (loop_start_sample is null or loop_start_sample >= 0),
  loop_end_sample   bigint,
  sort_order        integer not null default 0 check (sort_order between 0 and 999),
  created_at        timestamptz not null default now(),
  constraint pack_files_loop_order
    check (loop_start_sample is null or loop_end_sample is null or loop_end_sample > loop_start_sample)
);

create index pack_files_pack_idx on public.pack_files (pack_id, sort_order);

-- Owner + path + quota rules. File facts (size, duration, format, loop points
-- read from the WAV header by the server) cannot change after insert.
create or replace function public.check_pack_file()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid       uuid := auth.uid();
  n_files   int;
  n_bytes   bigint;
  max_bytes bigint;
begin
  if tg_op = 'UPDATE' then
    new.id := old.id;
    new.pack_id := old.pack_id;
    new.creator_id := old.creator_id;
    new.storage_path := old.storage_path;
    new.original_name := old.original_name;
    new.file_size_bytes := old.file_size_bytes;
    new.duration_seconds := old.duration_seconds;
    new.sample_rate_hz := old.sample_rate_hz;
    new.bit_depth := old.bit_depth;
    new.channels := old.channels;
    new.loop_start_sample := old.loop_start_sample;
    new.loop_end_sample := old.loop_end_sample;
    new.created_at := old.created_at;
    return new;
  end if;

  if uid is not null then
    new.creator_id := uid;
    new.created_at := now();
  end if;
  if not exists (select 1 from public.packs where id = new.pack_id and creator_id = new.creator_id) then
    raise exception 'You can only add files to your own packs' using errcode = '42501';
  end if;
  if new.storage_path not like new.creator_id::text || '/' || new.pack_id::text || '/%' then
    raise exception 'Pack files must be in your own pack folder' using errcode = '42501';
  end if;

  select count(*), coalesce(sum(file_size_bytes), 0) into n_files, n_bytes
  from public.pack_files where pack_id = new.pack_id;
  max_bytes := case when public.is_pro(new.creator_id) then 2147483648 else 524288000 end;
  if n_files >= 200 then
    raise exception 'Limit: at most 200 files per pack' using errcode = 'P0001';
  end if;
  if n_bytes + new.file_size_bytes > max_bytes then
    raise exception 'Limit: pack storage is full (% MB)', max_bytes / 1048576 using errcode = 'P0001';
  end if;
  return new;
end;
$$;

create trigger pack_files_check
  before insert or update on public.pack_files
  for each row execute function public.check_pack_file();

alter table public.pack_files enable row level security;

-- File facts follow pack visibility (the bucket itself is private).
create policy "file facts follow pack visibility" on public.pack_files
  for select using (exists (select 1 from public.packs p where p.id = pack_id));
create policy "pack owners add files" on public.pack_files
  for insert to authenticated with check (public.owns_pack(pack_id));
create policy "pack owners edit files" on public.pack_files
  for update to authenticated using (public.owns_pack(pack_id)) with check (public.owns_pack(pack_id));
create policy "pack owners remove files" on public.pack_files
  for delete to authenticated using (public.owns_pack(pack_id));

-- Upload quota: pack files get their own budget (300/hour); everything else stays at 40/hour.
do $$
declare c record;
begin
  for c in
    select conname from pg_constraint
    where conrelid = 'public.upload_log'::regclass and contype = 'c' and pg_get_constraintdef(oid) like '%challenge-audio%'
  loop
    execute format('alter table public.upload_log drop constraint %I', c.conname);
  end loop;
end $$;

alter table public.upload_log
  add constraint upload_log_bucket_check
    check (bucket in ('project-artwork','project-audio','challenge-audio','pack-files'));

drop policy if exists "users log their own uploads" on public.upload_log;
create policy "users log their own uploads" on public.upload_log
  for insert to authenticated
  with check (
    (select auth.uid()) = user_id
    and (
      (bucket in ('project-artwork','project-audio','pack-files') and path like (select auth.uid())::text || '/%')
      or (bucket = 'challenge-audio' and split_part(path, '/', 2) = (select auth.uid())::text)
    )
  );

create or replace function public.enforce_upload_quota()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  is_pack boolean := new.bucket = 'pack-files';
  max_n   int := case when new.bucket = 'pack-files' then 300 else 40 end;
  recent  int;
begin
  if auth.uid() is null then
    return new;
  end if;
  select count(*) into recent from public.upload_log
  where user_id = new.user_id
    and created_at > now() - interval '1 hour'
    and (bucket = 'pack-files') = is_pack;
  if recent >= max_n then
    raise exception 'Rate limit: at most % uploads per hour', max_n using errcode = 'P0001';
  end if;
  return new;
end;
$$;

drop trigger if exists upload_log_rate_limit on public.upload_log;
create trigger upload_log_rate_limit
  before insert on public.upload_log
  for each row execute function public.enforce_upload_quota();

-- ---------------------------------------------------------------------------
-- Scout Desk: commissions
-- ---------------------------------------------------------------------------

create table public.commissions (
  id                uuid primary key default gen_random_uuid(),
  studio_id         uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  creator_id        uuid not null references public.profiles (id) on delete cascade,
  source_pack_id    uuid references public.packs (id) on delete set null,
  title             text not null check (char_length(btrim(title)) between 3 and 120),
  brief             text not null check (char_length(btrim(brief)) between 20 and 6000),
  studio_name       text check (studio_name is null or char_length(studio_name) between 1 and 80),
  project_url       text check (project_url is null or (project_url ~* '^https://[^[:space:]]+$' and char_length(project_url) <= 500)),
  budget_min_cents  integer check (budget_min_cents is null or budget_min_cents between 0 and 5000000),
  budget_max_cents  integer check (budget_max_cents is null or budget_max_cents between 0 and 5000000),
  deadline          date,
  status            text not null default 'requested'
                      check (status in ('requested','quoted','active','delivered','completed','declined','cancelled')),
  quote_cents       integer check (quote_cents is null or quote_cents = 0 or quote_cents between 100 and 5000000),
  quote_note        text not null default '' check (char_length(quote_note) <= 2000),
  quote_due         date,
  payment_mode      text check (payment_mode is null or payment_mode in ('auxdrop','direct')),
  paid_at           timestamptz,
  delivery_note     text not null default '' check (char_length(delivery_note) <= 4000),
  delivery_url      text check (delivery_url is null or (delivery_url ~* '^https://[^[:space:]]+$' and char_length(delivery_url) <= 500)),
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  constraint commissions_not_to_self check (studio_id <> creator_id),
  constraint commissions_budget_order
    check (budget_min_cents is null or budget_max_cents is null or budget_max_cents >= budget_min_cents),
  constraint commissions_quote_complete
    check (status in ('requested','declined','cancelled') or (quote_cents is not null and payment_mode is not null))
);

create index commissions_creator_idx on public.commissions (creator_id, updated_at desc);
create index commissions_studio_idx on public.commissions (studio_id, updated_at desc);

-- New requests: the caller is the studio, the creator is open to work (or the
-- request is about one of their packs), not blocked, and limits hold:
-- 5 requests per studio per 24 hours, 2 per studio + creator per 24 hours.
create or replace function public.check_commission()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  r   public.profiles;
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
  if (select count(*) from public.commissions where studio_id = uid and created_at > now() - interval '24 hours') >= 5 then
    raise exception 'Rate limit: at most 5 commission requests per day' using errcode = 'P0001';
  end if;
  if (select count(*) from public.commissions
      where studio_id = uid and creator_id = new.creator_id and created_at > now() - interval '24 hours') >= 2 then
    raise exception 'Rate limit: at most 2 commission requests to the same creator per day' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

create trigger commissions_check
  before insert on public.commissions
  for each row execute function public.check_commission();

alter table public.commissions enable row level security;
revoke all on public.commissions from anon;

create policy "parties read commissions" on public.commissions
  for select to authenticated
  using ((select auth.uid()) in (studio_id, creator_id) or (select public.is_admin()));
create policy "signed-in users request commissions" on public.commissions
  for insert to authenticated with check ((select auth.uid()) = studio_id);
-- No update/delete policies: status changes go through commission_action().

-- One step in the commission flow, by the party allowed to take it.
create or replace function public.commission_action(p_id uuid, p_action text, p jsonb default '{}'::jsonb)
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  c   public.commissions;
  q   int;
  mode text;
  url text;
begin
  if uid is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  select * into c from public.commissions where id = p_id for update;
  if c.id is null or uid not in (c.studio_id, c.creator_id) then
    raise exception 'Commission not found' using errcode = 'P0002';
  end if;

  if p_action = 'quote' then
    if uid <> c.creator_id or c.status not in ('requested','quoted') then
      raise exception 'Only the creator can quote an open request' using errcode = '42501';
    end if;
    q := (p ->> 'quote_cents')::int;
    mode := p ->> 'payment_mode';
    if q is null or mode not in ('auxdrop','direct') then
      raise exception 'Add a price and how you want to be paid' using errcode = '23514';
    end if;
    if mode = 'auxdrop' and (q < 100 or not public.can_receive_payments(uid)) then
      raise exception 'Connect payouts before taking payment on AUXDROP' using errcode = '42501';
    end if;
    update public.commissions set
      status = 'quoted',
      quote_cents = q,
      payment_mode = mode,
      quote_note = left(coalesce(p ->> 'quote_note', ''), 2000),
      quote_due = nullif(p ->> 'quote_due', '')::date,
      updated_at = now()
    where id = p_id;
  elsif p_action = 'decline' then
    if uid <> c.creator_id or c.status not in ('requested','quoted') then
      raise exception 'Only the creator can decline an open request' using errcode = '42501';
    end if;
    update public.commissions set status = 'declined', updated_at = now() where id = p_id;
  elsif p_action = 'cancel' then
    if uid <> c.studio_id or c.status not in ('requested','quoted') then
      raise exception 'Only the studio can cancel before work starts' using errcode = '42501';
    end if;
    update public.commissions set status = 'cancelled', updated_at = now() where id = p_id;
  elsif p_action = 'accept' then
    if uid <> c.studio_id or c.status <> 'quoted' then
      raise exception 'Only the studio can accept a quote' using errcode = '42501';
    end if;
    if c.payment_mode = 'auxdrop' and c.quote_cents > 0 then
      raise exception 'Pay through checkout to accept this quote' using errcode = '42501';
    end if;
    update public.commissions set status = 'active', updated_at = now() where id = p_id;
  elsif p_action = 'deliver' then
    if uid <> c.creator_id or c.status <> 'active' then
      raise exception 'Only the creator can deliver active work' using errcode = '42501';
    end if;
    url := nullif(btrim(coalesce(p ->> 'delivery_url', '')), '');
    update public.commissions set
      status = 'delivered',
      delivery_note = left(coalesce(p ->> 'delivery_note', ''), 4000),
      delivery_url = url,
      updated_at = now()
    where id = p_id;
  elsif p_action = 'request_changes' then
    if uid <> c.studio_id or c.status <> 'delivered' then
      raise exception 'Only the studio can ask for changes to a delivery' using errcode = '42501';
    end if;
    update public.commissions set status = 'active', updated_at = now() where id = p_id;
  elsif p_action = 'complete' then
    if uid <> c.studio_id or c.status <> 'delivered' then
      raise exception 'Only the studio can complete a delivered commission' using errcode = '42501';
    end if;
    update public.commissions set status = 'completed', updated_at = now() where id = p_id;
  else
    raise exception 'Unknown action %', p_action using errcode = '22023';
  end if;

  select * into c from public.commissions where id = p_id;
  return jsonb_build_object('id', c.id, 'status', c.status);
end;
$$;

revoke all on function public.commission_action(uuid, text, jsonb) from public, anon;
grant execute on function public.commission_action(uuid, text, jsonb) to authenticated;

create table public.commission_messages (
  id            uuid primary key default gen_random_uuid(),
  commission_id uuid not null references public.commissions (id) on delete cascade,
  author_id     uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  body          text not null check (char_length(btrim(body)) between 1 and 4000),
  created_at    timestamptz not null default now()
);

create index commission_messages_idx on public.commission_messages (commission_id, created_at);

create or replace function public.check_commission_message()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
begin
  if uid is null then
    return new;
  end if;
  new.author_id := uid;
  new.created_at := now();
  if not exists (
    select 1 from public.commissions
    where id = new.commission_id and uid in (studio_id, creator_id) and status not in ('declined','cancelled')
  ) then
    raise exception 'Commission not found' using errcode = 'P0002';
  end if;
  if (select count(*) from public.commission_messages where author_id = uid and created_at > now() - interval '1 hour') >= 60 then
    raise exception 'Rate limit: at most 60 messages per hour' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

create trigger commission_messages_check
  before insert on public.commission_messages
  for each row execute function public.check_commission_message();

alter table public.commission_messages enable row level security;
revoke all on public.commission_messages from anon;

create policy "parties read messages" on public.commission_messages
  for select to authenticated
  using (exists (select 1 from public.commissions c where c.id = commission_id));
create policy "parties write messages" on public.commission_messages
  for insert to authenticated with check ((select auth.uid()) = author_id);

-- ---------------------------------------------------------------------------
-- Orders (pack purchases + commission payments). Server-written only.
-- ---------------------------------------------------------------------------

create table public.orders (
  id                         uuid primary key default gen_random_uuid(),
  kind                       text not null check (kind in ('pack','commission')),
  buyer_id                   uuid references public.profiles (id) on delete set null,
  creator_id                 uuid references public.profiles (id) on delete set null,
  pack_id                    uuid references public.packs (id) on delete set null,
  commission_id              uuid references public.commissions (id) on delete set null,
  title                      text not null check (char_length(title) between 1 and 200),
  amount_cents               integer not null check (amount_cents between 0 and 5000000),
  currency                   text not null default 'usd' check (currency = 'usd'),
  fee_bps                    integer not null check (fee_bps between 0 and 3000),
  platform_fee_cents         integer not null check (platform_fee_cents >= 0),
  creator_payout_cents       integer not null check (creator_payout_cents >= 0),
  status                     text not null default 'pending'
                               check (status in ('pending','paid','refunded','failed','expired')),
  stripe_checkout_session_id text unique,
  stripe_payment_intent_id   text unique,
  license_key                text not null unique default replace(gen_random_uuid()::text, '-', ''),
  created_at                 timestamptz not null default now(),
  paid_at                    timestamptz,
  updated_at                 timestamptz not null default now(),
  constraint orders_split_adds_up check (platform_fee_cents + creator_payout_cents = amount_cents)
);

create index orders_buyer_idx on public.orders (buyer_id, created_at desc);
create index orders_creator_idx on public.orders (creator_id, created_at desc);
create unique index orders_one_paid_pack on public.orders (buyer_id, pack_id) where kind = 'pack' and status = 'paid';

alter table public.orders enable row level security;
revoke all on public.orders from anon;
create policy "buyers and sellers read orders" on public.orders
  for select to authenticated
  using ((select auth.uid()) in (buyer_id, creator_id) or (select public.is_admin()));
-- No client insert/update/delete policies.

create or replace function public.owns_pack_purchase(p_pack_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (
    select 1 from public.orders
    where pack_id = p_pack_id and buyer_id = (select auth.uid()) and kind = 'pack' and status = 'paid'
  );
$$;

revoke all on function public.owns_pack_purchase(uuid) from public, anon;
grant execute on function public.owns_pack_purchase(uuid) to authenticated;

-- Public sale facts for a pack page (no file paths).
create or replace function public.pack_sale(p_pack_id uuid)
returns table (price_cents integer, currency text, file_count integer, total_bytes bigint, loop_count integer, seller_ready boolean, fee_bps integer)
language sql
stable
security definer
set search_path = ''
as $$
  select k.price_cents, k.currency,
         (select count(*)::int from public.pack_files f where f.pack_id = k.id),
         (select coalesce(sum(f.file_size_bytes), 0)::bigint from public.pack_files f where f.pack_id = k.id),
         (select count(*)::int from public.pack_files f where f.pack_id = k.id and f.loopable),
         public.can_receive_payments(k.creator_id),
         public.platform_fee_bps(k.creator_id)
  from public.packs k
  where k.id = p_pack_id
    and ((k.is_published and k.hidden_at is null and not public.is_profile_hidden(k.creator_id))
         or k.creator_id = (select auth.uid()));
$$;

revoke all on function public.pack_sale(uuid) from public;
grant execute on function public.pack_sale(uuid) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- export_my_data() v4: adds pack files, orders, commissions, payouts, plan
-- ---------------------------------------------------------------------------

create or replace function public.export_my_data()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'format_version', 4,
    'exported_at', now(),
    'account', (select jsonb_build_object('id', u.id, 'email', u.email, 'created_at', u.created_at)
                from auth.users u where u.id = auth.uid()),
    'profile', (select to_jsonb(p) from public.profiles p where p.id = auth.uid()),
    'plan', (select to_jsonb(cp) - 'stripe_customer_id' - 'stripe_subscription_id' from public.creator_plans cp where cp.user_id = auth.uid()),
    'payout_account', (select jsonb_build_object('connected', true, 'charges_enabled', pa.charges_enabled, 'payouts_enabled', pa.payouts_enabled)
                       from public.payout_accounts pa where pa.user_id = auth.uid()),
    'projects', coalesce((
      select jsonb_agg(to_jsonb(pr) || jsonb_build_object(
        'audio',   (select coalesce(jsonb_agg(to_jsonb(a)), '[]') from public.audio_media a where a.project_id = pr.id),
        'credits', (select coalesce(jsonb_agg(to_jsonb(c) order by c.sort_order), '[]') from public.project_credits c where c.project_id = pr.id)
      ) order by pr.created_at)
      from public.projects pr where pr.creator_id = auth.uid()
    ), '[]'),
    'packs', coalesce((
      select jsonb_agg(to_jsonb(k) || jsonb_build_object(
        'items',  (select coalesce(jsonb_agg(to_jsonb(i) order by i.sort_order), '[]') from public.pack_items i where i.pack_id = k.id),
        'labels', (select coalesce(jsonb_agg(to_jsonb(d)), '[]') from public.pack_deliverables d where d.pack_id = k.id),
        'files',  (select coalesce(jsonb_agg(to_jsonb(f) order by f.sort_order), '[]') from public.pack_files f where f.pack_id = k.id)
      ) order by k.created_at)
      from public.packs k where k.creator_id = auth.uid()
    ), '[]'),
    'purchases', coalesce((
      select jsonb_agg(to_jsonb(o) order by o.created_at) from public.orders o where o.buyer_id = auth.uid()
    ), '[]'),
    'sales', coalesce((
      select jsonb_agg(to_jsonb(o) - 'license_key' order by o.created_at) from public.orders o where o.creator_id = auth.uid()
    ), '[]'),
    'commissions', coalesce((
      select jsonb_agg(to_jsonb(c) || jsonb_build_object(
        'messages', (select coalesce(jsonb_agg(to_jsonb(m) order by m.created_at), '[]') from public.commission_messages m where m.commission_id = c.id)
      ) order by c.created_at)
      from public.commissions c where auth.uid() in (c.studio_id, c.creator_id)
    ), '[]'),
    'credited_on', coalesce((
      select jsonb_agg(to_jsonb(c)) from public.project_credits c where c.credited_profile_id = auth.uid()
    ), '[]'),
    'challenge_submissions', coalesce((
      select jsonb_agg(to_jsonb(s)) from public.challenge_submissions s where s.creator_id = auth.uid()
    ), '[]'),
    'inquiries_sent', coalesce((
      select jsonb_agg(to_jsonb(i) order by i.created_at) from public.inquiries i where i.sender_id = auth.uid()
    ), '[]'),
    'inquiries_received', coalesce((
      select jsonb_agg(to_jsonb(i) order by i.created_at) from public.inquiries i where i.recipient_id = auth.uid()
    ), '[]'),
    'inquiry_blocks', coalesce((
      select jsonb_agg(to_jsonb(b)) from public.inquiry_blocks b where b.blocker_id = auth.uid()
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
