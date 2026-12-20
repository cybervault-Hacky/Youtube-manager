import { NextResponse } from "next/server";
import { handleApiError, isUser, requireApiUser } from "@/lib/api";
import { listComments } from "@/lib/db/queries";

export async function GET(req: Request): Promise<NextResponse> {
  try {
    const user = await requireApiUser();
    if (!isUser(user)) return user;

    const url = new URL(req.url);
    const comments = await listComments(user.id, {
      status: url.searchParams.get("status") ?? undefined,
      q: url.searchParams.get("q") ?? undefined,
      channelId: url.searchParams.get("channelId") ?? undefined,
    });

    return NextResponse.json({
      comments,
      previewOnly: comments.length > 0 && comments.every((c) => c.preview),
    });
  } catch (err) {
    return handleApiError(err);
  }
}
