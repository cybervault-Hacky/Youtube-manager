-- ============================================================================
-- Migration: AI key connection status
-- "Test connection" results are persisted so the AI Settings page can show a
-- live status per key. last_error holds a scrubbed, provider-safe message
-- (never the key itself — CHECK caps its length; the app additionally strips
-- any accidental key material before writing).
-- ============================================================================

alter table public.ai_providers
  add column status text not null default 'untested'
    check (status in ('untested', 'ok', 'error')),
  add column last_test_at timestamptz,
  add column last_error text
    check (last_error is null or length(last_error) <= 500);

comment on column public.ai_providers.status is
  'Connection test result: untested | ok | error (never contains key material).';
