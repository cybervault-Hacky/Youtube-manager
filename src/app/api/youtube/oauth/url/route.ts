import { NextResponse } from "next/server";
import { getApiUser } from "@/lib/api";
import { sign } from "@/lib/auth/session";
import { getYouTubeConfig } from "@/lib/youtube/oauth";
import { cookies } from "next/headers";

/** Returns the real Google authorization URL for the connect flow. */
export async function GET(req: Request): Promise<NextResponse> {
  const user = await getApiUser();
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

  const statePayload = `${user.id}:${Date.now()}:${Math.random().toString(36).slice(2)}`;
  const jar = await cookies();
  jar.set("aym_oauth_state", sign(statePayload), {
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
    state: sign(statePayload),
  });

  return NextResponse.json({ url: authUrl, redirectUri });
}
