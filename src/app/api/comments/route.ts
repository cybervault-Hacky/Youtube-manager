import { NextResponse } from "next/server";
import { handleApiError, isUser, requireApiUser } from "@/lib/api";
import { listCommentsPage } from "@/lib/db/queries";

/**
 * GET /api/comments?status=&classification=&channelId=&q=&page=&pageSize=
 *
 * Server-side pagination, filtering and search over the comment inbox
 * (YouTube-synced records + clearly-flagged sample comments).
 */
export async function GET(req: Request): Promise<NextResponse> {
  try {
    const user = await requireApiUser();
    if (!isUser(user)) return user;

    const url = new URL(req.url);
    const page = Number(url.searchParams.get("page") ?? "1");
    const pageSize = Number(url.searchParams.get("pageSize") ?? "20");

    const result = await listCommentsPage(user.id, {
      status: url.searchParams.get("status") ?? undefined,
      classification: url.searchParams.get("classification") ?? undefined,
      replyStatus: url.searchParams.get("replyStatus") ?? undefined,
      channelId: url.searchParams.get("channelId") ?? undefined,
      q: url.searchParams.get("q") ?? undefined,
      page: Number.isFinite(page) ? page : 1,
      pageSize: Number.isFinite(pageSize) ? pageSize : 20,
    });

    return NextResponse.json({
      comments: result.items,
      total: result.total,
      page: result.page,
      pageSize: result.pageSize,
      counts: result.counts,
      previewOnly: result.items.length > 0 && result.items.every((c) => c.preview),
    });
  } catch (err) {
    return handleApiError(err);
  }
}
