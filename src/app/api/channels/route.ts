import { NextResponse } from "next/server";
import { recordActivity } from "@/lib/db/activity";
import { fail, handleApiError, isUser, readJson, requireApiUser } from "@/lib/api";
import { createChannel, listChannels } from "@/lib/db/queries";
import { validateChannel } from "@/lib/validation";

export async function GET(): Promise<NextResponse> {
  try {
    const user = await requireApiUser();
    if (!isUser(user)) return user;
    return NextResponse.json({ channels: await listChannels(user.id) });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request): Promise<NextResponse> {
  try {
    const user = await requireApiUser();
    if (!isUser(user)) return user;

    const body = await readJson<{ title?: string; handle?: string; subscribers?: number }>(req);
    const { ok: valid, errors } = validateChannel(body);
    if (!valid) return fail(400, "Please fix the highlighted fields.", errors);

    const handle = body.handle!.trim().startsWith("@")
      ? body.handle!.trim()
      : `@${body.handle!.trim()}`;

    const channel = await createChannel({
      userId: user.id,
      title: body.title!.trim(),
      handle,
      subscribers: Math.max(0, Math.floor(Number(body.subscribers) || 0)),
      source: "manual",
      status: "pending",
    });
    if (!channel) return fail(500, "Could not save the channel.");

    await recordActivity(
      user.id,
      "channel.add",
      `Added channel ${channel.title}`,
      "Manual entry — connect Google OAuth to enable live sync."
    );

    return NextResponse.json({ channel }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
