-- =============================================================================
-- Marketing lead pipeline (Dec 12 2026, Technical Architecture doc section 5).
--   * marketing_leads: public posts / listings found by the n8n workflows
--     (Reddit API, itch.io RSS, Discord channels the bot was invited to) plus
--     the outreach draft a person reviews. Nothing here is ever posted or sent
--     automatically: an admin copies the draft and sends it by hand.
--   * marketing_opt_outs: people who asked not to be contacted. Ingest skips
--     them, and adding one marks their existing leads opted_out and clears
--     the drafts.
--   * ingest_marketing_lead(jsonb): the only write path for the workflows
--     (service role only): dedupes on (source, external_id), refuses opted-out
--     authors and authors contacted in the last 30 days.
--   * Guards on "contacted": never an opted-out author, never the same author
--     twice in 30 days, at most 25 contacts per rolling 24 hours.
--   * RLS: admins only (is_admin()). anon has no grants at all.
-- =============================================================================

create or replace function public.normalize_marketing_handle(p text)
returns text
language sql
immutable
set search_path = ''
as $$
  select nullif(lower(regexp_replace(btrim(coalesce(p, '')), '^(@|/?u/|/?user/)', '')), '');
$$;

create table public.marketing_leads (
  id               uuid primary key default gen_random_uuid(),
  source           text not null check (source in ('reddit','itch','discord','manual')),
  external_id      text not null check (char_length(external_id) between 1 and 200),
  url              text not null check (url ~ '^https://' and char_length(url) <= 500),
  title            text not null default '' check (char_length(title) <= 300),
  excerpt          text not null default '' check (char_length(excerpt) <= 1200),
  author_handle    text check (char_length(author_handle) <= 100),
  author_url       text check (author_url is null or (author_url ~ '^https://' and char_length(author_url) <= 500)),
  community        text check (char_length(community) <= 100),
  audience         text not null default 'creator' check (audience in ('creator','studio')),
  signal           text not null check (signal in ('packaging','loop_seams','fees','pricing','hiring','for_hire','unbundled_pack','other')),
  matched_keywords text[] not null default '{}' check (cardinality(matched_keywords) <= 20),
  score            smallint not null default 0 check (score between 0 and 100),
  posted_at        timestamptz,
  status           text not null default 'new' check (status in ('new','drafted','contacted','replied','dismissed','opted_out')),
  draft            text check (char_length(draft) <= 2000),
  draft_channel    text check (draft_channel in ('reddit_reply','direct')),
  draft_source     text check (draft_source in ('template','claude','admin')),
  drafted_at       timestamptz,
  contacted_at     timestamptz,
  contacted_by     uuid references public.profiles (id) on delete set null,
  notes            text not null default '' check (char_length(notes) <= 2000),
  created_at       timestamptz not null default now(),
  updated_at       timestamptz not null default now(),
  unique (source, external_id)
);

create index marketing_leads_status_created on public.marketing_leads (status, created_at desc);
create index marketing_leads_author on public.marketing_leads (source, public.normalize_marketing_handle(author_handle));

create table public.marketing_opt_outs (
  id         uuid primary key default gen_random_uuid(),
  -- 'any' = every source (e.g. the same person on Reddit and itch.io).
  source     text not null check (source in ('reddit','itch','discord','email','any')),
  handle     text not null check (char_length(handle) between 1 and 200 and handle = public.normalize_marketing_handle(handle)),
  reason     text not null default '' check (char_length(reason) <= 500),
  created_at timestamptz not null default now(),
  unique (source, handle)
);

alter table public.marketing_leads enable row level security;
alter table public.marketing_opt_outs enable row level security;
revoke all on public.marketing_leads, public.marketing_opt_outs from public, anon, authenticated;
grant select, update, delete on public.marketing_leads to authenticated;
grant select, insert on public.marketing_opt_outs to authenticated;

create policy "admins read leads" on public.marketing_leads
  for select to authenticated using (public.is_admin());
create policy "admins update leads" on public.marketing_leads
  for update to authenticated using (public.is_admin()) with check (public.is_admin());
create policy "admins delete leads" on public.marketing_leads
  for delete to authenticated using (public.is_admin());
create policy "admins read opt-outs" on public.marketing_opt_outs
  for select to authenticated using (public.is_admin());
create policy "admins add opt-outs" on public.marketing_opt_outs
  for insert to authenticated with check (public.is_admin());
-- Public opt-out requests are inserted by the server with the secret key.

create or replace function public.is_marketing_opted_out(p_source text, p_handle text)
returns boolean
language sql
stable
security definer
set search_path = ''
as $$
  select public.normalize_marketing_handle(p_handle) is not null and exists (
    select 1 from public.marketing_opt_outs o
    where o.handle = public.normalize_marketing_handle(p_handle)
      and (o.source = 'any' or o.source = p_source)
  );
$$;
revoke all on function public.is_marketing_opted_out(text, text) from public, anon;
grant execute on function public.is_marketing_opted_out(text, text) to authenticated, service_role;

-- Clients may change only the review fields; everything the workflow found stays as found.
create or replace function public.guard_marketing_lead()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
declare
  recent int;
begin
  if new.source is distinct from old.source or new.external_id is distinct from old.external_id
     or new.url is distinct from old.url or new.author_handle is distinct from old.author_handle
     or new.created_at is distinct from old.created_at then
    raise exception 'lead source fields are read-only' using errcode = '42501';
  end if;
  if old.status = 'opted_out' and new.status <> 'opted_out' then
    raise exception 'this person opted out' using errcode = '42501';
  end if;
  if new.status = 'contacted' and old.status <> 'contacted' then
    if public.is_marketing_opted_out(new.source, new.author_handle) then
      raise exception 'this person opted out' using errcode = '42501';
    end if;
    if new.author_handle is not null and exists (
      select 1 from public.marketing_leads l
      where l.id <> new.id and l.source = new.source
        and public.normalize_marketing_handle(l.author_handle) = public.normalize_marketing_handle(new.author_handle)
        and l.contacted_at > now() - interval '30 days'
    ) then
      raise exception 'already contacted this person in the last 30 days' using errcode = 'P0001';
    end if;
    select count(*) into recent from public.marketing_leads where contacted_at > now() - interval '24 hours';
    if recent >= 25 then
      raise exception 'outreach limit: 25 contacts per 24 hours' using errcode = 'P0001';
    end if;
    new.contacted_at := now();
    new.contacted_by := coalesce(new.contacted_by, (select auth.uid()));
  end if;
  if new.draft is distinct from old.draft then new.drafted_at := now(); end if;
  new.updated_at := now();
  return new;
end;
$$;

create trigger marketing_leads_guard before update on public.marketing_leads
  for each row execute function public.guard_marketing_lead();

-- An opt-out marks that person's leads opted_out and drops their drafts.
create or replace function public.apply_marketing_opt_out()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  update public.marketing_leads l
     set status = 'opted_out', draft = null, draft_channel = null, draft_source = null
   where public.normalize_marketing_handle(l.author_handle) = new.handle
     and (new.source = 'any' or l.source = new.source)
     and l.status <> 'opted_out';
  return new;
end;
$$;

create trigger marketing_opt_outs_apply after insert on public.marketing_opt_outs
  for each row execute function public.apply_marketing_opt_out();

-- The workflows' only write path (server, secret key). Returns created / duplicate / opted_out.
create or replace function public.ingest_marketing_lead(p jsonb)
returns table (result text, lead_id uuid)
language plpgsql
volatile
security definer
set search_path = ''
as $$
declare
  v_source text := p->>'source';
  v_handle text := nullif(btrim(p->>'author_handle'), '');
  v_id uuid;
begin
  if public.is_marketing_opted_out(v_source, v_handle) then
    return query select 'opted_out'::text, null::uuid; return;
  end if;
  if v_handle is not null and exists (
    select 1 from public.marketing_leads l
    where l.source = v_source
      and public.normalize_marketing_handle(l.author_handle) = public.normalize_marketing_handle(v_handle)
      and l.contacted_at > now() - interval '30 days'
  ) then
    return query select 'duplicate'::text, null::uuid; return;
  end if;
  insert into public.marketing_leads
    (source, external_id, url, title, excerpt, author_handle, author_url, community, audience,
     signal, matched_keywords, score, posted_at)
  values
    (v_source, p->>'external_id', p->>'url', coalesce(p->>'title', ''), coalesce(p->>'excerpt', ''),
     v_handle, nullif(p->>'author_url', ''), nullif(p->>'community', ''), coalesce(p->>'audience', 'creator'),
     p->>'signal', coalesce(array(select jsonb_array_elements_text(p->'matched_keywords')), '{}'),
     coalesce((p->>'score')::smallint, 0), nullif(p->>'posted_at', '')::timestamptz)
  on conflict (source, external_id) do nothing
  returning id into v_id;
  if v_id is null then
    return query select 'duplicate'::text, null::uuid; return;
  end if;
  return query select 'created'::text, v_id;
end;
$$;
revoke all on function public.ingest_marketing_lead(jsonb) from public, anon, authenticated;
grant execute on function public.ingest_marketing_lead(jsonb) to service_role;

-- Retention: drop leads nobody acted on after 90 days and opted-out leads
-- after 30 (the opt-out row itself stays). Called by the daily digest.
create or replace function public.purge_marketing_leads()
returns integer
language sql
volatile
security definer
set search_path = ''
as $$
  with gone as (
    delete from public.marketing_leads
    where (status in ('new','drafted','dismissed') and created_at < now() - interval '90 days')
       or (status = 'opted_out' and updated_at < now() - interval '30 days')
    returning 1
  )
  select count(*)::int from gone;
$$;
revoke all on function public.purge_marketing_leads() from public, anon, authenticated;
grant execute on function public.purge_marketing_leads() to service_role;
