-- ============================================================================
-- Migration: activity log + notifications
-- ============================================================================

create table public.activity_logs (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users (id) on delete cascade,
  type       text not null check (length(type) between 1 and 64),
  title      text not null check (length(title) between 1 and 200),
  detail     text check (detail is null or length(detail) <= 500),
  created_at timestamptz not null default now()
);

create index activity_logs_user_created_idx on public.activity_logs (user_id, created_at desc);

alter table public.activity_logs enable row level security;

create policy "activity_select_own"
  on public.activity_logs for select
  using (auth.uid() = user_id);

create policy "activity_insert_own"
  on public.activity_logs for insert
  with check (auth.uid() = user_id);

create policy "activity_delete_own"
  on public.activity_logs for delete
  using (auth.uid() = user_id);

-- ---------------------------------------------------------------------------
create table public.notifications (
  id         uuid primary key default gen_random_uuid(),
  user_id    uuid not null references auth.users (id) on delete cascade,
  type       text not null default 'info'
             check (type in ('welcome', 'success', 'warning', 'info')),
  title      text not null check (length(title) between 1 and 200),
  body       text not null check (length(body) between 1 and 1000),
  href       text check (href is null or href ~ '^/[A-Za-z0-9/_-]*$'),
  read       boolean not null default false,
  created_at timestamptz not null default now()
);

create index notifications_user_read_idx on public.notifications (user_id, read);
create index notifications_user_created_idx on public.notifications (user_id, created_at desc);

alter table public.notifications enable row level security;

create policy "notifications_select_own"
  on public.notifications for select
  using (auth.uid() = user_id);

create policy "notifications_insert_own"
  on public.notifications for insert
  with check (auth.uid() = user_id);

create policy "notifications_update_own"
  on public.notifications for update
  using (auth.uid() = user_id)
  with check (auth.uid() = user_id);

create policy "notifications_delete_own"
  on public.notifications for delete
  using (auth.uid() = user_id);
