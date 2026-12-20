import { NextResponse } from "next/server";
import { recordActivity } from "@/lib/db/activity";
import { fail, handleApiError, isUser, readJson, requireApiUser } from "@/lib/api";
import { findComment, updateCommentStatus } from "@/lib/db/queries";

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
    if (!["new", "replied", "resolved"].includes(body.status ?? "")) {
      return fail(400, "Invalid status.");
    }

    const updated = await updateCommentStatus(
      user.id,
      id,
      body.status as "new" | "replied" | "resolved"
    );

    if (body.status === "resolved") {
      await recordActivity(
        user.id,
        "comment.resolve",
        "Comment resolved",
        `${existing.author}: ${existing.text.slice(0, 60)}…`
      );
    }

    return NextResponse.json({ comment: updated });
  } catch (err) {
    return handleApiError(err);
  }
}
