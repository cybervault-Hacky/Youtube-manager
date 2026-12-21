import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getAuthUser } from "@/lib/auth/session";
import { sign } from "@/lib/crypto";
import { getYouTubeConfig } from "@/lib/youtube/oauth";

/** Returns the real Google authorization URL for the YouTube connect flow. */
export async function GET(req: Request): Promise<NextResponse> {
  const user = await getAuthUser();
  if (!user) return NextResponse.json({ error: "Sign in first." }, { status: 401 });

  const config = getYouTubeConfig();
  if (!config.configured) {
    return NextResponse.json(
      {
        error: "not_configured",
        message:
          "Google OAuth credentials are not configured. Set YOUTUBE_CLIENT_ID and YOUTUBE_CLIENT_SECRET to enable one-click channel connection.",
      },
      { status: 400 }
    );
  }

  const url = new URL(req.url);
  const siteUrl = process.env.SITE_URL?.replace(/\/$/, "");
  const origin = siteUrl || url.origin;
  const redirectUri = `${origin}/api/youtube/oauth/callback`;

  // State = `<payload>.<HMAC(payload)>` — the signature proves the cookie was
  // minted by us, and the payload carries the user id so the callback can
  // reject states issued for a different session (even with a valid signature).
  const statePayload = `${user.id}:${Date.now()}:${Math.random().toString(36).slice(2)}`;
  const state = `${statePayload}.${sign(statePayload)}`;
  const jar = await cookies();
  jar.set("aym_oauth_state", state, {
    httpOnly: true,
    sameSite: "lax",
    secure: process.env.NODE_ENV === "production",
    path: "/",
    maxAge: 600,
  });

  const { buildAuthUrl } = await import("@/lib/youtube/oauth");
  const authUrl = buildAuthUrl({
    clientId: config.clientId!,
    redirectUri,
    state,
  });

  return NextResponse.json({ url: authUrl, redirectUri });
}
