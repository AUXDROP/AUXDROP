-- =============================================================================
-- Stage 3 + 4: pack listings, creator-tested engine labels, studio inquiries.
--   * packs: a listing that groups 1-12 of the creator's own published
--     projects as previews, with license, plain format facts, and a link to
--     the creator's own store (AUXDROP hosts previews only; no payments).
--   * pack_deliverables: one row per engine/middleware target. A label only
--     exists with a version, a tested date, and the creator's attestation
--     (all NOT NULL / CHECK), so AUXDROP never shows an untested claim.
--   * inquiries + inquiry_blocks: signed-in studios contact creators who are
--     open to work (or about one of their packs). Email goes out from the app
--     (Resend); the row is the record and the in-app inbox.
--   * moderation: 'pack' report target, 'misleading_compatibility' reason,
--     hide/unhide packs, admins can remove an engine label (logged).
--   * search_catalog() also returns packs; export_my_data() v3.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- Packs
-- ---------------------------------------------------------------------------

create table public.packs (
  id               uuid primary key default gen_random_uuid(),
  creator_id       uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  slug             text not null unique check (slug ~ '^[a-z0-9]+(-[a-z0-9]+)*$' and char_length(slug) <= 100),
  title            text not null check (char_length(title) between 1 and 100),
  summary          text not null default '' check (char_length(summary) <= 200),
  description      text not null default '' check (char_length(description) <= 4000),
  category         text not null
                     check (category in ('sfx','ui_audio','ambience','foley','game_music','adaptive_music','implementation')),
  cover_image_path text not null check (char_length(cover_image_path) between 1 and 500),
  store_url        text not null check (store_url ~* '^https://[^[:space:]]+$' and char_length(store_url) <= 500),
  price_label      text check (price_label is null or char_length(price_label) between 1 and 40),
  license_type     text not null
                     check (license_type in ('royalty_free_unlimited','royalty_free_single_title','custom')),
  license_notes    text not null default '' check (char_length(license_notes) <= 1000),
  rights_confirmed boolean not null check (rights_confirmed),
  ai_disclosure    text not null check (ai_disclosure in ('Human-Performed','AI-Assisted','AI-Generated')),
  file_count       integer check (file_count is null or file_count between 1 and 10000),
  file_formats     text[] not null default '{}'
                     check (file_formats <@ array['wav','flac','ogg','mp3','aiff']::text[]),
  sample_rate_hz   integer check (sample_rate_hz is null or sample_rate_hz in (22050, 32000, 44100, 48000, 88200, 96000, 192000)),
  bit_depth        integer check (bit_depth is null or bit_depth in (16, 24, 32)),
  loopable         boolean,
  ucs_named        boolean not null default false,
  is_published     boolean not null default true,
  hidden_at        timestamptz,
  hidden_by        uuid references public.profiles (id) on delete set null,
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  constraint packs_custom_license_needs_terms
    check (license_type <> 'custom' or char_length(btrim(license_notes)) >= 10)
);

create index packs_creator_idx on public.packs (creator_id);
create index packs_latest_idx on public.packs (created_at desc) where is_published;
create index packs_category_idx on public.packs (category) where is_published;

-- Clients cannot move a pack to another creator, backdate it, or point its
-- cover outside their own folder (covers are one of their projects' covers).
create or replace function public.protect_pack_columns()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if auth.uid() is not null then
    if tg_op = 'INSERT' then
      new.creator_id := auth.uid();
      new.created_at := now();
    else
      new.creator_id := old.creator_id;
      new.created_at := old.created_at;
    end if;
    if new.cover_image_path not like new.creator_id::text || '/%' and new.cover_image_path not like '/seed/%' then
      raise exception 'Pack cover must be one of your own images' using errcode = '42501';
    end if;
  end if;
  new.updated_at := now();
  return new;
end;
$$;

-- Named so it sorts before packs_rate_limit (triggers fire alphabetically).
create trigger packs_protect_columns
  before insert or update on public.packs
  for each row execute function public.protect_pack_columns();
create trigger packs_protect_moderation
  before insert or update on public.packs
  for each row execute function public.protect_moderation_columns();
create trigger packs_rate_limit
  before insert on public.packs
  for each row execute function public.enforce_hourly_limit('creator_id', '10');

create or replace function public.owns_pack(p_pack_id uuid)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select exists (select 1 from public.packs where id = p_pack_id and creator_id = (select auth.uid()));
$$;

revoke all on function public.owns_pack(uuid) from public;
grant execute on function public.owns_pack(uuid) to authenticated;

alter table public.packs enable row level security;

create policy "published packs are public" on public.packs
  for select using (
    (is_published and hidden_at is null and not public.is_profile_hidden(creator_id))
    or (select auth.uid()) = creator_id
    or (select public.is_admin())
  );
create policy "owners insert packs" on public.packs
  for insert to authenticated with check ((select auth.uid()) = creator_id);
create policy "owners update packs" on public.packs
  for update to authenticated
  using ((select auth.uid()) = creator_id) with check ((select auth.uid()) = creator_id);
create policy "owners delete packs" on public.packs
  for delete to authenticated using ((select auth.uid()) = creator_id);

-- ---------------------------------------------------------------------------
-- Pack items: previews are the creator's own published projects, so packs
-- reuse the project player, specs sheet, and stem mixer.
-- ---------------------------------------------------------------------------

create table public.pack_items (
  pack_id    uuid not null references public.packs (id) on delete cascade,
  project_id uuid not null references public.projects (id) on delete cascade,
  sort_order smallint not null check (sort_order between 0 and 11),
  primary key (pack_id, project_id),
  unique (pack_id, sort_order)
);

create index pack_items_project_idx on public.pack_items (project_id);

create or replace function public.check_pack_item()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  if not exists (
    select 1 from public.projects pr
    join public.packs pk on pk.id = new.pack_id
    where pr.id = new.project_id and pr.creator_id = pk.creator_id and pr.is_published
  ) then
    raise exception 'Pack previews must be your own published projects' using errcode = '42501';
  end if;
  return new;
end;
$$;

create trigger pack_items_check
  before insert or update on public.pack_items
  for each row execute function public.check_pack_item();

alter table public.pack_items enable row level security;

-- The subquery runs under the packs policy, so items follow pack visibility.
create policy "items follow pack visibility" on public.pack_items
  for select using (exists (select 1 from public.packs p where p.id = pack_id));
create policy "pack owners manage items" on public.pack_items
  for all to authenticated
  using (public.owns_pack(pack_id)) with check (public.owns_pack(pack_id));

-- ---------------------------------------------------------------------------
-- Creator-tested engine / middleware labels
-- ---------------------------------------------------------------------------

create table public.pack_deliverables (
  id             uuid primary key default gen_random_uuid(),
  pack_id        uuid not null references public.packs (id) on delete cascade,
  target         text not null check (target in ('unity','unreal','godot','fmod','wwise')),
  engine_version text not null check (char_length(btrim(engine_version)) between 1 and 40),
  includes       text not null default '' check (char_length(includes) <= 200),
  tested_on      date not null check (tested_on >= date '2000-01-01'),
  attested       boolean not null check (attested),
  created_at     timestamptz not null default now(),
  unique (pack_id, target)
);

create or replace function public.check_pack_deliverable()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if new.tested_on > current_date + 1 then
    raise exception 'Tested date cannot be in the future' using errcode = '23514';
  end if;
  return new;
end;
$$;

create trigger pack_deliverables_check
  before insert or update on public.pack_deliverables
  for each row execute function public.check_pack_deliverable();

alter table public.pack_deliverables enable row level security;

create policy "labels follow pack visibility" on public.pack_deliverables
  for select using (exists (select 1 from public.packs p where p.id = pack_id));
create policy "pack owners manage labels" on public.pack_deliverables
  for all to authenticated
  using (public.owns_pack(pack_id)) with check (public.owns_pack(pack_id));

-- ---------------------------------------------------------------------------
-- save_pack(): create or update a pack with its previews and labels in one
-- transaction, as the caller (RLS + triggers apply).
-- ---------------------------------------------------------------------------

create or replace function public.save_pack(p jsonb)
returns jsonb
language plpgsql
security invoker
set search_path = ''
as $$
declare
  uid      uuid := auth.uid();
  v_id     uuid := (p ->> 'id')::uuid;
  existing boolean;
  out_slug text;
  item     jsonb;
  d        jsonb;
  n_items  int := jsonb_array_length(coalesce(p -> 'items', '[]'::jsonb));
  i        int := 0;
begin
  if uid is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  if n_items < 1 or n_items > 12 then
    raise exception 'A pack needs 1 to 12 preview projects' using errcode = '23514';
  end if;

  select true into existing from public.packs where id = v_id;
  if existing then
    update public.packs set
      title = p ->> 'title',
      summary = coalesce(p ->> 'summary', ''),
      description = coalesce(p ->> 'description', ''),
      category = p ->> 'category',
      cover_image_path = p ->> 'cover_image_path',
      store_url = p ->> 'store_url',
      price_label = nullif(p ->> 'price_label', ''),
      license_type = p ->> 'license_type',
      license_notes = coalesce(p ->> 'license_notes', ''),
      rights_confirmed = (p ->> 'rights_confirmed')::boolean,
      ai_disclosure = p ->> 'ai_disclosure',
      file_count = (p ->> 'file_count')::int,
      file_formats = coalesce(array(select jsonb_array_elements_text(coalesce(p -> 'file_formats', '[]'::jsonb))), '{}'),
      sample_rate_hz = (p ->> 'sample_rate_hz')::int,
      bit_depth = (p ->> 'bit_depth')::int,
      loopable = (p ->> 'loopable')::boolean,
      ucs_named = coalesce((p ->> 'ucs_named')::boolean, false)
    where id = v_id and creator_id = uid
    returning slug into out_slug;
    if out_slug is null then
      raise exception 'You can only edit your own packs' using errcode = '42501';
    end if;
    delete from public.pack_items where pack_items.pack_id = v_id;
    delete from public.pack_deliverables where pack_deliverables.pack_id = v_id;
  else
    insert into public.packs (
      id, creator_id, slug, title, summary, description, category, cover_image_path, store_url, price_label,
      license_type, license_notes, rights_confirmed, ai_disclosure, file_count, file_formats,
      sample_rate_hz, bit_depth, loopable, ucs_named
    ) values (
      coalesce(v_id, gen_random_uuid()),
      uid,
      p ->> 'slug',
      p ->> 'title',
      coalesce(p ->> 'summary', ''),
      coalesce(p ->> 'description', ''),
      p ->> 'category',
      p ->> 'cover_image_path',
      p ->> 'store_url',
      nullif(p ->> 'price_label', ''),
      p ->> 'license_type',
      coalesce(p ->> 'license_notes', ''),
      (p ->> 'rights_confirmed')::boolean,
      p ->> 'ai_disclosure',
      (p ->> 'file_count')::int,
      coalesce(array(select jsonb_array_elements_text(coalesce(p -> 'file_formats', '[]'::jsonb))), '{}'),
      (p ->> 'sample_rate_hz')::int,
      (p ->> 'bit_depth')::int,
      (p ->> 'loopable')::boolean,
      coalesce((p ->> 'ucs_named')::boolean, false)
    )
    returning id, slug into v_id, out_slug;
  end if;

  for item in select value from jsonb_array_elements(p -> 'items') loop
    insert into public.pack_items (pack_id, project_id, sort_order)
    values (v_id, (item #>> '{}')::uuid, i);
    i := i + 1;
  end loop;

  for d in select value from jsonb_array_elements(coalesce(p -> 'deliverables', '[]'::jsonb)) loop
    insert into public.pack_deliverables (pack_id, target, engine_version, includes, tested_on, attested)
    values (
      v_id,
      d ->> 'target',
      btrim(d ->> 'engine_version'),
      coalesce(d ->> 'includes', ''),
      (d ->> 'tested_on')::date,
      (d ->> 'attested')::boolean
    );
  end loop;

  return jsonb_build_object('id', v_id, 'slug', out_slug);
end;
$$;

revoke all on function public.save_pack(jsonb) from public, anon;
grant execute on function public.save_pack(jsonb) to authenticated;

-- ---------------------------------------------------------------------------
-- Inquiries (Stage 4): contact only. No contracts, escrow, or fees.
-- ---------------------------------------------------------------------------

create table public.inquiries (
  id           uuid primary key default gen_random_uuid(),
  sender_id    uuid not null default auth.uid() references public.profiles (id) on delete cascade,
  recipient_id uuid not null references public.profiles (id) on delete cascade,
  pack_id      uuid references public.packs (id) on delete set null,
  kind         text not null check (kind in ('commission','license','question')),
  studio_name  text check (studio_name is null or char_length(studio_name) between 1 and 80),
  project_url  text check (project_url is null or (project_url ~* '^https://[^[:space:]]+$' and char_length(project_url) <= 500)),
  subject      text not null check (char_length(subject) between 3 and 120),
  message      text not null check (char_length(message) between 20 and 4000),
  reply_email  text not null check (char_length(reply_email) between 3 and 320),
  email_status text not null default 'pending' check (email_status in ('pending','sent','failed','not_configured')),
  read_at      timestamptz,
  created_at   timestamptz not null default now(),
  constraint inquiries_not_to_self check (sender_id <> recipient_id)
);

create index inquiries_recipient_idx on public.inquiries (recipient_id, created_at desc);
create index inquiries_sender_idx on public.inquiries (sender_id, created_at desc);

create table public.inquiry_blocks (
  blocker_id uuid not null references public.profiles (id) on delete cascade,
  blocked_id uuid not null references public.profiles (id) on delete cascade,
  created_at timestamptz not null default now(),
  primary key (blocker_id, blocked_id),
  constraint inquiry_blocks_not_self check (blocker_id <> blocked_id)
);

-- On insert by a client: sender is the caller, the reply address is the
-- caller's account email (cannot be spoofed), the recipient is open to work
-- (or owns the pack asked about), has not blocked the sender, and the limits
-- hold: 10 inquiries per sender per 24 hours, 2 per recipient per 24 hours.
create or replace function public.check_inquiry()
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
  if (select count(*) from public.inquiries where sender_id = uid and created_at > now() - interval '24 hours') >= 10 then
    raise exception 'Rate limit: at most 10 inquiries per day' using errcode = 'P0001';
  end if;
  if (select count(*) from public.inquiries
      where sender_id = uid and recipient_id = new.recipient_id and created_at > now() - interval '24 hours') >= 2 then
    raise exception 'Rate limit: at most 2 inquiries to the same creator per day' using errcode = 'P0001';
  end if;
  return new;
end;
$$;

create trigger inquiries_check
  before insert on public.inquiries
  for each row execute function public.check_inquiry();

-- Recipients can only mark an inquiry read; nothing else changes after send.
create or replace function public.protect_inquiry_columns()
returns trigger
language plpgsql
set search_path = ''
as $$
declare
  rd timestamptz := new.read_at;
begin
  if auth.uid() is not null then
    new := old;
    new.read_at := rd;
  end if;
  return new;
end;
$$;

create trigger inquiries_protect_columns
  before update on public.inquiries
  for each row execute function public.protect_inquiry_columns();

alter table public.inquiries enable row level security;
alter table public.inquiry_blocks enable row level security;
-- Signed-out visitors have no business with inquiries at all.
revoke all on public.inquiries, public.inquiry_blocks from anon;

create policy "senders and recipients read inquiries" on public.inquiries
  for select to authenticated
  using ((select auth.uid()) in (sender_id, recipient_id));
create policy "signed-in users send inquiries" on public.inquiries
  for insert to authenticated with check ((select auth.uid()) = sender_id);
create policy "recipients mark inquiries read" on public.inquiries
  for update to authenticated
  using ((select auth.uid()) = recipient_id) with check ((select auth.uid()) = recipient_id);
create policy "recipients delete inquiries" on public.inquiries
  for delete to authenticated using ((select auth.uid()) = recipient_id);

create policy "users see their blocks" on public.inquiry_blocks
  for select to authenticated using ((select auth.uid()) = blocker_id);
create policy "users block senders" on public.inquiry_blocks
  for insert to authenticated with check ((select auth.uid()) = blocker_id);
create policy "users unblock senders" on public.inquiry_blocks
  for delete to authenticated using ((select auth.uid()) = blocker_id);

-- ---------------------------------------------------------------------------
-- Moderation: packs as report targets, a compatibility reason, label removal
-- ---------------------------------------------------------------------------

do $$
declare c record;
begin
  for c in
    select conrelid::regclass as tbl, conname from pg_constraint
    where contype = 'c'
      and ((conrelid = 'public.moderation_reports'::regclass
            and (pg_get_constraintdef(oid) like '%challenge_submission%' or pg_get_constraintdef(oid) like '%misleading_ai%'))
        or (conrelid = 'public.moderation_actions'::regclass
            and (pg_get_constraintdef(oid) like '%challenge_submission%' or pg_get_constraintdef(oid) like '%challenge_delete%')))
  loop
    execute format('alter table %s drop constraint %I', c.tbl, c.conname);
  end loop;
end $$;

alter table public.moderation_reports
  add constraint moderation_reports_target_type_check
    check (target_type in ('project','profile','challenge_submission','pack')),
  add constraint moderation_reports_reason_check
    check (reason in ('copyright','non_consensual_voice_likeness','spam','misleading_ai','misleading_compatibility','other'));

alter table public.moderation_actions
  add constraint moderation_actions_action_check
    check (action in ('report_status','hide','unhide','challenge_create','challenge_update','challenge_delete','label_remove')),
  add constraint moderation_actions_target_type_check
    check (target_type in ('project','profile','challenge_submission','challenge','report','pack'));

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
    when 'pack' then (select creator_id from public.packs where id = new.target_id)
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
  elsif p_target_type = 'pack' then
    update public.packs set hidden_at = stamp, hidden_by = by_whom where id = p_target_id;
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

-- Admins remove a creator-tested label that turned out to be misleading.
create or replace function public.remove_pack_label(p_deliverable_id uuid, p_note text default '')
returns jsonb
language plpgsql
security definer
set search_path = ''
as $$
declare
  uid uuid := auth.uid();
  d   public.pack_deliverables;
begin
  if uid is null or not public.is_admin() then
    raise exception 'Admins only' using errcode = '42501';
  end if;
  delete from public.pack_deliverables where id = p_deliverable_id returning * into d;
  if d.id is null then
    raise exception 'Label not found' using errcode = 'P0002';
  end if;
  insert into public.moderation_actions (admin_id, action, target_type, target_id, detail)
  values (uid, 'label_remove', 'pack', d.pack_id,
          left(d.target || ' ' || d.engine_version || coalesce(': ' || nullif(p_note, ''), ''), 1000));
  return jsonb_build_object('pack_id', d.pack_id, 'target', d.target);
end;
$$;

revoke all on function public.remove_pack_label(uuid, text) from public, anon;
grant execute on function public.remove_pack_label(uuid, text) to authenticated;

-- ---------------------------------------------------------------------------
-- search_catalog(): projects, creators, and packs
-- ---------------------------------------------------------------------------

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
  ),
  packs as (
    select 'pack'::text as kind, k.id, greatest(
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
  )
  select r.kind, r.id, r.score
  from (
    (select * from projects where score > 0.5 order by score desc limit (select lim from q))
    union all
    (select * from creators where score > 0.5 order by score desc limit (select lim from q))
    union all
    (select * from packs where score > 0.5 order by score desc limit (select lim from q))
  ) r
  order by r.score desc, r.kind;
$$;

revoke all on function public.search_catalog(text, int) from public;
grant execute on function public.search_catalog(text, int) to anon, authenticated;

-- ---------------------------------------------------------------------------
-- export_my_data() v3: adds packs, inquiries, and blocks
-- ---------------------------------------------------------------------------

create or replace function public.export_my_data()
returns jsonb
language sql
stable
security definer
set search_path = ''
as $$
  select jsonb_build_object(
    'format_version', 3,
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
    'packs', coalesce((
      select jsonb_agg(to_jsonb(k) || jsonb_build_object(
        'items',  (select coalesce(jsonb_agg(to_jsonb(i) order by i.sort_order), '[]') from public.pack_items i where i.pack_id = k.id),
        'labels', (select coalesce(jsonb_agg(to_jsonb(d)), '[]') from public.pack_deliverables d where d.pack_id = k.id)
      ) order by k.created_at)
      from public.packs k where k.creator_id = auth.uid()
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
