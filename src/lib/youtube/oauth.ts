/**
 * Google OAuth 2.0 + YouTube Data API v3 integration.
 *
 * Security properties:
 *  - Always redirects to Google's official consent screen (accounts.google.com
 *    is never overridden — only the token/API endpoints have test hooks).
 *  - Requests the minimal scope set: youtube.readonly (channels.list,
 *    commentThreads read) + youtube.force-ssl (comments.insert replies).
 *  - Authorization codes are exchanged server-side with the client secret;
 *    the browser never sees a token.
 *  - Offline access (`access_type=offline`) yields refresh tokens, which are
 *    stored AES-256-GCM encrypted (see saveChannelTokens + DB CHECK).
 *  - `refreshAccessToken` rotates short-lived access tokens and handles
 *    `invalid_grant` (revoked/expired grants) as an explicit reconnect case.
 *
 * Test hooks: YOUTUBE_OAUTH_TOKEN_URL / YOUTUBE_API_BASE_URL override the
 * Google endpoints for integration tests only (defaults are the official
 * Google URLs; the consent screen URL itself is not overridable).
 */

/** Minimal scopes — see docs/google-oauth-verification.md for justification. */
export const YOUTUBE_SCOPES = [
  "https://www.googleapis.com/auth/youtube.readonly",
  "https://www.googleapis.com/auth/youtube.force-ssl",
];

const SCOPE_PARAM = YOUTUBE_SCOPES.join(" ");

export function getYouTubeConfig(): { configured: boolean; clientId?: string } {
  const clientId = process.env.YOUTUBE_CLIENT_ID;
  const clientSecret = process.env.YOUTUBE_CLIENT_SECRET;
  const configured = Boolean(clientId && clientSecret);
  return { configured, clientId: configured ? clientId : undefined };
}

/** Official Google OAuth 2.0 authorization endpoint — never overridden. */
const CONSENT_URL = "https://accounts.google.com/o/oauth2/v2/auth";

/** Token endpoint (test-overridable; defaults to Google's official URL). */
function tokenEndpoint(): string {
  return process.env.YOUTUBE_OAUTH_TOKEN_URL || "https://oauth2.googleapis.com/token";
}

/** YouTube Data API v3 base (test-overridable; defaults to Google's official URL). */
export function apiBase(): string {
  return (process.env.YOUTUBE_API_BASE_URL || "https://www.googleapis.com").replace(/\/$/, "");
}

/** Google's token revocation endpoint, derived from the token endpoint origin. */
function revokeEndpoint(): string {
  const url = new URL(tokenEndpoint());
  return `${url.origin}/revoke`;
}

export function buildAuthUrl(params: {
  clientId: string;
  redirectUri: string;
  state: string;
}): string {
  const url = new URL(CONSENT_URL);
  url.searchParams.set("client_id", params.clientId);
  url.searchParams.set("redirect_uri", params.redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", SCOPE_PARAM);
  // Offline access so we can store a refresh token (requirement) and keep
  // posting replies without re-prompting. Consent is forced so Google always
  // returns a refresh_token, and the account picker appears for multi-account
  // users. Users are never asked for their password by this app — only
  // Google's own consent screen handles credentials.
  url.searchParams.set("access_type", "offline");
  url.searchParams.set("prompt", "consent select_account");
  url.searchParams.set("state", params.state);
  return url.toString();
}

export interface TokenResponse {
  access_token: string;
  refresh_token?: string;
  expires_in?: number;
  token_type?: string;
  scope?: string;
  error?: string;
  error_description?: string;
}

export async function exchangeCode(input: {
  clientId: string;
  clientSecret: string;
  code: string;
  redirectUri: string;
}): Promise<TokenResponse> {
  const res = await fetch(tokenEndpoint(), {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      code: input.code,
      client_id: input.clientId,
      client_secret: input.clientSecret,
      redirect_uri: input.redirectUri,
      grant_type: "authorization_code",
    }),
  });
  const json = (await res.json().catch(() => ({}))) as TokenResponse;
  if (!res.ok || json.error) {
    throw new Error(json.error_description || json.error || `Token exchange failed (${res.status}).`);
  }
  return json;
}

/**
 * Exchanges a refresh token for a fresh access token (grant_type=refresh_token).
 * Google may rotate the refresh token — the caller must persist it when returned.
 * `invalid_grant` means the user revoked access or the grant expired: the
 * caller should treat it as "reconnect required", not as a transient error.
 */
export async function refreshAccessToken(input: {
  clientId: string;
  clientSecret: string;
  refreshToken: string;
}): Promise<TokenResponse> {
  const res = await fetch(tokenEndpoint(), {
    method: "POST",
    headers: { "content-type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      refresh_token: input.refreshToken,
      client_id: input.clientId,
      client_secret: input.clientSecret,
      grant_type: "refresh_token",
    }),
    signal: AbortSignal.timeout(10_000),
  });
  const json = (await res.json().catch(() => ({}))) as TokenResponse;
  if (!res.ok || json.error) {
    const err = new Error(
      json.error_description || json.error || `Token refresh failed (${res.status}).`
    ) as Error & { code?: string };
    err.code = json.error;
    throw err;
  }
  return json;
}

/** Best-effort revocation of a Google grant (disconnect flow). */
export async function revokeToken(token: string, clientId: string): Promise<boolean> {
  try {
    const res = await fetch(revokeEndpoint(), {
      method: "POST",
      headers: { "content-type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({ token, client_id: clientId }),
      signal: AbortSignal.timeout(5_000),
    });
    // Google answers 200 even for already-revoked tokens.
    return res.ok;
  } catch (err) {
    console.warn("[youtube] revocation request failed:", (err as Error).message);
    return false;
  }
}

export interface YouTubeChannel {
  id: string;
  title: string;
  handle: string;
  subscribers: number;
  thumbnailUrl: string | null;
  subscribersHidden: boolean;
}

interface ApiChannelItem {
  id: string;
  snippet?: {
    title?: string;
    customUrl?: string;
    thumbnails?: {
      default?: { url?: string };
      high?: { url?: string };
      medium?: { url?: string };
    };
  };
  statistics?: {
    subscriberCount?: string;
    hiddenSubscriberCount?: boolean;
  };
}

/** Keeps only YouTube CDN avatar URLs (matches the DB CHECK constraint). */
function safeThumbnail(url: string | undefined): string | null {
  if (!url) return null;
  if (/^https:\/\/i\.ytimg\.com\//.test(url) || /^https:\/\/yt3\.ggpht\.com\//.test(url)) {
    return url;
  }
  return null;
}

export async function fetchMyChannels(accessToken: string): Promise<YouTubeChannel[]> {
  const url = new URL(`${apiBase()}/youtube/v3/channels`);
  url.searchParams.set("part", "snippet,statistics");
  url.searchParams.set("mine", "true");
  url.searchParams.set("maxResults", "50");
  const res = await fetch(url, {
    headers: { authorization: `Bearer ${accessToken}` },
    cache: "no-store",
    signal: AbortSignal.timeout(10_000),
  });
  if (!res.ok) {
    const detail = await res.text().catch(() => "");
    throw new Error(
      `YouTube Data API responded with status ${res.status}${detail ? `: ${detail.slice(0, 200)}` : ""}.`
    );
  }
  const json = (await res.json()) as { items?: ApiChannelItem[] };
  return (json.items ?? []).map((item) => {
    const hidden = item.statistics?.hiddenSubscriberCount === true;
    return {
      id: item.id,
      title: item.snippet?.title ?? "Untitled channel",
      handle: item.snippet?.customUrl ?? "@unknown",
      // Hidden counts may report 0 — surface the flag, not a fake number.
      subscribers: hidden ? 0 : Number(item.statistics?.subscriberCount ?? 0),
      thumbnailUrl: safeThumbnail(
        item.snippet?.thumbnails?.high?.url ??
          item.snippet?.thumbnails?.medium?.url ??
          item.snippet?.thumbnails?.default?.url
      ),
      subscribersHidden: hidden,
    };
  });
}

/**
 * Posts a reply comment to a YouTube comment thread (comments.insert).
 * On success returns the new comment's YouTube id so we can store it and
 * guarantee the same comment is never replied to twice.
 */
export async function postYouTubeReply(input: {
  accessToken: string;
  parentCommentId: string;
  text: string;
}): Promise<
  { ok: true; id: string | null } | { ok: false; status: number; message: string }
> {
  try {
    const res = await fetch(`${apiBase()}/youtube/v3/comments`, {
      method: "POST",
      headers: {
        "content-type": "application/json",
        authorization: `Bearer ${input.accessToken}`,
      },
      body: JSON.stringify({
        part: "snippet",
        snippet: { parentId: input.parentCommentId, textOriginal: input.text },
      }),
      signal: AbortSignal.timeout(10_000),
    });
    if (!res.ok) {
      return {
        ok: false,
        status: res.status,
        message: `YouTube rejected the reply (status ${res.status}). The draft was not posted.`,
      };
    }
    const body = (await res.json().catch(() => null)) as { id?: string } | null;
    return { ok: true, id: body?.id ?? null };
  } catch {
    return {
      ok: false,
      status: 0,
      message: "Could not reach YouTube to post the reply. Nothing was posted — try again.",
    };
  }
}
