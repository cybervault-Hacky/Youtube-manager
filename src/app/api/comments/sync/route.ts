import { NextResponse } from "next/server";
import { fail, handleApiError, isUser, readJson, requireApiUser } from "@/lib/api";
import { syncAllComments } from "@/lib/comments/sync";

/**
 * POST /api/comments/sync  { maxVideos?: number }
 *
 * Pulls real comments from every connected OAuth channel through the
 * YouTube Data API (uploads playlist → comment threads → replies) and
 * upserts them into Supabase. Never fabricates records: when YouTube or
 * the quota says no, the caller gets that exact reason.
 */
export async function POST(req: Request): Promise<NextResponse> {
  try {
    const user = await requireApiUser();
    if (!isUser(user)) return user;

    const body = await readJson<{ maxVideos?: number }>(req).catch(
      (): { maxVideos?: number } => ({})
    );
    const maxVideos =
      typeof body.maxVideos === "number" && Number.isFinite(body.maxVideos)
        ? body.maxVideos
        : undefined;

    const summary = await syncAllComments(user.id, { maxVideos });

    if (summary.totals.channels === 0) {
      return fail(
        400,
        "No connected YouTube channel to sync. Connect a channel with Google first.",
        { channels: "Connect a channel in Channels before syncing." }
      );
    }

    // Every channel hit the daily quota → surface it as a hard error.
    const allQuota = summary.results.every((r) =>
      r.notes.some((n) => n.level === "error" && /quota/i.test(n.message))
    );
    if (summary.quotaExceeded && allQuota) {
      const quotaNote = summary.results
        .flatMap((r) => r.notes)
        .find((n) => n.level === "error" && /quota/i.test(n.message));
      return fail(403, quotaNote?.message ?? "YouTube API quota exhausted for today.");
    }

    return NextResponse.json({ summary });
  } catch (err) {
    return handleApiError(err);
  }
}
