# Youtube-manager

**AI YouTube Manager** — a premium, production-quality SaaS web application where creators
sign up, connect their YouTube channels through Google OAuth, bring their own AI API keys,
and use AI to manage YouTube comments.

> **Your YouTube Channel. Your AI. Your Rules.**

---

## Stack

| Layer      | Technology                                              |
| ---------- | ------------------------------------------------------- |
| Framework  | Next.js 16 (App Router, TypeScript, React 19)           |
| Styling    | Tailwind CSS v4 + bespoke design tokens (dark SaaS)     |
| Typography | Geist Sans / Geist Mono (self-hosted via `geist`)       |
| Icons      | lucide-react                                            |
| Charts     | Custom SVG charts (area, bar, donut) — no chart lib     |
| Database   | Supabase Postgres with Row Level Security (migrations in `supabase/migrations/`) |
| Auth       | Supabase Auth — email/password, Google sign-in, PKCE password recovery |
| Data layer | Async repository (`src/lib/db/queries.ts`) scoped to the caller's user id |
| Secrets    | AES-256-GCM field encryption for API keys/OAuth tokens (ciphertext JSONB) |

## Getting started

```bash
npm install
cp .env.example .env.local   # then fill in values (see below)
npm run dev                  # http://localhost:3000
```

Open the site and either **register** a real account or click
**“Explore the demo dashboard”** on the login page (creates a real local account with
clearly-labelled sample data).

### Environment variables (`.env.local`)

| Variable                        | Purpose                                                         |
| ------------------------------- | --------------------------------------------------------------- |
| `NEXT_PUBLIC_SUPABASE_URL`      | Supabase project URL (Project Settings → API)                   |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Supabase anon/public key — safe for the browser, RLS-guarded    |
| `SUPABASE_SERVICE_ROLE_KEY`     | **Server only.** Bypasses RLS; used solely for account deletion |
| `AUTH_SECRET`                   | Signs OAuth state + encrypts stored keys — `openssl rand -hex 32` |
| `SUPABASE_ENCRYPTION_KEY`       | Optional, separate secret for credential encryption (falls back to `AUTH_SECRET`) |
| `SITE_URL`                      | Public origin used to build OAuth redirect URIs                 |
| `YOUTUBE_CLIENT_ID` / `_SECRET` | Google OAuth client for one-click channel connect (optional)    |
| `OPENAI_API_KEY` / `ANTHROPIC_API_KEY` / `GEMINI_API_KEY` | Optional provider defaults; dashboard keys win |

> **Security rules baked into this codebase:** the service-role key is only ever read in
> `src/lib/supabase/admin.ts` (which imports `server-only`), no `NEXT_PUBLIC_*` secret
> exists, API credentials are stored AES-256-GCM-encrypted (DB CHECK constraints reject
> plaintext shapes), and every query is additionally scoped by `user_id` on top of RLS.

### Supabase project setup (one time)

1. Create a project at [supabase.com](https://supabase.com).
2. Apply the migrations — either:
   - `supabase link --project-ref <ref> && supabase db push`, or
   - paste each file in `supabase/migrations/*.sql` into the SQL editor (in order).
   They create `profiles`, `youtube_channels`, `oauth_tokens`, `ai_providers`,
   `ai_personalities`, `comments`, `generated_replies`, `automation_rules`,
   `automation_jobs`, `activity_logs`, `notifications` — all with RLS enabled and
   per-user policies, plus a trigger that creates each user's `profiles` row on sign-up.
3. Copy `NEXT_PUBLIC_SUPABASE_URL`, `NEXT_PUBLIC_SUPABASE_ANON_KEY`, and
   `SUPABASE_SERVICE_ROLE_KEY` into `.env.local`.
4. **Email sign-ups:** Authentication → Providers → Email is on by default. For local
   development, disable "Confirm email" so new accounts get an immediate session.
5. **Google sign-in:** Authentication → Providers → Google — create OAuth credentials in
   [Google Cloud Console](https://console.cloud.google.com/apis/credentials), set the
   redirect URI `https://<project>.supabase.co/auth/v1/callback`, paste client id/secret
   into Supabase. Then add `http://localhost:3000/auth/callback` and
   `http://localhost:3000/reset-password` under Authentication → URL Configuration.
   (For `supabase start` local dev, wire `SUPABASE_AUTH_GOOGLE_CLIENT_ID/SECRET` as
   described in `supabase/config.toml`.) No Google credentials live in this codebase —
   the login page's Google button simply redirects through Supabase's `/authorize`.
6. **YouTube connect (optional):** Google OAuth client with redirect
   `{SITE_URL}/api/youtube/oauth/callback` → set `YOUTUBE_CLIENT_ID`/`_SECRET`.
   The flow requests the minimal scopes (`youtube.readonly` +
   `youtube.force-ssl`), encrypts refresh tokens at rest, refreshes
   access tokens automatically, and revokes the grant on disconnect.
   Preparing for Google's OAuth verification (scope justifications, consent
   screen fields, restricted-API audit checklist):
   **[docs/google-oauth-verification.md](docs/google-oauth-verification.md)**.

Until Supabase is configured, the app stays browsable but login/register/forgot-password
show an explicit setup banner and every protected route redirects to `/login?setup=1` —
never a silent failure or mock session.

## Feature map

**Public pages** — Landing, Features, Pricing, Privacy, Terms, Login, Registration.
(All navigation is real; header shows *Dashboard* when you are signed in.)

**Dashboard** (auth-gated, 10 pages):

| Page                 | What it does                                                        |
| -------------------- | ------------------------------------------------------------------- |
| Overview             | Live stats, activity chart, sentiment donut, setup checklist        |
| My YouTube Channels  | Google OAuth connect flow, manual add, remove                       |
| Comment Manager      | YouTube comment sync, 7-class AI triage, approval-queue workflow    |
| AI Personality       | Presets (friendly/funny/professional/casual/custom), reply length,  |
|                      | emoji, language + auto-detect, slang/variety toggles, per-channel   |
|                      | profiles, and a REAL live AI reply preview                          |
| Automation Settings  | Live engine status, emergency stop, mode selector, category rules,  |
|                      | sync interval, min delay, retries, caps, quiet hours                |
| Analytics            | All-time totals + daily activity chart, channel & video tables —     |
|                      | every figure computed from actual DB records (no sample data)        |
| AI API Settings      | Add/remove OpenAI, Anthropic, Gemini keys (encrypted, masked)       |
| Activity History     | Server-side paginated audit trail with date, channel, category and   |
|                      | search filters + loading/empty/error states                         |
| Notifications        | In-app inbox with mark-read and deep links                          |
| Account Settings     | Profile, password change, notification prefs, account deletion      |

**API routes** (`src/app/api/**`) — Supabase auth (register, login, logout, demo,
Google sign-in, password reset), channels (add/remove/disconnect), comments
(YouTube Data API sync with pagination, server-side search/filter, AI 7-class
classification, draft/approve/reject/publish reply workflow with duplicate
guards, AI reply generation and YouTube reply posting with auto token refresh),
AI keys, personality (scoped GET/PUT/DELETE per account + per channel, and
`POST /api/personality/preview` — a real, unsaved AI generation with the
current settings), automation (settings + live status, `POST /tick` engine
run, `POST /emergency` kill switch), per-channel engine switch (`PATCH
/api/channels/[id]`), analytics (`GET /api/analytics` — exact head-count
totals, day-bucketed activity, channel/video tables computed from real
rows with a `truncated` flag), activity (`GET /api/activity` — server-side
`page`/`pageSize` pagination with `type` prefix, `channelId`, `from`/`to`
and `q` search), notifications, account
(profile/password/deletion), YouTube OAuth URL/callback/config.

## Honest-by-design behaviour

- **No fake buttons.** Every control either performs a real action (persisted through the
  API) or clearly states what is missing (e.g. “Connect (not configured)” with setup steps).
- **Sample data is labelled — analytics never uses it.** Comment Manager's demo comments
  carry `sample` / `preview` badges and an explanatory banner; the Analytics page and
  Activity History show only actual database records (preview rows are excluded from
  every statistic) with loading, empty and error states.
- **Real integrations, real errors.** AI drafts call the provider with your key; network or
  auth failures surface as explicit errors instead of pretend success. The YouTube OAuth
  flow builds the genuine Google authorization URL and exchanges the code server-side.
- **Comments come from YouTube, never from us.** The sync reads your channel's uploads and
  comment threads through the official Data API and stores exactly what Google returned;
  quota exhaustion, disabled comments and revoked grants are reported verbatim. Replies are
  never published during AI generation unless automatic mode is explicitly enabled.
- **Personality settings are real and scoped.** Profiles are stored per user and
  per channel (channel override → account default → built-in), every generation
  path compiles them into the system prompt — and the live preview calls the
  actual AI provider with your key, saving and publishing nothing. Safety rules
  (no spam, no abusive content, no invented facts) are unconditional in every
  prompt and cannot be toggled off.
- **The automation engine is a real background job queue.** Sync/classify/draft/publish
  work runs as durable `automation_jobs` rows drained by a server-side scheduler
  (`src/instrumentation.ts`) — never browser timers, so closing a tab cannot pause or
  duplicate automation. New users default to the approval queue; fully automatic
  publishing requires an explicit opt-in, respects per-category rules, spam/abusive
  review, daily caps, quiet hours and a minimum gap between replies, and every publish
  re-checks eligibility (no duplicates, never replies to disabled/unavailable comments).
  The emergency stop freezes all engine activity, and the dashboard shows live queue
  depths, the scheduler state and the latest engine error verbatim.

## Project structure

```
src/
├── app/
│   ├── (marketing)/        # landing, features, pricing, privacy, terms
│   ├── (auth)/             # login, register (split-screen shell)
│   ├── dashboard/          # 10 dashboard pages (server components + guards)
│   └── api/                # REST route handlers
├── components/
│   ├── ui/                 # button, card, fields, switch, modal, toast…
│   ├── charts/             # custom SVG area/bar/donut charts
│   ├── marketing/          # header, footer, FAQ, pricing tiers
│   ├── auth/               # login & register forms
│   └── dashboard/          # chrome (sidebar/topbar) + page components
└── lib/
    ├── supabase/           # config, server/browser/admin clients
    ├── db/                 # types + async repository (queries.ts) + activity
    ├── auth/               # getAuthUser / requirePageUser / requireApiUser
    ├── ai/providers.ts     # OpenAI / Anthropic / Gemini client
    ├── youtube/oauth.ts    # Google OAuth 2.0 + YouTube Data API
    ├── crypto.ts           # AES-256-GCM encryption + OAuth state signing
    └── preview.ts          # labelled sample content
src/proxy.ts                # Next 16 middleware: session refresh + route guard
supabase/migrations/*.sql   # schema + RLS policies (the source of truth)
```

## Security model

- **RLS everywhere.** Every table has row policies of the form
  `auth.uid() = user_id`; the app *also* filters by `user_id` in
  `src/lib/db/queries.ts` (defence in depth). Anonymous connections get no rows.
- **Session validation.** `getAuthUser()` calls Supabase `auth.getUser()`, which
  verifies the JWT with the Auth server — a tampered cookie yields no user. Page
  guards redirect to `/login`; API routes answer 401. `src/proxy.ts` additionally
  refreshes expired sessions and blocks `/dashboard` without one.
- **No plaintext secrets.** API keys and OAuth tokens are AES-256-GCM encrypted
  before insert; `CHECK` constraints (`iv/tag/data` shape) make plaintext writes
  fail at the database. The service-role key exists only server-side.
- **Validated input.** All API routes validate payloads (`src/lib/validation.ts`)
  and respond 400 with field-level errors.
- **Account deletion** requires typing `DELETE` + your email, then removes data
  and calls the GoTrue admin API (`auth/v1/admin/users/{id}`) with the
  service-role key.

## Testing

```bash
npm test                    # runs all eight suites below
npm run test:rls            # PGlite: applies the real migrations, impersonates
                            # two users + anon, and asserts cross-user isolation,
                            # anon denial, and plaintext-rejection CHECKs
npm run test:auth           # boots a local GoTrue/PostgREST-compatible stub and
                            # the real app: register, login, logout, session
                            # persistence, password reset, Google callback, and
                            # two-user API data isolation
npm run test:youtube        # local Google OAuth/YouTube API stub + real app:
                            # consent URL/scope minimality, state validation,
                            # encrypted token storage, refresh + revocation,
                            # channel import (avatar/ID/subs) and honest errors
npm run test:ai             # OpenAI/Gemini/Anthropic adapter: save/mask/test
                            # keys, error taxonomy, header-only auth, bundle scan
npm run test:comments       # YouTube comment sync (threads/replies/pagination),
                            # 7-class AI classification, approve/publish workflow,
                            # duplicate-reply guards, quota errors, activity log
npm run test:automation     # background engine: scheduled sync → classify → draft
                            # queue, emergency stop, explicit auto-publish opt-in,
                            # min delay / caps / category rules / per-channel switch,
                            # AI retry exhaustion + surfaced errors, status HTML
npm run test:personality    # per-user/per-channel personality scoping, presets,
                            # reply settings, REAL live preview prompt content
                            # (safety + language + length rules), honest errors
npm run test:analytics      # analytics from real records only (totals, daily
                            # buckets, channel/video tables), activity filters
                            # (type/channel/date/search) + pagination clamping,
                            # api.error events, no-sample-charts page checks
```

The suites run against a real hosted project automatically when
`NEXT_PUBLIC_SUPABASE_URL`/`NEXT_PUBLIC_SUPABASE_ANON_KEY` point at one
(`RUN_LIVE_SUPABASE=1`); otherwise they use the local stub. **No mock
authentication exists in `src/`** — the stub lives in `tests/` and only stands
in for Supabase's own servers.

## Scripts

```bash
npm run dev        # development server
npm run build      # production build (type-checks)
npm run start      # serve the production build
npm run typecheck  # tsc --noEmit
npm test           # all suites (RLS + auth + YouTube OAuth + AI + comments + automation + personality + analytics)
```

## License

See repository owners. YouTube and Google are trademarks of Google LLC; this project is
not affiliated with Google or YouTube.
