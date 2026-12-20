import { NextResponse } from "next/server";
import { recordActivity } from "@/lib/db/activity";
import { handleApiError, isUser, requireApiUser } from "@/lib/api";
import { deleteChannel, findChannel } from "@/lib/db/queries";

export async function DELETE(
  _req: Request,
  ctx: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  try {
    const user = await requireApiUser();
    if (!isUser(user)) return user;
    const { id } = await ctx.params;

    const channel = await findChannel(user.id, id);
    if (!channel) return NextResponse.json({ error: "Channel not found." }, { status: 404 });

    await deleteChannel(user.id, id);
    await recordActivity(user.id, "channel.remove", `Removed channel ${channel.title}`);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}
