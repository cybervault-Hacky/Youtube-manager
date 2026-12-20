import { NextResponse } from "next/server";
import { recordActivity } from "@/lib/db/activity";
import { fail, handleApiError, isUser, readJson, requireApiUser } from "@/lib/api";
import { getAutomation, saveAutomation } from "@/lib/db/queries";
import type { AutomationSettings } from "@/lib/db/types";

function bool(v: unknown, fallback: boolean): boolean {
  return typeof v === "boolean" ? v : fallback;
}

function clamp(n: unknown, min: number, max: number, fallback: number): number {
  const v = Number(n);
  if (!Number.isFinite(v)) return fallback;
  return Math.min(max, Math.max(min, Math.round(v)));
}

function wordList(v: unknown, fallback: string[]): string[] {
  if (!Array.isArray(v)) return fallback;
  return v
    .map((w) => String(w).trim().toLowerCase())
    .filter((w) => w.length > 0 && w.length <= 60)
    .slice(0, 100);
}

function timeOr(v: unknown, fallback: string): string {
  return typeof v === "string" && /^([01]\d|2[0-3]):[0-5]\d$/.test(v) ? v : fallback;
}

export async function GET(): Promise<NextResponse> {
  try {
    const user = await requireApiUser();
    if (!isUser(user)) return user;
    return NextResponse.json({ automation: await getAutomation(user.id) });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PUT(req: Request): Promise<NextResponse> {
  try {
    const user = await requireApiUser();
    if (!isUser(user)) return user;

    const current = await getAutomation(user.id);
    const body = await readJson<Partial<AutomationSettings>>(req);

    const updated: AutomationSettings = {
      userId: user.id,
      autoReply: bool(body.autoReply, current.autoReply),
      autoResolve: bool(body.autoResolve, current.autoResolve),
      reviewBeforeSend: bool(body.reviewBeforeSend, current.reviewBeforeSend),
      sentimentThreshold: clamp(body.sentimentThreshold, 0, 100, current.sentimentThreshold),
      maxRepliesPerDay: clamp(body.maxRepliesPerDay, 0, 500, current.maxRepliesPerDay),
      quietHoursEnabled: bool(body.quietHoursEnabled, current.quietHoursEnabled),
      quietStart: timeOr(body.quietStart, current.quietStart),
      quietEnd: timeOr(body.quietEnd, current.quietEnd),
      blockedWords: wordList(body.blockedWords, current.blockedWords),
      keywords: wordList(body.keywords, current.keywords),
      updatedAt: new Date().toISOString(),
    };

    await saveAutomation(updated);
    await recordActivity(
      user.id,
      "automation.update",
      updated.autoReply ? "Auto-reply enabled" : "Automation settings updated",
      `Cap: ${updated.maxRepliesPerDay}/day · Review before send: ${
        updated.reviewBeforeSend ? "on" : "off"
      }`
    );
    return NextResponse.json({ automation: updated });
  } catch (err) {
    return handleApiError(err);
  }
}
