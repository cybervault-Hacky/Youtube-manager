import { NextResponse } from "next/server";
import { handleApiError, isUser, requireApiUser } from "@/lib/api";
import { getAnalytics } from "@/lib/db/queries";

export const dynamic = "force-dynamic";

/**
 * Analytics summary computed from ACTUAL database records — headline totals
 * are exact counts, the daily chart buckets real activity events, and the
 * channel/video tables aggregate real comment rows. Nothing is sampled or
 * invented; `truncated` is set honestly if a fetch hit its row cap.
 *
 * GET /api/analytics?range=7|30|90|all&channelId=<id>
 * → { range, totals, daily, channels, videos, truncated, generatedAt }
 */
export async function GET(request: Request) {
  try {
    const user = await requireApiUser();
    if (!isUser(user)) return user;

    const url = new URL(request.url);
    const rangeParam = url.searchParams.get("range") ?? "30";
    const parsed = Number.parseInt(rangeParam, 10);
    // Clamp to 1..365 days; "all" (or an unparseable value →30) stays open.
    const days = rangeParam === "all" ? null : Math.min(365, Math.max(1, parsed || 30));
    const channelId = url.searchParams.get("channelId");

    const result = await getAnalytics(user.id, { days, channelId });

    return NextResponse.json({
      range: days ? String(days) : "all",
      ...result,
      generatedAt: new Date().toISOString(),
    });
  } catch (err) {
    return handleApiError(err);
  }
}
