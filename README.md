# AI YouTube Manager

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
**“Explore the demo dashboard”** on the login page. The demo creates a real Supabase
account whose workspace is seeded once with a *Sample Channel (demo)* carrying
`preview`-flagged sample comments — badged everywhere, excluded from analytics, and
refused by the automation engine, so nothing fake can ever be mistaken for live data.

### Environment variables (`.env.local`)

| Variable                        | Purpose                                                         |
| ------------------------------- | --------------------------------------------------------------- |
| `NEXT_PUBLIC_SUPABASE_URL`      | Supabase project URL (Project Settings → API)                   |
| `NEXT_PUBLIC_SUPABASE_ANON_KEY` | Supabase anon/public key — safe for the browser, RLS-guarded    |
| `SUPABASE_SERVICE_ROLE_KEY`     | **Server only.** Bypasses RLS; used only for account deletion   |
|                                | (GoTrue admin) and the background scheduler, which enumerates    |
|                                | due engines then writes strictly scoped per user                 |
| `AUTH_SECRET`                   | Signs OAuth state + encrypts stored keys — `openssl rand -hex 32` |
| `SUPABASE_ENCRYPTION_KEY`       | Optional, separate secret for credential encryption (falls back to `AUTH_SECRET`) |
| `SITE_URL`                      | Public origin used to build OAuth redirect URIs                 |
| `YOUTUBE_CLIENT_ID` / `_SECRET` | Google OAuth client for one-click channel connect (optional)    |
| `AUTOMATION_TICK_MS`           | Background engine interval in ms (`0` disables the in-process    |
|                                | scheduler; default `30000`)                                      |
| `CRON_SECRET`                  | Shared secret for `POST /api/automation/cron` (platform cron).   |
|                                | `openssl rand -hex 32`; unset disables the endpoint (503)        |
| `AUTOMATION_STALE_LOCK_MS`     | Stale-job recovery threshold in ms (default `300000`) — see      |
|                                | "Background automation" below                                    |
| `AUTH_RATE_LIMIT_MAX`          | Login/register rate limit per IP per window (default `20`) — see  |
|                                | "Rate limiting" below                                            |
| `AUTH_RATE_LIMIT_WINDOW_MS`    | Rate-limit window in ms (default `60000`)                        |

> **There are no provider API keys in the environment.** AI keys are added per user
> from the AI API Settings dashboard, stored AES-256-GCM encrypted, and decrypted
> only in-memory for a single server-side call. `OPENAI_BASE_URL` / `GEMINI_BASE_URL`
> / `ANTHROPIC_BASE_URL` exist solely as test-suite endpoint overrides and must never
> be set in production.
>
> **AI provider setup (production):** the user supplies their own key in
> Dashboard → **AI & keys** — for Gemini use a Google AI Studio key
> (`https://aistudio.google.com/apikey`, models `gemini-2.5-flash` /
> `gemini-2.0-flash`), for OpenAI `gpt-4o-mini`, or Groq `llama-3.3-70b-versatile`.
> The app works without any AI key (reply generation explains what is missing).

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
- **Sample data exists only in the demo — and is labelled everywhere.** Real channels
  never receive sample comments: connecting a channel syncs exactly what YouTube
  returned. The demo workspace's `preview`-flagged rows carry `sample` badges and an
  explanatory banner, are excluded from every statistic, and the engine refuses to
  process them. Analytics and Activity History show only actual database records with
  loading, empty and error states.
- **Honest pricing.** Payment processing is not connected yet: the pricing surfaces
  say so plainly, no payment details are collected, and every account currently has
  full access.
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

## Production deployment

### Prerequisites

- **Node.js 20+** and npm.
- A **Supabase project** (hosted) — auth, Postgres, storage of all app data.
- Optional but recommended: a **Google Cloud project** for YouTube channel connect,
  and a separate Google OAuth client for “Sign in with Google” (configured inside
  Supabase, not in this app).

### 1. Environment

```bash
cp .env.example .env.local
openssl rand -hex 32   # generate AUTH_SECRET (repeat for SUPABASE_ENCRYPTION_KEY)
```

Fill every required value (see the table above). For production, additionally:

| Variable            | Production value                                                  |
| ------------------- | ----------------------------------------------------------------- |
| `SITE_URL`          | Your public origin, e.g. `https://app.example.com` (no trailing slash) — OAuth redirect URIs are built from it |
| `AUTOMATION_TICK_MS`| `30000` (default) runs Path A (in-process interval — single instance only). Set `0` when using Path B (platform cron) instead; the dashboard shows scheduler state honestly either way |
| `CRON_SECRET`| Required for Path B: a long random secret (`openssl rand -hex 32`) that the platform cron sends as `Authorization: Bearer <secret>` to `POST /api/automation/cron` |
| `AUTOMATION_STALE_LOCK_MS`| Optional. `300000` (5 min) default — how long a `running` job lock may be untouched before recovery requeues it |
| `AUTH_RATE_LIMIT_MAX` / `_WINDOW_MS`| Optional. `20` requests per `60000` ms per IP per auth route (in-memory, per instance — see "Rate limiting") |
| `SUPABASE_SERVICE_ROLE_KEY` | Required in production — account deletion and the scheduler both depend on it |
| `YOUTUBE_*` test overrides | **Leave unset.** `YOUTUBE_OAUTH_TOKEN_URL` / `YOUTUBE_API_BASE_URL` / `*_BASE_URL` are integration-test hooks only |

### 2. Database migrations

The schema (tables + RLS policies + triggers) lives in `supabase/migrations/*.sql`
and is the source of truth. Apply them in filename order, either:

```bash
supabase link --project-ref <project-ref>
supabase db push
```

…or paste each file into the Supabase SQL editor top-to-bottom. Re-applying is not
required — future schema changes ship as new timestamped migration files.

### 3. Supabase Auth configuration

1. **Email/password** (Authentication → Providers → Email): on by default. For
   production decide whether *Confirm email* is on (recommended) — the demo account
   requires confirmations **off** (it signs up with a fixed password and expects an
   immediate session).
2. **Google sign-in** (Authentication → Providers → Google):
   - In [Google Cloud Console](https://console.cloud.google.com/apis/credentials)
     create an **OAuth client ID (Web application)** with redirect URI
     `https://<project-ref>.supabase.co/auth/v1/callback`.
   - Paste client id/secret into Supabase → Authentication → Providers → Google.
   - Supabase → Authentication → URL Configuration: allow
     `https://YOUR-DOMAIN/auth/callback` and `https://YOUR-DOMAIN/reset-password`.

### 4. YouTube channel connect (optional, per user)

One Google OAuth client used by the app itself (server-side code exchange):

1. Google Cloud Console → **OAuth client ID (Web application)** → authorized
   redirect URI: `https://YOUR-DOMAIN/api/youtube/oauth/callback`
   (+ `http://localhost:3000/api/youtube/oauth/callback` for development).
2. Set `YOUTUBE_CLIENT_ID` / `YOUTUBE_CLIENT_SECRET` in the server environment.
3. Scopes requested are exactly `youtube.readonly` + `youtube.force-ssl`
   (justification checklist: [docs/google-oauth-verification.md](docs/google-oauth-verification.md)).
   Unconfigured credentials are surfaced honestly in the UI (“Connect (not
   configured)”) — the flow never pretends to succeed.

### 5. Build & run

```bash
npm ci
npm run build        # production build (type-checks)
npm start            # serves on PORT (default 3000)
```

Reverse-proxy/TLS termination is the platform's job. Recommended response headers
(`X-Frame-Options`, `X-Content-Type-Options`, `Referrer-Policy`,
`Permissions-Policy`) are already sent by `next.config.ts`; add HSTS and a CSP at
your edge if your platform doesn't.

### 6. Background automation — choose one scheduler

The engine can be driven two ways; both run the same code and respect the
emergency stop:

1. **In-process interval (Path A)** — set `AUTOMATION_TICK_MS` (default
   `30000`; `0` turns it off). Ticks run inside the Next server via
   `src/instrumentation.ts`. Use with a **single server instance** only.
2. **Platform cron (Path B, serverless-friendly)** — set `CRON_SECRET`, set
   `AUTOMATION_TICK_MS=0`, and point the host's scheduler at the endpoint
   every minute:

   ```
   POST /api/automation/cron
   Authorization: Bearer <CRON_SECRET>     # or: x-cron-secret: <CRON_SECRET>
   ```

   Without `CRON_SECRET` the endpoint answers `503` with setup instructions;
   a wrong secret answers `401` (constant-time comparison). Success answers
   `200 {ok, users, skipped, lastTickAt}` — `users` = accounts ticked,
   `skipped` = another pass was already running (overlap guard).

   **Configuration examples:**
   - **Vercel** — `vercel.json`:
     `{"crons":[{"path":"/api/automation/cron","schedule":"* * * * *"}]}`;
     add `CRON_SECRET` to project environment variables (Vercel forwards it
     as the `Authorization` header).
   - **GitHub Actions** — `schedule: cron: "* * * * *"` + `curl -fsS -X POST
     -H "Authorization: Bearer $CRON_SECRET" $SITE_URL/api/automation/cron`
     with `CRON_SECRET` stored as a repository secret.
   - **Linux / systemd timer / crontab** — the same `curl` every minute.

   **Emergency stop:** the pass skips users with `emergency_stop = true`
   (enumeration filter) and every handler re-checks the flag, so the
   dashboard's Stop button halts processing on this path too. The dashboard
   **Run now** button and `POST /api/automation/tick` (session-authenticated)
   remain available for manual runs.

### Stale-job recovery

Jobs are claimed with a `locked_at` timestamp. If a worker dies mid-job the
lock goes stale: on every tick (interval **or** cron) jobs whose `running`
claim is older than `AUTOMATION_STALE_LOCK_MS` (default 5 min) are
recovered — returned to `pending` for another attempt, or moved to `failed`
when their retry budget is already spent. Recovery never steals a healthy
claim (the transition re-checks status **and** the exact lock it observed)
and is recorded in the activity log as **Recovered**.

### Rate limiting

`POST /api/auth/login` and `POST /api/auth/register` are throttled per
client IP and route with an in-memory fixed window (default **20 requests
per 60 s**, tunable via `AUTH_RATE_LIMIT_MAX` / `AUTH_RATE_LIMIT_WINDOW_MS`).
Exceeding it returns `429` with a `Retry-After` header and a generic
message that never reveals whether an email address exists; the counter
runs before any credential handling. Password reset keeps its own separate
throttle, so the three flows never interfere with each other.

**Limitations of in-memory limiting:** state lives in one server process —
it resets on restart and is **not shared across instances**. Under
multi-instance (or serverless) hosting each instance enforces the limit
independently, so a determined attacker can spread requests across
instances. Treat it as an inner layer: keep an outer one — platform/edge
rate limiting (CDN, WAF, Vercel/Cloudflare rules) and/or Supabase
GoTrue's built-in authentication rate limits.

### 7. Pre-launch checklist

- [ ] `npm test` — all eleven suites green (see Testing).
- [ ] `npm run typecheck` and `npm run build` clean.
- [ ] Migrations applied; every table has RLS enabled (verified by the RLS suite).
- [ ] `AUTH_SECRET` is a real `openssl rand -hex 32` value (never the example).
- [ ] `SITE_URL` matches the public origin; both OAuth redirect URIs registered.
- [ ] Service-role key present server-side only (never `NEXT_PUBLIC_*`).
- [ ] Background scheduler state visible on Automation Settings shows *running*.
- [ ] Manual smoke test with real credentials (see below).

### Verification status — what is and isn't proven

Honest scope of the evidence in this repository:

| Verified by the automated suite (runs the **real production build** against local protocol stubs) | Requires real credentials / real APIs — **not yet exercised in this repo** |
| --- | --- |
| Register / login / logout / sessions / password reset / Google callback wiring | Live Supabase project round-trip (stubs mimic GoTrue/PostgREST wire protocol) |
| RLS isolation, anon denial, plaintext-secret CHECKs (PGlite + real migrations) | Google’s real consent screen + token endpoint behaviour beyond documented protocol |
| YouTube OAuth state/nonce validation, token exchange/refresh/revocation logic | A real Google account connecting a real channel end-to-end |
| AI adapters: request shape, error taxonomy, masking, key encryption | Real OpenAI / Anthropic / Gemini billing, quota and model responses |
| Comment sync, classification, approve/publish, duplicate guards, engine rules | Publishing a real reply to a real YouTube comment |
| Analytics/activity totals, filters, pagination; emergency stop; personality prompts | The cron endpoint against a real hosting scheduler with a real `CRON_SECRET` |
| Stale-job recovery, concurrent claim guards, retry exhaustion, cron auth (401/503/200), emergency stop on cron path | Recovery timing against a real Postgres deployment (stubs mimic the wire protocol) |

Run the manual smoke test with real credentials before announcing launch: sign in
with Google, connect a real channel, sync comments, generate one draft with a real
AI key, approve and publish one reply, then trigger and clear the emergency stop.
Anything that fails there is a bug — do not ship until it passes.

## Testing

```bash
npm test                    # runs all eleven suites below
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
npm run test:recovery       # stale-job recovery (configurable timeout, retry
                            # limits, healthy claims never stolen), concurrent
                            # claiming, cron endpoint auth (401/503/200),
                            # retry exhaustion, emergency stop on the cron path
npm run test:keywords       # keyword/blocked-word textarea parsing (commas,
                            # newlines, words containing "n", mixed input)
npm run test:ratelimit      # login/register rate limiting: normal requests,
                            # 429 + Retry-After, window retry, per-IP and
                            # per-route isolation, password reset untouched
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
