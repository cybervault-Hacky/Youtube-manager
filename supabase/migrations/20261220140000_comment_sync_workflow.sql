-- ============================================================================
-- Migration: YouTube comment synchronization + AI classification/reply workflow
--
-- comments          + video_id, author_channel_id, published_at (comment date)
--                    + classification (AI: 7 classes), classified_at
--                    + existing_replies (thread replies fetched from YouTube)
--                    + synced_at, status 'skipped'
--                    + unique (user_id, youtube_comment_id) → sync idempotency
-- generated_replies + workflow status (draft/approved/rejected/published)
--                    + published_reply_id (our reply's YouTube comment id)
--                    + unique one published reply per comment → no duplicates
-- ============================================================================

alter table public.comments
  add column video_id text,
  add column author_channel_id text,
  add column published_at timestamptz,
  add column classification text
    check (classification in ('positive', 'question', 'suggestion', 'negative',
                              'spam', 'abusive', 'unclear')),
  add column classified_at timestamptz,
  add column existing_replies jsonb not null default '[]'::jsonb
    check (jsonb_typeof(existing_replies) = 'array'),
  add column synced_at timestamptz;

-- Widen status: skipped = user triaged without a reply.
alter table public.comments drop constraint comments_status_check;
alter table public.comments add constraint comments_status_check
  check (status in ('new', 'replied', 'resolved', 'skipped'));

-- Sync idempotency: one row per YouTube comment per user. Re-syncs update
-- instead of duplicating; the app also relies on this for "already processed".
create unique index comments_user_youtube_uidx
  on public.comments (user_id, youtube_comment_id)
  where youtube_comment_id is not null;

-- List page ordering + filter indexes.
create index comments_user_published_idx on public.comments (user_id, published_at desc);
create index comments_user_status_idx on public.comments (user_id, status);
create index comments_user_classification_idx on public.comments (user_id, classification);

-- ---------------------------------------------------------------------------
-- generated_replies: approval workflow + published-reply dedup guard.
-- ---------------------------------------------------------------------------
alter table public.generated_replies
  add column status text not null default 'draft'
    check (status in ('draft', 'approved', 'rejected', 'published')),
  add column published_reply_id text,
  add column updated_at timestamptz not null default now();

-- A comment can only ever have ONE published reply (application checks first;
-- this index is the database-level backstop against duplicate replies).
create unique index generated_replies_published_uidx
  on public.generated_replies (comment_id)
  where status = 'published';

create index generated_replies_comment_status_idx
  on public.generated_replies (comment_id, status);

create trigger generated_replies_set_updated_at
  before update on public.generated_replies
  for each row execute function public.set_updated_at();
