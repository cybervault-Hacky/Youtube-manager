# Google OAuth Verification Preparation — AI YouTube Manager

This document prepares the project for Google's **OAuth app verification** and
**YouTube Data API restricted-scope review**. Everything the *code* can do is
already done (see "Ready in code" below); the remaining items are console/
brand tasks for the project owner.

---

## 1. App identity (fill in before submitting)

| Field | Value to use | Where |
| --- | --- | --- |
| App name | `AI YouTube Manager` | Google Cloud Console → OAuth consent screen |
| User support email | *(owner's email)* | OAuth consent screen |
| App logo | *(512×512 PNG)* | OAuth consent screen |
| Homepage | `{SITE_URL}` (public landing page) | OAuth consent screen |
| Privacy policy | `{SITE_URL}/privacy` | OAuth consent screen (required) |
| Terms of service | `{SITE_URL}/terms` | OAuth consent screen |
| Authorized domains | the registrable domain of `SITE_URL` | OAuth consent screen |
| Scopes | `youtube.readonly`, `youtube.force-ssl` | OAuth consent screen |

The privacy policy already discloses: which Google scopes we request, what we
store (channel metadata, encrypted tokens), Limited Use compliance, revocation
(`myaccount.google.com/permissions`), and deletion behaviour
(`src/app/(marketing)/privacy/page.tsx`, section 4).

## 2. OAuth client configuration

- **Client type:** Web application.
- **Authorized redirect URI(s)** — must match the callback exactly:
  - `https://<your-domain>/api/youtube/oauth/callback`
  - `http://localhost:3000/api/youtube/oauth/callback` (development)
- The app builds the consent URL at
  `src/lib/youtube/oauth.ts → buildAuthUrl()` pointing at
  `https://accounts.google.com/o/oauth2/v2/auth` — this URL is **not
  overridable**, so users can never be sent anywhere but Google's official
  consent screen.
- The app never asks for a Google password; credentials are only entered on
  Google's own pages.

## 3. Scope justification (for the audit form)

| Scope | Why the app needs it | Where it's used | Data accessed |
| --- | --- | --- | --- |
| `youtube.readonly` | List the channels the signed-in user owns so they can be connected to the workspace | `fetchMyChannels()` → `GET /youtube/v3/channels?mine=true` (called from `/api/youtube/oauth/callback`) | Channel id, title, handle, avatar URL, subscriber count (public channel metadata only) |
| `youtube.force-ssl` | Post the reply comments the user explicitly approves in the Comment Manager | `postYouTubeReply()` → `POST /youtube/v3/comments` (called from `/api/comments/[id]/reply`) | Comments the user writes on their own videos |

- **No other scopes are requested.** `include_granted_scopes` is *not* used, so
  the consent screen asks only for the two above.
- `access_type=offline` is requested because the product stores a **refresh
  token** so the user doesn't have to re-authorize daily; refresh tokens are
  AES-256-GCM encrypted at rest (`oauth_tokens` table, CHECK-constrained to
  ciphertext shape) and are revoked when the user disconnects
  (`revokeToken()` → `POST {token-origin}/revoke`).

## 4. Restricted API: YouTube Data API v3

YouTube Data API is a **restricted** API. During verification Google asks for:

1. **Screen recording** of the complete OAuth flow: connect → consent screen
   (showing the exact scopes) → channel appearing in the dashboard →
   disconnect → grant disappearing at `myaccount.google.com/permissions`.
2. **Justification** of `youtube.force-ssl` (comment posting) — use the table
   in §3; the reply flow is user-initiated, per-comment, and shown in the UI.
3. **Privacy policy URL** live and matching the console entry (§1).
4. **Data-handling questionnaire** — answers aligned with our privacy policy:
   - What user data: channel metadata (id/title/avatar/subs), encrypted OAuth
     tokens, comments the user manages. No Google passwords ever.
   - Where stored: Supabase Postgres, encrypted tokens (AES-256-GCM), RLS
     per-user isolation.
   - Deletion: `DELETE /api/account` (full wipe + auth-user deletion) and
     per-channel disconnect revokes the grant.
   - Transfer: only to the AI provider the user configures (documented).

## 5. Verification lifecycle notes

- **Testing phase:** add test users under *Audience → Testing*. Test users see
  the consent screen normally; everyone else sees "Google hasn't verified this
  app" — this is Google's interstitial, not an app error. The app must never
  fake success around it: our callback surfaces `access_denied` (user or
  Google declined) as an explicit error banner on the Channels page.
- **Publishing:** remove the app from Testing, submit the verification form
  with the screen recording + scope justifications.
- **Post-verification:** monitor the OAuth consent screen "Verification
  status" and the YouTube Data API quota page; verification can be re-audited
  if scopes change — any new scope must be added to `YOUTUBE_SCOPES` **and**
  this document in the same PR.

## 6. Ready in code (already shipped)

- [x] Official consent screen only (`accounts.google.com`, hardcoded)
- [x] Minimal scope set, documented per-scope (`YOUTUBE_SCOPES`)
- [x] Authorization-code exchange on the server with client secret
      (`/api/youtube/oauth/callback`)
- [x] CSRF state: HMAC-signed, httpOnly, SameSite=Lax, 10-minute, single-use
      cookie **bound to the user id that started the flow**
- [x] Refresh-token storage encrypted (AES-256-GCM) with DB CHECK rejecting
      plaintext; access tokens auto-refreshed with rotation
      (`src/lib/youtube/tokens.ts`)
- [x] `invalid_grant` → channel marked *Pending sync* + notification asking
      to reconnect (no silent failures)
- [x] Disconnect revokes the grant at Google before deleting local records
- [x] Honest errors everywhere: missing credentials → setup panel (no dead
      button); declined consent → `access_denied` banner; exchange/API
      failures → `exchange_failed` banner; no simulated successes
- [x] Multiple channels per user (all owned channels imported, deduped by
      channel id)
- [x] Privacy policy + terms live, Limited Use disclosure included
- [x] Integration tests (`tests/youtube-oauth.test.mjs`) cover state
      validation, scope minimality, encrypted token storage, refresh flow,
      revocation-on-disconnect and honest failure paths

## 7. Owner TODO (cannot be done from code)

1. Create the OAuth client in Google Cloud Console and enable
   **YouTube Data API v3**.
2. Fill the consent-screen fields in §1 (support email, logo, domains).
3. Record the verification screen video (§4.1).
4. Submit the verification form after moving the app out of *Testing*.
