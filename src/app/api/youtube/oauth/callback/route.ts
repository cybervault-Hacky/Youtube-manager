import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { notify, recordActivity } from "@/lib/db/activity";
import { getAuthUser } from "@/lib/auth/session";
import { verifySignature } from "@/lib/crypto";
import { saveChannelTokens, upsertOAuthChannel } from "@/lib/db/queries";
import { exchangeCode, fetchMyChannels, getYouTubeConfig } from "@/lib/youtube/oauth";

function redirectTo(path: string, params: Record<string, string> = {}): NextResponse {
  const qs = new URLSearchParams(params).toString();
  const location = qs ? `${path}?${qs}` : path;
  // Relative Location works behind any proxy host.
  return new NextResponse(null, { status: 307, headers: { Location: location } });
}

/** OAuth 2.0 redirect target — exchanges the code and stores the channel. */
export async function GET(req: Request): Promise<NextResponse> {
  const url = new URL(req.url);
  const code = url.searchParams.get("code");
  const state = url.searchParams.get("state");
  const oauthError = url.searchParams.get("error");

  const jar = await cookies();
  const storedState = jar.get("aym_oauth_state")?.value;
  jar.delete("aym_oauth_state");

  const user = await getAuthUser();
  if (!user) return redirectTo("/login");

  if (oauthError) {
    return redirectTo("/dashboard/channels", {
      error: oauthError === "access_denied" ? "authorization_denied" : oauthError,
    });
  }
  // State format: `<payload>.<HMAC(payload)>`, mirrored in the httpOnly
  // cookie. Verify: cookie equals the param (single-use, ours), signature
  // over the payload is authentic, and the payload was issued for THIS user.
  const sep = state?.lastIndexOf(".") ?? -1;
  const payload = sep > 0 ? state!.slice(0, sep) : "";
  const signature = sep > 0 ? state!.slice(sep + 1) : "";
  const stateValid =
    Boolean(code) &&
    Boolean(state) &&
    Boolean(storedState) &&
    storedState === state &&
    Boolean(payload) &&
    verifySignature(payload, signature);
  if (!stateValid || !code) {
    return redirectTo("/dashboard/channels", { error: "invalid_state" });
  }

  const stateUserId = payload.split(":")[0];
  if (!stateUserId || stateUserId !== user.id) {
    return redirectTo("/dashboard/channels", { error: "invalid_state" });
  }

  const config = getYouTubeConfig();
  if (!config.configured) return redirectTo("/dashboard/channels", { error: "not_configured" });

  try {
    const siteUrl = process.env.SITE_URL?.replace(/\/$/, "");
    const redirectUri = `${siteUrl || url.origin}/api/youtube/oauth/callback`;
    const tokens = await exchangeCode({
      clientId: config.clientId!,
      clientSecret: process.env.YOUTUBE_CLIENT_SECRET!,
      code,
      redirectUri,
    });

    const channels = await fetchMyChannels(tokens.access_token);
    if (channels.length === 0) {
      return redirectTo("/dashboard/channels", { error: "no_channels" });
    }

    for (const ch of channels) {
      const record = await upsertOAuthChannel({
        userId: user.id,
        youtubeId: ch.id,
        title: ch.title,
        handle: ch.handle,
        subscribers: ch.subscribers,
        thumbnailUrl: ch.thumbnailUrl,
        subscribersHidden: ch.subscribersHidden,
      });
      if (record) {
        // Tokens are AES-256-GCM encrypted by saveChannelTokens — never plaintext.
        await saveChannelTokens(user.id, record.id, {
          accessToken: tokens.access_token,
          refreshToken: tokens.refresh_token,
          expiresAt: tokens.expires_in
            ? new Date(Date.now() + tokens.expires_in * 1000).toISOString()
            : null,
        });
      }
    }

    await recordActivity(
      user.id,
      "oauth.connect",
      `Connected ${channels.length} channel${channels.length > 1 ? "s" : ""} via Google`,
      channels.map((c) => c.title).join(", ")
    );
    await notify(user.id, {
      type: "success",
      title: "Channel connected",
      body: `${channels[0].title} is now linked. Live comment sync is enabled.`,
      href: "/dashboard/comments",
    });

    return redirectTo("/dashboard/channels", { connected: `${channels.length}` });
  } catch (err) {
    console.error("[oauth]", err);
    return redirectTo("/dashboard/channels", { error: "exchange_failed" });
  }
}
