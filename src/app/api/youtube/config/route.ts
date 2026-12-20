import { NextResponse } from "next/server";
import { getYouTubeConfig } from "@/lib/youtube/oauth";

export async function GET(): Promise<NextResponse> {
  const config = getYouTubeConfig();
  return NextResponse.json({ configured: config.configured });
}
