import { NextResponse } from "next/server";
import { handleApiError, isUser, requireApiUser } from "@/lib/api";
import { listActivity } from "@/lib/store/queries";

export async function GET(req: Request): Promise<NextResponse> {
  try {
    const user = await requireApiUser();
    if (!isUser(user)) return user;
    const url = new URL(req.url);
    const type = url.searchParams.get("type");
    let events = listActivity(user.id, 200);
    if (type && type !== "all") events = events.filter((e) => e.type.startsWith(type));
    return NextResponse.json({ events });
  } catch (err) {
    return handleApiError(err);
  }
}
