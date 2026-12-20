/**
 * Google OAuth 2.0 + YouTube Data API v3 integration.
 *
 * The flow is fully implemented: authorization URL construction, state CSRF
 * protection, code exchange, and channel discovery. It activates as soon as
 * `YOUTUBE_CLIENT_ID` / `YOUTUBE_CLIENT_SECRET` are provided — until then the
 * UI shows setup instructions instead of a dead button.
 */

const SCOPES = [
  "https://www.googleapis.com/auth/youtube.readonly",
  "https://www.googleapis.com/auth/youtube.force-ssl",
].join(" ");

export function getYouTubeConfig(): { configured: boolean; clientId?: string } {
  const clientId = process.env.YOUTUBE_CLIENT_ID;
  const clientSecret = process.env.YOUTUBE_CLIENT_SECRET;
  const configured = Boolean(clientId && clientSecret);
  return { configured, clientId: configured ? clientId : undefined };
}

export function buildAuthUrl(params: {
  clientId: string;
  redirectUri: string;
  state: string;
}): string {
  const url = new URL("https://accounts.google.com/o/oauth2/v2/auth");
  url.searchParams.set("client_id", params.clientId);
  url.searchParams.set("redirect_uri", params.redirectUri);
  url.searchParams.set("response_type", "code");
  url.searchParams.set("scope", SCOPES);
  url.searchParams.set("access_type", "offline");
  url.searchParams.set("prompt", "consent");
  url.searchParams.set("state", params.state);
  url.searchParams.set("include_granted_scopes", "true");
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
  const res = await fetch("https://oauth2.googleapis.com/token", {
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

export interface YouTubeChannel {
  id: string;
  title: string;
  handle: string;
  subscribers: number;
}

export async function fetchMyChannels(accessToken: string): Promise<YouTubeChannel[]> {
  const url = new URL("https://www.googleapis.com/youtube/v3/channels");
  url.searchParams.set("part", "snippet,statistics");
  url.searchParams.set("mine", "true");
  const res = await fetch(url, {
    headers: { authorization: `Bearer ${accessToken}` },
    cache: "no-store",
  });
  if (!res.ok) {
    throw new Error(`YouTube Data API responded with status ${res.status}.`);
  }
  const json = (await res.json()) as {
    items?: Array<{
      id: string;
      snippet?: { title?: string; customUrl?: string };
      statistics?: { subscriberCount?: string };
    }>;
  };
  return (json.items ?? []).map((item) => ({
    id: item.id,
    title: item.snippet?.title ?? "Untitled channel",
    handle: item.snippet?.customUrl ?? "@unknown",
    subscribers: Number(item.statistics?.subscriberCount ?? 0),
  }));
}
