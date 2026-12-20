import { NextResponse } from "next/server";
import { destroySession } from "@/lib/auth/session";
import { handleApiError } from "@/lib/api";

export async function POST(): Promise<NextResponse> {
  try {
    await destroySession();
    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}
