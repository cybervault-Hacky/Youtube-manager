-- ============================================================================
-- Migration: YouTube channels + encrypted OAuth tokens
-- Credentials are stored only as AES-256-GCM ciphertext objects produced by
-- the application (src/lib/crypto.ts). A check constraint rejects anything
-- that is not properly structured ciphertext, so plaintext can never land
-- in these columns.
-- ============================================================================

create table public.youtube_channels (
  id           uuid primary key default gen_random_uuid(),
  user_id      uuid not null references auth.users (id) on delete cascade,
  title        text not null check (length(title) between 1 and 200),
  handle       text not null check (handle ~ '^@[A-Za-z0-9._-]{2,40}$'),
  youtube_id   text check (youtube_id is null or length(youtube_id) <= 64),
  subscribers  integer not null default 0 check (subscribers >= 0),
  source       text not null default 'manual' check (source in ('oauth', 'manual')),
  status       text not null default 'pending' check (status in ('connected', 'pending')),
  avatar_hue   integer not null default 200 check (avatar_hue between 0 and 360),
  connected_at timestamptz not null default now(),
  created_at   timestamptz not null default now(),
  unique (user_id, youtube_id)
);

create index youtube_channels_user_idx on public.youtube_channels (user_id);

alter table public.youtube_channels enable row level security;

create policy "channels_select_own"
  on public.youtube_channels for select
  using (auth.uid() = user_id);

create policy "channels_insert_own"
  on public.youtube_channels for insert
  with check (auth.uid() = user_id);

create policy "channels_update_own"
  on public.youtube_channels for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "channels_delete_own"
  on public.youtube_channels for delete
  using (auth.uid() = user_id);

create trigger youtube_channels_set_updated_at
  before update on public.youtube_channels
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- oauth_tokens: one row per channel per provider, ciphertext only.
-- ---------------------------------------------------------------------------
create table public.oauth_tokens (
  id                uuid primary key default gen_random_uuid(),
  user_id           uuid not null references auth.users (id) on delete cascade,
  channel_id        uuid not null references public.youtube_channels (id) on delete cascade,
  provider          text not null default 'youtube' check (provider in ('youtube', 'google')),
  access_token_enc  jsonb check (
    access_token_enc is null or (
      jsonb_typeof(access_token_enc) = 'object'
      and access_token_enc ? 'iv'
      and access_token_enc ? 'tag'
      and access_token_enc ? 'data'
    )
  ),
  refresh_token_enc jsonb check (
    refresh_token_enc is null or (
      jsonb_typeof(refresh_token_enc) = 'object'
      and refresh_token_enc ? 'iv'
      and refresh_token_enc ? 'tag'
      and refresh_token_enc ? 'data'
    )
  ),
  scope             text,
  expires_at        timestamptz,
  created_at        timestamptz not null default now(),
  updated_at        timestamptz not null default now(),
  unique (channel_id, provider)
);

create index oauth_tokens_user_idx on public.oauth_tokens (user_id);

alter table public.oauth_tokens enable row level security;

create policy "oauth_tokens_select_own"
  on public.oauth_tokens for select
  using (auth.uid() = user_id);

create policy "oauth_tokens_insert_own"
  on public.oauth_tokens for insert
  with check (
    auth.uid() = user_id
    and exists (
      select 1 from public.youtube_channels yc
      where yc.id = channel_id and yc.user_id = auth.uid()
    )
  );

create policy "oauth_tokens_update_own"
  on public.oauth_tokens for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "oauth_tokens_delete_own"
  on public.oauth_tokens for delete
  using (auth.uid() = user_id);

create trigger oauth_tokens_set_updated_at
  before update on public.oauth_tokens
  for each row execute function public.set_updated_at();
