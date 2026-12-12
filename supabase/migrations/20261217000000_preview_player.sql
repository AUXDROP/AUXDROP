-- Interactive preview player (Technical Architecture doc, section 4), plus
-- the zero-new-service follow-ups: creator hourly rates and bulk pack-file
-- metadata (manifest.json / CSV).
--
--  * audio_media.waveform_peaks: up to 800 integers 0..100, computed once at
--    publish time from the uploaded file, so pages draw the waveform without
--    downloading or decoding the audio.
--  * audio_media.loop_start_seconds / loop_end_seconds: the loop region read
--    by the server from the WAV `smpl` chunk at publish time. NULL = no loop
--    points in the file (the player then loops the whole file).
--  * publish_project() stores both.
--
--  * profiles.hourly_rate_usd: optional, whole dollars 1..1000.
--  * pack_files.bpm / musical_key / tags, and apply_pack_file_metadata():
--    writes a whole bulk import in one transaction (all rows or none), as the
--    user, so RLS and the check_pack_file() trigger still apply.
--
-- Older rows keep NULLs; the player falls back to a plain shape and a
-- whole-file loop.

create or replace function public.valid_waveform_peaks(p smallint[])
returns boolean
language sql
immutable
set search_path = ''
as $$
  select p is null
      or (array_ndims(p) = 1
          and cardinality(p) between 16 and 800
          and 0 <= all (p) and 100 >= all (p)
          and array_position(p, null) is null);
$$;

alter table public.audio_media
  add column if not exists waveform_peaks smallint[],
  add column if not exists loop_start_seconds double precision,
  add column if not exists loop_end_seconds double precision;

alter table public.audio_media
  add constraint audio_media_waveform_peaks check (public.valid_waveform_peaks(waveform_peaks)),
  add constraint audio_media_loop_points check (
    (loop_start_seconds is null) = (loop_end_seconds is null)
    and (loop_start_seconds is null
         or (loop_start_seconds >= 0
             and loop_end_seconds > loop_start_seconds
             and loop_end_seconds <= duration_seconds + 1))
  );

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
                                    sort_order, default_gain, waveform_peaks, loop_start_seconds, loop_end_seconds)
    values (
      new_id,
      a ->> 'variant',
      coalesce(nullif(a ->> 'label', ''), 'Main Mix'),
      a ->> 'storage_path',
      a ->> 'mime_type',
      (a ->> 'file_size_bytes')::bigint,
      (a ->> 'duration_seconds')::int,
      coalesce((a ->> 'sort_order')::smallint, 0),
      (a ->> 'default_gain')::real,
      case when jsonb_typeof(a -> 'waveform_peaks') = 'array'
           then array(select jsonb_array_elements_text(a -> 'waveform_peaks')::smallint)
      end,
      (a ->> 'loop_start_seconds')::double precision,
      (a ->> 'loop_end_seconds')::double precision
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

-- ---------------------------------------------------------------------------
-- Creator hourly rate
-- ---------------------------------------------------------------------------

alter table public.profiles
  add column if not exists hourly_rate_usd integer
    constraint profiles_hourly_rate check (hourly_rate_usd is null or hourly_rate_usd between 1 and 1000);

-- ---------------------------------------------------------------------------
-- Pack-file metadata (BPM, key, tags) + all-or-nothing bulk import
-- ---------------------------------------------------------------------------

create or replace function public.valid_pack_file_tags(t text[])
returns boolean
language sql
immutable
set search_path = ''
as $$
  select t is not null
     and array_ndims(t) is distinct from 2
     and coalesce(cardinality(t), 0) <= 12
     and not exists (select 1 from unnest(t) x where x is null or x !~ '^[a-z0-9][a-z0-9 _-]{0,31}$');
$$;

alter table public.pack_files
  add column if not exists bpm smallint
    constraint pack_files_bpm check (bpm is null or bpm between 20 and 400),
  add column if not exists musical_key text
    constraint pack_files_musical_key check (musical_key is null or char_length(musical_key) between 1 and 16),
  add column if not exists tags text[] not null default '{}'
    constraint pack_files_tags check (public.valid_pack_file_tags(tags));

create or replace function public.apply_pack_file_metadata(p_pack uuid, p_rows jsonb)
returns integer
language plpgsql
security invoker
set search_path = ''
as $$
declare
  r   jsonb;
  n   integer := 0;
  hit integer;
begin
  if auth.uid() is null then
    raise exception 'Not signed in' using errcode = '42501';
  end if;
  if not public.owns_pack(p_pack) then
    raise exception 'You can only edit your own packs' using errcode = '42501';
  end if;
  if jsonb_typeof(p_rows) is distinct from 'array' or jsonb_array_length(p_rows) > 200 then
    raise exception 'Send 1 to 200 rows' using errcode = '22023';
  end if;

  for r in select value from jsonb_array_elements(p_rows) loop
    update public.pack_files f set
      display_name = case when r ? 'display_name' then r ->> 'display_name' else f.display_name end,
      folder       = case when r ? 'folder' then r ->> 'folder' else f.folder end,
      ucs_cat_id   = case when r ? 'ucs_cat_id' then r ->> 'ucs_cat_id' else f.ucs_cat_id end,
      loopable     = case when r ? 'loopable' then (r ->> 'loopable')::boolean else f.loopable end,
      sort_order   = case when r ? 'sort_order' then (r ->> 'sort_order')::integer else f.sort_order end,
      bpm          = case when r ? 'bpm' then (r ->> 'bpm')::smallint else f.bpm end,
      musical_key  = case when r ? 'musical_key' then r ->> 'musical_key' else f.musical_key end,
      tags         = case when r ? 'tags'
                          then coalesce(array(select jsonb_array_elements_text(r -> 'tags')), '{}')
                          else f.tags end
    where f.id = (r ->> 'id')::uuid and f.pack_id = p_pack;
    get diagnostics hit = row_count;
    if hit <> 1 then
      raise exception 'File % is not in this pack', r ->> 'id' using errcode = 'P0002';
    end if;
    n := n + 1;
  end loop;
  return n;
end;
$$;

revoke all on function public.apply_pack_file_metadata(uuid, jsonb) from public, anon;
grant execute on function public.apply_pack_file_metadata(uuid, jsonb) to authenticated;
