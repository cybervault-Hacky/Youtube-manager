import { NextResponse } from "next/server";
import { notify, recordActivity } from "@/lib/activity";
import { getApiUser } from "@/lib/api";
import { verifySignature } from "@/lib/auth/session";
import { encrypt } from "@/lib/crypto";
import { upsertOAuthChannel } from "@/lib/store/queries";
import {
  exchangeCode,
  fetchMyChannels,
  getYouTubeConfig,
} from "@/lib/youtube/oauth";
import { cookies } from "next/headers";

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

  const user = await getApiUser();
  if (!user) return redirectTo("/login");

  if (oauthError) {
    return redirectTo("/dashboard/channels", {
      error: oauthError === "access_denied" ? "authorization_denied" : oauthError,
    });
  }
  if (!code || !state || !storedState || !verifySignature(state, storedState)) {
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
        accessToken: tokens.access_token,
        refreshToken: tokens.refresh_token,
      });
      if (tokens.access_token) {
        const { updateDb } = await import("@/lib/store/db");
        await updateDb((db) => {
          const row = db.channels.find((c) => c.id === record.id);
          if (!row) return;
          row.accessTokenEnc = encrypt(tokens.access_token!);
          if (tokens.refresh_token) row.refreshTokenEnc = encrypt(tokens.refresh_token);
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
    return redirectTo("/dashboard/channels", {
      error: "exchange_failed",
    });
  }
}
