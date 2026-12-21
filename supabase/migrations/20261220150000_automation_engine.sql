-- ============================================================================
-- Migration: automation engine — background job queue + engine settings
--
-- The engine is a DB-backed job queue (NOT browser timers): the server
-- enqueues work (sync / generate / publish) and a background scheduler
-- drains it. Jobs are claimed atomically (pending -> running with a WHERE
-- status = 'pending' guard) so a user's jobs never double-run, and partial
-- unique indexes make enqueue idempotent while a job is queued/running.
--
-- Modes:
--   engine_enabled=false            -> engine off
--   engine + (auto_reply && !review) -> Mode 1: fully automatic publishing
--   engine + anything else          -> Mode 2: drafts into an approval queue
-- New users default to Mode 2 (review_before_send = true, auto_reply =
-- false); automatic publishing requires explicit opt-in via the API/UI.
-- ============================================================================

-- Engine-wide settings on the existing per-user automation_rules row.
alter table public.automation_rules
  add column emergency_stop boolean not null default false,
  add column engine_enabled boolean not null default true,
  add column category_rules jsonb not null
    default '{"positive":"auto","question":"auto","suggestion":"auto","negative":"queue","spam":"queue","abusive":"queue","unclear":"queue"}'::jsonb
    check (jsonb_typeof(category_rules) = 'object'),
  add column review_spam boolean not null default true,
  add column review_abusive boolean not null default true,
  add column min_delay_seconds integer not null default 60
    check (min_delay_seconds between 0 and 3600),
  add column max_generation_retries integer not null default 2
    check (max_generation_retries between 0 and 5),
  add column sync_interval_minutes integer not null default 15
    check (sync_interval_minutes between 1 and 1440),
  add column ai_key_id uuid references public.ai_providers (id) on delete set null,
  add column last_publish_at timestamptz;

comment on column public.automation_rules.emergency_stop is
  'Kill switch: when true the engine enqueues nothing and publishes nothing.';
comment on column public.automation_rules.category_rules is
  'Per-classification action: auto (eligible to publish in Mode 1) / queue (draft to approval queue) / skip (never touch).';
comment on column public.automation_rules.ai_key_id is
  'Preferred AI key for the engine; null = most recently created key.';

-- Per-channel engine switch + last successful sync (for scheduled re-syncs).
alter table public.youtube_channels
  add column automation_enabled boolean not null default true,
  add column last_synced_at timestamptz;

comment on column public.youtube_channels.automation_enabled is
  'False = the engine never syncs or replies on this channel.';

-- Engine retry counter for AI generation attempts on a comment.
alter table public.comments
  add column automation_attempts integer not null default 0
    check (automation_attempts >= 0);

-- Whether a reply was drafted by the engine or by a human.
alter table public.generated_replies
  add column source text not null default 'manual'
    check (source in ('manual', 'engine'));

comment on column public.generated_replies.source is
  'manual = human-generated or manually approved path; engine = automation draft.';

-- Existing users get an engine row with the safe defaults (approval mode)
-- so the background scheduler sees them immediately after this migration.
insert into public.automation_rules (user_id)
select id from auth.users
on conflict do nothing;

-- ---------------------------------------------------------------------------
-- automation_jobs: the durable background job queue
-- ---------------------------------------------------------------------------
create table public.automation_jobs (
  id          uuid primary key default gen_random_uuid(),
  user_id     uuid not null references auth.users (id) on delete cascade,
  type        text not null check (type in ('sync_channel', 'process_comment', 'publish_reply')),
  status      text not null default 'pending'
                check (status in ('pending', 'running', 'succeeded', 'failed')),
  payload     jsonb not null default '{}'::jsonb,
  -- Idempotency key: only ONE job per key may exist as pending/running, so
  -- repeated enqueues (every scheduler tick) collapse into a single job and
  -- a failed/succeeded job does not block future work for the same target.
  dedup_key   text not null check (length(dedup_key) between 1 and 200),
  run_after   timestamptz not null default now(),
  attempts    integer not null default 0 check (attempts >= 0),
  max_attempts integer not null default 3 check (max_attempts between 1 and 10),
  last_error  text,
  locked_at   timestamptz,
  created_at  timestamptz not null default now(),
  updated_at  timestamptz not null default now()
);

create index automation_jobs_claim_idx
  on public.automation_jobs (user_id, status, run_after);

create index automation_jobs_recent_idx
  on public.automation_jobs (user_id, status, updated_at desc);

create unique index automation_jobs_dedup_uidx
  on public.automation_jobs (user_id, dedup_key)
  where status in ('pending', 'running');

-- RLS: users only ever see their own jobs. The background scheduler runs
-- with the service role (bypasses RLS) and scopes itself to one user at a
-- time, so no cross-user reads are required.
alter table public.automation_jobs enable row level security;

drop policy if exists "Jobs are visible to owner" on public.automation_jobs;
create policy "Jobs are visible to owner"
  on public.automation_jobs for select
  using ((select auth.uid()) = user_id);

drop policy if exists "Users enqueue their own jobs" on public.automation_jobs;
create policy "Users enqueue their own jobs"
  on public.automation_jobs for insert
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users run their own jobs" on public.automation_jobs;
create policy "Users run their own jobs"
  on public.automation_jobs for update
  using ((select auth.uid()) = user_id)
  with check ((select auth.uid()) = user_id);

drop policy if exists "Users delete their own jobs" on public.automation_jobs;
create policy "Users delete their own jobs"
  on public.automation_jobs for delete
  using ((select auth.uid()) = user_id);

drop trigger if exists automation_jobs_set_updated_at on public.automation_jobs;
create trigger automation_jobs_set_updated_at
  before update on public.automation_jobs
  for each row execute function public.set_updated_at();
