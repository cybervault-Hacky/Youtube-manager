import { NextResponse } from "next/server";
import { recordActivity } from "@/lib/db/activity";
import { fail, handleApiError, isUser, requireApiUser } from "@/lib/api";
import { listAiKeys, removeAiKey } from "@/lib/db/queries";

export async function DELETE(
  _req: Request,
  ctx: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  try {
    const user = await requireApiUser();
    if (!isUser(user)) return user;
    const { id } = await ctx.params;

    const key = (await listAiKeys(user.id)).find((k) => k.id === id);
    if (!key) return fail(404, "API key not found.");

    await removeAiKey(user.id, id);
    await recordActivity(user.id, "ai_key.remove", `Removed ${key.label}`);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}
