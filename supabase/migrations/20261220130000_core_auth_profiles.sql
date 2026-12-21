-- ============================================================================
-- Migration: core auth + profiles
-- Creates the per-user profile table, the auto-provisioning trigger that runs
-- on Supabase Auth sign-ups, and Row Level Security so every user can only
-- touch their own row.
-- ============================================================================

-- Shared trigger helper: keeps updated_at honest without app-side clock values.
create or replace function public.set_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

-- ---------------------------------------------------------------------------
-- profiles: one row per auth.users row, created automatically on sign-up.
-- ---------------------------------------------------------------------------
create table public.profiles (
  id                 uuid primary key references auth.users (id) on delete cascade,
  email              text not null check (length(email) between 3 and 254),
  name               text not null default '' check (length(name) <= 120),
  bio                text not null default '' check (length(bio) <= 400),
  timezone           text not null default 'UTC' check (length(timezone) <= 64),
  avatar_hue         integer not null default 350 check (avatar_hue between 0 and 360),
  notification_prefs jsonb not null default
    '{"emailReplies": true, "emailDigest": true, "mentions": true, "productUpdates": false}'::jsonb
    check (jsonb_typeof(notification_prefs) = 'object'),
  created_at         timestamptz not null default now(),
  updated_at         timestamptz not null default now()
);

alter table public.profiles enable row level security;

create policy "profiles_select_own"
  on public.profiles for select
  using (auth.uid() = id);

create policy "profiles_insert_own"
  on public.profiles for insert
  with check (auth.uid() = id);

create policy "profiles_update_own"
  on public.profiles for update
  using (auth.uid() = id)
  with check (auth.uid() = id);

create policy "profiles_delete_own"
  on public.profiles for delete
  using (auth.uid() = id);

create trigger profiles_set_updated_at
  before update on public.profiles
  for each row execute function public.set_updated_at();

-- ---------------------------------------------------------------------------
-- Auto-create a profile whenever a Supabase Auth user is created.
-- SECURITY DEFINER so the trigger can write the profile row while RLS is on.
-- ---------------------------------------------------------------------------
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = ''
as $$
begin
  insert into public.profiles (id, email, name)
  values (
    new.id,
    coalesce(new.email, ''),
    coalesce(new.raw_user_meta_data ->> 'name', '')
  )
  on conflict (id) do nothing;
  return new;
end;
$$;

create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- ---------------------------------------------------------------------------
-- Grants: the `authenticated` role (a signed-in user's JWT) may use these
-- tables — RLS narrows every statement to the caller's own rows. The `anon`
-- role (unauthenticated requests) gets nothing at all.
-- ---------------------------------------------------------------------------
revoke all on schema public from anon;
grant usage on schema public to authenticated;
grant usage on schema public to service_role;
grant select, insert, update, delete on all tables in schema public to authenticated;
grant select, insert, update, delete on all tables in schema public to service_role;
alter default privileges in schema public
  grant select, insert, update, delete on tables to authenticated;
alter default privileges in schema public
  grant select, insert, update, delete on tables to service_role;
