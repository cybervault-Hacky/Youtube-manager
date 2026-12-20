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
| Persistence| JSON document store behind a repository layer (dev)     |
| Auth       | Signed httpOnly session cookies, scrypt password hashing |
| Secrets    | AES-256-GCM field encryption for API keys/OAuth tokens  |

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

| Variable                 | Purpose                                                        |
| ------------------------ | -------------------------------------------------------------- |
| `AUTH_SECRET`            | Signs sessions and encrypts stored keys — `openssl rand -hex 32` |
| `SITE_URL`               | Public origin used to build the OAuth redirect URI             |
| `YOUTUBE_CLIENT_ID`      | Google OAuth client id (enables one-click channel connect)     |
| `YOUTUBE_CLIENT_SECRET`  | Google OAuth client secret                                     |

**Google setup:** create credentials at
[console.cloud.google.com/apis/credentials](https://console.cloud.google.com/apis/credentials),
add scope `youtube.readonly` + `youtube.force-ssl`, and register the redirect URI
`{SITE_URL}/api/youtube/oauth/callback`. Until these are set, the Channels page shows
exact setup instructions instead of a dead button.

## Feature map

**Public pages** — Landing, Features, Pricing, Privacy, Terms, Login, Registration.
(All navigation is real; header shows *Dashboard* when you are signed in.)

**Dashboard** (auth-gated, 10 pages):

| Page                 | What it does                                                        |
| -------------------- | ------------------------------------------------------------------- |
| Overview             | Live stats, activity chart, sentiment donut, setup checklist        |
| My YouTube Channels  | Google OAuth connect flow, manual add, remove                       |
| Comment Manager      | Triage inbox, AI draft generation, reply composer, resolve/copy     |
| AI Personality       | Warmth/humor/formality sliders, emoji policy, custom instructions   |
| Automation Settings  | Review-before-send, auto-reply, caps, quiet hours, keyword gates    |
| Analytics            | Live activity metrics + clearly-labelled sample engagement previews |
| AI API Settings      | Add/remove OpenAI, Anthropic, Gemini keys (encrypted, masked)       |
| Activity History     | Filterable audit trail of every workspace action                    |
| Notifications        | In-app inbox with mark-read and deep links                          |
| Account Settings     | Profile, password change, notification prefs, account deletion      |

**API routes** (`src/app/api/**`) — auth, channels, comments (+ AI reply generation and
YouTube posting), AI keys, personality, automation, activity, notifications, account,
YouTube OAuth URL/callback.

## Honest-by-design behaviour

- **No fake buttons.** Every control either performs a real action (persisted through the
  API) or clearly states what is missing (e.g. “Connect (not configured)” with setup steps).
- **Sample data is labelled.** Comment Manager and engagement analytics show `sample` /
  `preview` badges and an explanatory banner until a real channel is connected.
- **Real integrations, real errors.** AI drafts call the provider with your key; network or
  auth failures surface as explicit errors instead of pretend success. The YouTube OAuth
  flow builds the genuine Google authorization URL and exchanges the code server-side.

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
    ├── store/              # db.ts (store) + queries.ts (repository API)
    ├── auth/               # session cookies, scrypt password hashing
    ├── ai/providers.ts     # OpenAI / Anthropic / Gemini client
    ├── youtube/oauth.ts    # Google OAuth 2.0 + YouTube Data API
    ├── crypto.ts           # AES-256-GCM field encryption
    └── preview.ts          # labelled sample content
prisma/schema.prisma        # ready-to-use schema for Postgres migration
```

## Moving to a real database

All data access flows through `src/lib/store/queries.ts`. To switch to Postgres:

1. `npm i prisma @prisma/client && npx prisma init`
2. Use `prisma/schema.prisma` (already included, field-for-field parity).
3. Re-implement `queries.ts` against Prisma — no feature code changes.

## Scripts

```bash
npm run dev        # development server
npm run build      # production build (type-checks)
npm run start      # serve the production build
npm run typecheck  # tsc --noEmit
```

## License

See repository owners. YouTube and Google are trademarks of Google LLC; this project is
not affiliated with Google or YouTube.
