-- ============================================================================
-- Migration: channel avatar + hidden subscriber flag
-- YouTube's channels.list returns snippet.thumbnails and
-- statistics.hiddenSubscriberCount; we persist both so the dashboard can show
-- the real channel avatar and represent channels that hide their subscriber
-- count honestly (instead of rendering a fake 0).
-- ============================================================================

alter table public.youtube_channels
  add column thumbnail_url text
    check (
      thumbnail_url is null
      or thumbnail_url ~ '^https://i\.ytimg\.com/'
      or thumbnail_url ~ '^https://yt3\.ggpht\.com/'
    ),
  add column subscribers_hidden boolean not null default false;

comment on column public.youtube_channels.thumbnail_url is
  'Channel avatar from YouTube (i.ytimg.com / yt3.ggpht.com only — CHECK-enforced).';
comment on column public.youtube_channels.subscribers_hidden is
  'True when the channel hides its subscriber count on YouTube.';
