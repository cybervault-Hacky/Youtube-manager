-- ============================================================================
-- Migration: advanced personality settings — per-channel scoping + reply
-- style controls + real live-preview support.
--
-- Scope model: exactly ONE account-default personality per user (channel_id
-- IS NULL) plus optional per-channel overrides (channel_id set). Reply
-- generation resolves channel override → account default → built-in
-- defaults, so every channel can sound different without losing the
-- account-wide profile.
-- ============================================================================

alter table public.ai_personalities
  drop constraint ai_personalities_pkey,
  -- null = account default; set = this channel's override
  add column channel_id uuid references public.youtube_channels (id) on delete cascade,
  add column preset text not null default 'custom'
    check (preset in ('friendly', 'funny', 'professional', 'casual', 'custom')),
  add column reply_length text not null default 'medium'
    check (reply_length in ('short', 'medium', 'detailed')),
  -- true → detect and mirror the comment's language per reply
  add column auto_language boolean not null default true,
  -- allow natural casual slang in replies
  add column casual_slang boolean not null default false,
  -- forbid canned/repeated phrasing across replies
  add column avoid_repetitive boolean not null default true;

-- Exactly one default row per user, and at most one override per channel.
create unique index ai_personalities_default_uidx
  on public.ai_personalities (user_id)
  where channel_id is null;

create unique index ai_personalities_channel_uidx
  on public.ai_personalities (user_id, channel_id)
  where channel_id is not null;

comment on column public.ai_personalities.channel_id is
  'NULL = account default personality; otherwise an override for that channel.';
comment on column public.ai_personalities.auto_language is
  'When true the AI mirrors the viewer comment language instead of forcing language.';
comment on column public.ai_personalities.avoid_repetitive is
  'When true the system prompt forbids canned/reused phrasing across replies.';
