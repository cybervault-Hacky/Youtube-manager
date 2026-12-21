import { NextResponse } from "next/server";
import { handleApiError, isUser, requireApiUser } from "@/lib/api";
import { listActivityPage } from "@/lib/db/queries";

export const dynamic = "force-dynamic";

/**
 * Paginated, filterable activity history (real events only).
 *
 * GET /api/activity?type=reply&channelId=<id>&from=<ISO>&to=<ISO>
 *        &q=<search>&page=1&pageSize=25
 * → { events, total, page, pageSize }
 *
 * `type` is a prefix match ("reply" → reply.*), `q` searches titles and
 * details, and paging is server-side (pageSize clamped to 1..100).
 */
export async function GET(request: Request) {
  try {
    const user = await requireApiUser();
    if (!isUser(user)) return user;

    const url = new URL(request.url);
    const type = url.searchParams.get("type") || undefined;
    const channelId = url.searchParams.get("channelId") || undefined;
    const from = url.searchParams.get("from") || undefined;
    const to = url.searchParams.get("to") || undefined;
    const q = url.searchParams.get("q") || undefined;
    const page = Number.parseInt(url.searchParams.get("page") ?? "1", 10) || 1;
    const pageSize = Number.parseInt(url.searchParams.get("pageSize") ?? "25", 10) || 25;

    const result = await listActivityPage(user.id, {
      type,
      channelId,
      from,
      to,
      q,
      page,
      pageSize,
    });

    return NextResponse.json(result);
  } catch (err) {
    return handleApiError(err);
  }
}
