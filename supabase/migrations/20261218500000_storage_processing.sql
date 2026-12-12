-- =============================================================================
-- AUXDROP: R2 storage adapter + FFmpeg processing jobs (Technical Architecture §1-3)
--
--   * pack_files.storage_backend: where each WAV lives ('supabase' | 'r2').
--     Existing rows stay 'supabase', so switching STORAGE_BACKEND never strands
--     a file; /admin/storage copies them to R2 and flips the column per row.
--   * audio_media preview columns: loudness-normalized MP3 + Opus audition
--     streams written by the worker, plus measured loudness (EBU R128).
--   * pack_files loudness (measured only; the creator's WAVs are never changed).
--   * processing_jobs: one active job per subject, written only with the
--     secret key (the app and the worker callback). Creators read their own.
--   * project-audio bucket also accepts audio/ogg (Opus previews).
-- Everything is inert until PROCESSING_WORKER_URL / STORAGE_BACKEND are set.
-- =============================================================================

-- ---------------------------------------------------------------------------
-- Storage location + loudness on pack files
-- ---------------------------------------------------------------------------
alter table public.pack_files
  add column if not exists storage_backend text not null default 'supabase',
  add column if not exists integrated_lufs numeric(4,1),
  add column if not exists true_peak_db numeric(4,1);

alter table public.pack_files drop constraint if exists pack_files_storage_backend;
alter table public.pack_files add constraint pack_files_storage_backend check (storage_backend in ('supabase', 'r2'));
alter table public.pack_files drop constraint if exists pack_files_loudness;
alter table public.pack_files add constraint pack_files_loudness check (
  (integrated_lufs is null or integrated_lufs between -99 and 10) and (true_peak_db is null or true_peak_db between -99 and 20)
);

-- ---------------------------------------------------------------------------
-- Audition previews on audio_media
-- ---------------------------------------------------------------------------
alter table public.audio_media
  add column if not exists preview_mp3_path text,
  add column if not exists preview_opus_path text,
  add column if not exists preview_storage text,
  add column if not exists integrated_lufs numeric(4,1),
  add column if not exists true_peak_db numeric(4,1),
  add column if not exists processed_at timestamptz;

alter table public.audio_media drop constraint if exists audio_media_preview;
alter table public.audio_media add constraint audio_media_preview check (
  (preview_mp3_path is null and preview_opus_path is null and preview_storage is null)
  or (
    preview_storage is not null and preview_storage in ('supabase', 'r2')
    and preview_mp3_path is not null
    and preview_mp3_path ~ '^[0-9a-f-]{36}/previews/[0-9a-f-]{36}/[0-9a-f-]{36}\.mp3$'
    and (preview_opus_path is null or preview_opus_path ~ '^[0-9a-f-]{36}/previews/[0-9a-f-]{36}/[0-9a-f-]{36}\.opus$')
  )
);
alter table public.audio_media drop constraint if exists audio_media_loudness;
alter table public.audio_media add constraint audio_media_loudness check (
  (integrated_lufs is null or integrated_lufs between -99 and 10) and (true_peak_db is null or true_peak_db between -99 and 20)
);

-- Clients (auth.uid() set) can't write processing results or move files
-- between backends; only the secret key can. Inserts may name the backend the
-- app chose for a new pack file, nothing else.
create or replace function public.protect_processing_columns()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  if auth.uid() is null then
    return new;
  end if;
  if tg_table_name = 'audio_media' then
    if tg_op = 'INSERT' then
      new.preview_mp3_path := null; new.preview_opus_path := null; new.preview_storage := null;
      new.integrated_lufs := null; new.true_peak_db := null; new.processed_at := null;
    else
      new.preview_mp3_path := old.preview_mp3_path; new.preview_opus_path := old.preview_opus_path;
      new.preview_storage := old.preview_storage; new.integrated_lufs := old.integrated_lufs;
      new.true_peak_db := old.true_peak_db; new.processed_at := old.processed_at;
    end if;
  else
    if tg_op = 'INSERT' then
      new.integrated_lufs := null; new.true_peak_db := null;
    else
      new.storage_backend := old.storage_backend;
      new.integrated_lufs := old.integrated_lufs; new.true_peak_db := old.true_peak_db;
    end if;
  end if;
  return new;
end;
$$;

drop trigger if exists audio_media_protect_processing on public.audio_media;
create trigger audio_media_protect_processing
  before insert or update on public.audio_media
  for each row execute function public.protect_processing_columns();
drop trigger if exists pack_files_protect_processing on public.pack_files;
create trigger pack_files_protect_processing
  before insert or update on public.pack_files
  for each row execute function public.protect_processing_columns();

-- ---------------------------------------------------------------------------
-- Processing jobs
-- ---------------------------------------------------------------------------
create table if not exists public.processing_jobs (
  id            uuid primary key default gen_random_uuid(),
  subject_type  text not null check (subject_type in ('audio_media', 'pack_file')),
  subject_id    uuid not null,
  creator_id    uuid not null references public.profiles(id) on delete cascade,
  kind          text not null check (kind in ('preview', 'analyze')),
  status        text not null default 'queued' check (status in ('queued', 'processing', 'done', 'failed')),
  attempts      int  not null default 1 check (attempts between 1 and 10),
  outputs       jsonb,
  result        jsonb,
  error         text check (char_length(error) <= 1000),
  created_at    timestamptz not null default now(),
  updated_at    timestamptz not null default now(),
  started_at    timestamptz,
  finished_at   timestamptz,
  constraint processing_jobs_kind_matches check ((subject_type = 'audio_media') = (kind = 'preview'))
);

-- One queued/processing job per subject.
create unique index if not exists processing_jobs_one_active
  on public.processing_jobs (subject_type, subject_id) where status in ('queued', 'processing');
create index if not exists processing_jobs_subject_idx on public.processing_jobs (subject_type, subject_id, created_at desc);
create index if not exists processing_jobs_status_idx on public.processing_jobs (status, updated_at);
create index if not exists processing_jobs_creator_idx on public.processing_jobs (creator_id, created_at desc);

create or replace function public.touch_processing_job()
returns trigger
language plpgsql
set search_path = ''
as $$
begin
  new.updated_at := now();
  return new;
end;
$$;
drop trigger if exists processing_jobs_touch on public.processing_jobs;
create trigger processing_jobs_touch before update on public.processing_jobs
  for each row execute function public.touch_processing_job();

alter table public.processing_jobs enable row level security;
drop policy if exists "creators read their own jobs" on public.processing_jobs;
create policy "creators read their own jobs" on public.processing_jobs
  for select to authenticated using (creator_id = (select auth.uid()) or public.is_admin());

revoke all on public.processing_jobs from anon, authenticated;
grant select on public.processing_jobs to authenticated;
grant all on public.processing_jobs to service_role;

-- Jobs of a deleted subject go with it.
create or replace function public.drop_processing_jobs()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  delete from public.processing_jobs
  where subject_type = (case when tg_table_name = 'audio_media' then 'audio_media' else 'pack_file' end)
    and subject_id = old.id;
  return old;
end;
$$;
revoke execute on function public.drop_processing_jobs() from public, anon, authenticated;
drop trigger if exists audio_media_drop_jobs on public.audio_media;
create trigger audio_media_drop_jobs after delete on public.audio_media
  for each row execute function public.drop_processing_jobs();
drop trigger if exists pack_files_drop_jobs on public.pack_files;
create trigger pack_files_drop_jobs after delete on public.pack_files
  for each row execute function public.drop_processing_jobs();

-- ---------------------------------------------------------------------------
-- Opus previews in the project-audio bucket (written only through signed URLs)
-- ---------------------------------------------------------------------------
update storage.buckets
  set allowed_mime_types = array['audio/mpeg','audio/wav','audio/x-wav','audio/flac','audio/ogg']
  where id = 'project-audio';
