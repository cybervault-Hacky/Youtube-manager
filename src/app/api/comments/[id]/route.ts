import { NextResponse } from "next/server";
import { recordActivity } from "@/lib/db/activity";
import { fail, handleApiError, isUser, readJson, requireApiUser } from "@/lib/api";
import { findComment, updateCommentStatus } from "@/lib/db/queries";
import type { CommentStatus } from "@/lib/db/types";

const VALID_STATUS: CommentStatus[] = ["new", "replied", "resolved", "skipped"];

export async function PATCH(
  req: Request,
  ctx: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  try {
    const user = await requireApiUser();
    if (!isUser(user)) return user;
    const { id } = await ctx.params;

    const existing = await findComment(user.id, id);
    if (!existing) return fail(404, "Comment not found.");

    const body = await readJson<{ status?: string }>(req);
    if (!VALID_STATUS.includes(body.status as CommentStatus)) {
      return fail(400, "Invalid status.");
    }

    const status = body.status as CommentStatus;
    const updated = await updateCommentStatus(user.id, id, status);

    if (status === "resolved") {
      await recordActivity(
        user.id,
        "comment.resolve",
        "Comment resolved",
        `${existing.author}: ${existing.text.slice(0, 60)}…`
      );
    } else if (status === "skipped") {
      await recordActivity(
        user.id,
        "comment.skip",
        "Comment skipped",
        `${existing.author}: ${existing.text.slice(0, 60)}…`
      );
    }

    return NextResponse.json({ comment: updated });
  } catch (err) {
    return handleApiError(err);
  }
}
