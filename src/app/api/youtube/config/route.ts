import { NextResponse } from "next/server";
import { getYouTubeConfig, YOUTUBE_SCOPES } from "@/lib/youtube/oauth";

/** Reports whether Google OAuth credentials are configured + which scopes we request. */
export async function GET(): Promise<NextResponse> {
  const config = getYouTubeConfig();
  return NextResponse.json({ configured: config.configured, scopes: YOUTUBE_SCOPES });
}
