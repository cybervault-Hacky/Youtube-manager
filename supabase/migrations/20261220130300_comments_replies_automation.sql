-- ============================================================================
-- Migration: comments, generated replies, automation rules
-- ============================================================================

create table public.comments (
  id                 uuid primary key default gen_random_uuid(),
  user_id            uuid not null references auth.users (id) on delete cascade,
  channel_id         uuid references public.youtube_channels (id) on delete cascade,
  author             text not null check (length(author) between 1 and 120),
  author_handle      text not null default '' check (length(author_handle) <= 80),
  avatar_hue         integer not null default 200 check (avatar_hue between 0 and 360),
  text               text not null check (length(text) between 1 and 5000),
  video_title        text not null default '' check (length(video_title) <= 300),
  likes              integer not null default 0 check (likes >= 0),
  status             text not null default 'new'
                     check (status in ('new', 'replied', 'resolved')),
  sentiment          text not null default 'neutral'
                     check (sentiment in ('positive', 'neutral', 'negative', 'question')),
  preview            boolean not null default false,
  youtube_comment_id text,
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);

create index comments_user_created_idx on public.comments (user_id, created_at desc);
create index comments_channel_idx on public.comments (channel_id);

alter table public.comments enable row level security;

create policy "comments_select_own"
  on public.comments for select
  using (auth.uid() = user_id);

create policy "comments_insert_own"
  on public.comments for insert
  with check (
    auth.uid() = user_id
    and (
      channel_id is null
      or exists (
        select 1 from public.youtube_channels yc
        where yc.id = channel_id and yc.user_id = auth.uid()
      )
    )
  );

create policy "comments_update_own"
  on public.comments for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "comments_delete_own"
  on public.comments for delete
  using (auth.uid() = user_id);

create trigger comments_set_updated_at
  before update on public.comments
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- generated_replies: every draft/sent reply, linked to its comment.
-- ---------------------------------------------------------------------------
create table public.generated_replies (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users (id) on delete cascade,
  comment_id uuid not null references public.comments (id) on delete cascade,
  provider   text not null default 'manual'
             check (provider in ('openai', 'anthropic', 'google', 'manual')),
  model      text not null default '' check (length(model) <= 120),
  text       text not null check (length(text) between 1 and 2000),
  sent       boolean not null default false,
  created_at timestamptz not null default now()
);

create index generated_replies_user_idx on public.generated_replies (user_id);
create index generated_replies_comment_idx on public.generated_replies (comment_id);

alter table public.generated_replies enable row level security;

create policy "replies_select_own"
  on public.generated_replies for select
  using (auth.uid() = user_id);

create policy "replies_insert_own"
  on public.generated_replies for insert
  with check (
    auth.uid() = user_id
    and exists (
      select 1 from public.comments c
      where c.id = comment_id and c.user_id = auth.uid()
    )
  );

create policy "replies_update_own"
  on public.generated_replies for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "replies_delete_own"
  on public.generated_replies for delete
  using (auth.uid() = user_id);

-- ---------------------------------------------------------------------------
-- automation_rules: one guardrail row per user.
-- ---------------------------------------------------------------------------
create table public.automation_rules (
  user_id              uuid primary key references auth.users (id) on delete cascade,
  auto_reply           boolean not null default false,
  auto_resolve         boolean not null default false,
  review_before_send   boolean not null default true,
  sentiment_threshold  integer not null default 60
                       check (sentiment_threshold between 0 and 100),
  max_replies_per_day  integer not null default 25
                       check (max_replies_per_day between 0 and 500),
  quiet_hours_enabled  boolean not null default true,
  quiet_start          text not null default '22:00'
                       check (quiet_start ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  quiet_end            text not null default '08:00'
                       check (quiet_end ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  blocked_words        text[] not null default '{}'::text[],
  keywords             text[] not null default '{}'::text[],
  updated_at           timestamptz not null default now()
);

alter table public.automation_rules enable row level security;

create policy "automation_select_own"
  on public.automation_rules for select
  using (auth.uid() = user_id);

create policy "automation_insert_own"
  on public.automation_rules for insert
  with check (auth.uid() = user_id);

create policy "automation_update_own"
  on public.automation_rules for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "automation_delete_own"
  on public.automation_rules for delete
  using (auth.uid() = user_id);

create trigger automation_rules_set_updated_at
  before update on public.automation_rules
  for each row execute function public.set_updated_at();
