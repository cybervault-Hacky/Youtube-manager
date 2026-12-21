-- ============================================================================
-- Migration: activity history for analytics — channel linkage + API error
-- records.
--
-- Every activity row can now name the channel it happened on, which powers
-- the channel filters on both Activity History and Analytics. Existing rows
-- keep channel_id = NULL (they predate per-channel attribution).
-- ============================================================================

alter table public.activity_logs
  add column channel_id uuid references public.youtube_channels (id) on delete set null;

comment on column public.activity_logs.channel_id is
  'Channel the event belongs to (null = account-wide event or legacy row).';

create index activity_logs_channel_created_idx
  on public.activity_logs (channel_id, created_at desc);

create index activity_logs_type_created_idx
  on public.activity_logs (type, created_at desc);
