-- ============================================================================
-- Migration: AI provider credentials + personality profiles
-- Provider API keys are AES-256-GCM ciphertext objects written by the app.
-- The check constraint is a hard backstop against plaintext credentials.
-- ============================================================================

create table public.ai_providers (
  id              uuid primary key default gen_random_uuid(),
  user_id         uuid not null references auth.users (id) on delete cascade,
  provider        text not null check (provider in ('openai', 'anthropic', 'google')),
  label           text not null default '' check (length(label) <= 60),
  model           text not null check (length(model) between 1 and 120),
  -- {iv, tag, data} AES-256-GCM ciphertext produced by src/lib/crypto.ts
  credential_enc  jsonb not null check (
    jsonb_typeof(credential_enc) = 'object'
    and credential_enc ? 'iv'
    and credential_enc ? 'tag'
    and credential_enc ? 'data'
  ),
  masked          text not null check (length(masked) between 4 and 64),
  created_at      timestamptz not null default now(),
  last_used_at    timestamptz
);

create index ai_providers_user_idx on public.ai_providers (user_id);

alter table public.ai_providers enable row level security;

create policy "ai_providers_select_own"
  on public.ai_providers for select
  using (auth.uid() = user_id);

create policy "ai_providers_insert_own"
  on public.ai_providers for insert
  with check (auth.uid() = user_id);

create policy "ai_providers_update_own"
  on public.ai_providers for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "ai_providers_delete_own"
  on public.ai_providers for delete
  using (auth.uid() = user_id);

-- ---------------------------------------------------------------------------
-- ai_personalities: exactly one tone profile per user.
-- ---------------------------------------------------------------------------
create table public.ai_personalities (
  user_id             uuid primary key references auth.users (id) on delete cascade,
  warmth              integer not null default 70 check (warmth between 0 and 100),
  humor               integer not null default 45 check (humor between 0 and 100),
  formality           integer not null default 35 check (formality between 0 and 100),
  language            text not null default 'English' check (length(language) between 1 and 40),
  emoji_policy        text not null default 'occasional'
                      check (emoji_policy in ('never', 'occasional', 'frequent')),
  signature           text not null default '' check (length(signature) <= 80),
  custom_instructions text not null default '' check (length(custom_instructions) <= 1000),
  updated_at          timestamptz not null default now()
);

alter table public.ai_personalities enable row level security;

create policy "personalities_select_own"
  on public.ai_personalities for select
  using (auth.uid() = user_id);

create policy "personalities_insert_own"
  on public.ai_personalities for insert
  with check (auth.uid() = user_id);

create policy "personalities_update_own"
  on public.ai_personalities for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "personalities_delete_own"
  on public.ai_personalities for delete
  using (auth.uid() = user_id);

create trigger ai_personalities_set_updated_at
  before update on public.ai_personalities
  for each row execute function public.set_updated_at();
