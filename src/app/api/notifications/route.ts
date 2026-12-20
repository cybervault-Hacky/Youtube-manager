import { NextResponse } from "next/server";
import { handleApiError, isUser, readJson, requireApiUser } from "@/lib/api";
import { listNotifications, markNotificationsRead, unreadCount } from "@/lib/db/queries";

export async function GET(): Promise<NextResponse> {
  try {
    const user = await requireApiUser();
    if (!isUser(user)) return user;
    return NextResponse.json({
      notifications: await listNotifications(user.id),
      unread: await unreadCount(user.id),
    });
  } catch (err) {
    return handleApiError(err);
  }
}

/** PATCH { ids?: string[] } — omit ids to mark everything as read. */
export async function PATCH(req: Request): Promise<NextResponse> {
  try {
    const user = await requireApiUser();
    if (!isUser(user)) return user;
    const body = await readJson<{ ids?: string[] }>(req);
    const ids = Array.isArray(body.ids) ? body.ids.map(String) : undefined;
    const marked = await markNotificationsRead(user.id, ids);
    return NextResponse.json({ marked, unread: await unreadCount(user.id) });
  } catch (err) {
    return handleApiError(err);
  }
}
