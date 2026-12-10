-- =============================================================================
-- Stage 2: stem sets for the interactive mixer on project pages.
--   * audio_media.variant gains 'stem' (up to 6 per project, 120 s each),
--     with sort_order (layer order; the intensity slider brings layers in by
--     this order) and an optional default_gain (0..1).
--   * one primary / A / B per project is still enforced, now by a partial
--     unique index that skips stems; stems are unique per (project, sort_order).
--   * stems live in project-audio only, and a stem set needs a main mix, so
--     Explore cards and the single-track player keep working.
--   * publish_project() writes sort_order + default_gain and checks the set.
-- The app also checks every stem's duration from its file header and rejects
-- sets whose lengths differ by more than 50 ms.
-- =============================================================================

do $$
declare c record;
begin
  for c in
    select conname from pg_constraint
    where conrelid = 'public.audio_media'::regclass
      and ((contype = 'c' and pg_get_constraintdef(oid) like '%comparison_b%')
        or (contype = 'u' and pg_get_constraintdef(oid) like '%(project_id, variant)%'))
  loop
    execute format('alter table public.audio_media drop constraint %I', c.conname);
  end loop;
end $$;

alter table public.audio_media
  add constraint audio_media_variant_check
    check (variant in ('primary','comparison_a','comparison_b','stem')),
  add column sort_order   smallint not null default 0 check (sort_order between 0 and 5),
  add column default_gain real check (default_gain is null or default_gain between 0 and 1),
  add constraint audio_media_stem_rules
    check (variant <> 'stem' or (duration_seconds <= 120 and bucket = 'project-audio'));

create unique index audio_media_one_per_variant
  on public.audio_media (project_id, variant) where variant <> 'stem';
create unique index audio_media_stem_order
  on public.audio_media (project_id, sort_order) where variant = 'stem';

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
  n_stems  int;
  has_main boolean;
begin
  if uid is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;

  insert into public.projects (
    id, creator_id, slug, title, description, production_notes, category, genres,
    bpm, ai_disclosure, cover_image_path, external_links, daw,
    game_title, studio_name, game_url, tools_used, loopable, sample_rate_hz, bit_depth, channel_layout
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
    nullif(p ->> 'daw', ''),
    nullif(p ->> 'game_title', ''),
    nullif(p ->> 'studio_name', ''),
    nullif(p ->> 'game_url', ''),
    coalesce(array(select jsonb_array_elements_text(coalesce(p -> 'tools_used', '[]'::jsonb))), '{}'),
    (p ->> 'loopable')::boolean,
    (p ->> 'sample_rate_hz')::int,
    (p ->> 'bit_depth')::int,
    nullif(p ->> 'channel_layout', '')
  )
  returning id, slug into new_id, new_slug;

  for a in select value from jsonb_array_elements(coalesce(p -> 'audio', '[]'::jsonb)) loop
    insert into public.audio_media (project_id, variant, label, storage_path, mime_type, file_size_bytes, duration_seconds,
                                    sort_order, default_gain)
    values (
      new_id,
      a ->> 'variant',
      coalesce(nullif(a ->> 'label', ''), 'Main Mix'),
      a ->> 'storage_path',
      a ->> 'mime_type',
      (a ->> 'file_size_bytes')::bigint,
      (a ->> 'duration_seconds')::int,
      coalesce((a ->> 'sort_order')::smallint, 0),
      (a ->> 'default_gain')::real
    );
  end loop;

  select bool_or(variant = 'comparison_a'), bool_or(variant = 'comparison_b'),
         count(*) filter (where variant = 'stem'), bool_or(variant = 'primary')
    into has_a, has_b, n_stems, has_main
    from public.audio_media where project_id = new_id;
  if n_stems = 1 then
    raise exception 'A stem set needs at least two stems' using errcode = '23514';
  end if;
  if n_stems > 0 and has_main is not true then
    raise exception 'Stems need a main mix too' using errcode = '23514';
  end if;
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
