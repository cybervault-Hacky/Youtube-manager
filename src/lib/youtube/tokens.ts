import "server-only";
import { findChannel, getChannelTokens, saveChannelTokens } from "@/lib/db/queries";
import { notify } from "@/lib/db/activity";
import { getYouTubeConfig, refreshAccessToken } from "@/lib/youtube/oauth";

/**
 * Token lifecycle for connected channels.
 *
 * Access tokens are short-lived (~1h). Before any YouTube Data API call we
 * ask for a *fresh* token: if the stored one is expired (or within 60s of
 * expiry) we trade the encrypted refresh token for a new one and persist the
 * rotated credentials. When Google answers `invalid_grant` the user has
 * revoked access (or the grant died) — we flag the channel as needing
 * reconnection and say so plainly instead of retrying forever.
 */

const EXPIRY_SKEW_MS = 60_000;

export class YouTubeAuthError extends Error {
  constructor(
    message: string,
    public readonly reconnectRequired: boolean
  ) {
    super(message);
    this.name = "YouTubeAuthError";
  }
}

export async function getFreshAccessToken(
  userId: string,
  channelId: string
): Promise<string> {
  const tokens = await getChannelTokens(userId, channelId);
  if (!tokens?.accessToken && !tokens?.refreshToken) {
    throw new YouTubeAuthError(
      "This channel has no stored YouTube credentials. Connect it with Google again.",
      true
    );
  }

  const expiresAt = tokens.expiresAt ? Date.parse(tokens.expiresAt) : NaN;
  const expired = !Number.isFinite(expiresAt) || Date.now() + EXPIRY_SKEW_MS >= expiresAt;

  if (!expired) return tokens.accessToken!;

  if (!tokens.refreshToken) {
    throw new YouTubeAuthError(
      "YouTube access expired and no refresh token is stored. Reconnect the channel with Google.",
      true
    );
  }

  const config = getYouTubeConfig();
  if (!config.configured || !config.clientId) {
    throw new YouTubeAuthError(
      "Google OAuth credentials are not configured on the server (YOUTUBE_CLIENT_ID / YOUTUBE_CLIENT_SECRET).",
      false
    );
  }

  try {
    const refreshed = await refreshAccessToken({
      clientId: config.clientId,
      clientSecret: process.env.YOUTUBE_CLIENT_SECRET!,
      refreshToken: tokens.refreshToken,
    });

    await saveChannelTokens(userId, channelId, {
      accessToken: refreshed.access_token,
      // Google may rotate the refresh token — keep whichever we got back.
      refreshToken: refreshed.refresh_token ?? tokens.refreshToken,
      scope: refreshed.scope ?? tokens.scope ?? undefined,
      expiresAt: refreshed.expires_in
        ? new Date(Date.now() + refreshed.expires_in * 1000).toISOString()
        : null,
    });

    return refreshed.access_token;
  } catch (err) {
    const code = (err as { code?: string }).code;
    if (code === "invalid_grant") {
      // Grant revoked at Google or expired for good → ask the user to reconnect.
      const channel = await findChannel(userId, channelId);
      if (channel) {
        await supabaseMarkPending(userId, channelId);
        await notify(userId, {
          type: "warning",
          title: `${channel.title} needs to be reconnected`,
          body: "Google access was revoked or expired. Reconnect the channel to keep live sync working.",
          href: "/dashboard/channels",
        });
      }
      throw new YouTubeAuthError(
        "Google access for this channel was revoked or expired. Reconnect it to continue.",
        true
      );
    }
    throw new YouTubeAuthError(
      `Could not refresh YouTube access: ${(err as Error).message}`,
      false
    );
  }
}

/** Marks a channel as needing reconnection without deleting its records. */
async function supabaseMarkPending(userId: string, channelId: string): Promise<void> {
  const { createClient } = await import("@/lib/supabase/server");
  const supabase = await createClient();
  if (!supabase) return;
  await supabase
    .from("youtube_channels")
    .update({ status: "pending" })
    .eq("user_id", userId)
    .eq("id", channelId);
}
