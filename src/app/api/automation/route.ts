import { NextResponse } from "next/server";
import { recordActivity } from "@/lib/db/activity";
import { fail, handleApiError, isUser, readJson, requireApiUser } from "@/lib/api";
import { getAutomation, listAiKeys, saveAutomation } from "@/lib/db/queries";
import { buildAutomationStatus } from "@/lib/automation/status";
import { modeOf } from "@/lib/automation/policy";
import { CATEGORY_KEYS } from "@/lib/db/types";
import type { AutomationSettings, CategoryAction, CategoryRules } from "@/lib/db/types";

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

const ACTIONS: CategoryAction[] = ["auto", "queue", "skip"];

/** Merges a partial category-rules patch over the current rules safely. */
function categoryRulesOr(
  v: unknown,
  current: CategoryRules
): CategoryRules {
  if (!v || typeof v !== "object" || Array.isArray(v)) return current;
  const out = { ...current };
  for (const key of CATEGORY_KEYS) {
    const value = (v as Record<string, unknown>)[key];
    if (value === "auto" || value === "queue" || value === "skip") out[key] = value;
  }
  return out;
}

/**
 * GET /api/automation → current settings + live engine status
 * (queue depths, latest error, scheduler liveness, warnings).
 */
export async function GET(): Promise<NextResponse> {
  try {
    const user = await requireApiUser();
    if (!isUser(user)) return user;
    const [automation, status] = await Promise.all([
      getAutomation(user.id),
      buildAutomationStatus(user.id),
    ]);
    return NextResponse.json({ automation, status });
  } catch (err) {
    return handleApiError(err);
  }
}

/**
 * PUT /api/automation — saves engine settings.
 *
 * Automatic publishing requires an EXPLICIT opt-in in the payload:
 * autoReply:true AND reviewBeforeSend:false must both be sent as booleans;
 * anything missing falls back to the current (safe) value, so a partial or
 * stale payload can never silently switch a user into Mode 1.
 *
 * emergencyStop is NOT settable here — only POST /api/automation/emergency
 * (the audited kill switch). lastPublishAt is engine-managed.
 */
export async function PUT(req: Request): Promise<NextResponse> {
  try {
    const user = await requireApiUser();
    if (!isUser(user)) return user;

    const current = await getAutomation(user.id);
    const body = await readJson<Partial<AutomationSettings>>(req);

    let aiKeyId = current.aiKeyId;
    if ("aiKeyId" in body) {
      if (body.aiKeyId === null) {
        aiKeyId = null;
      } else if (typeof body.aiKeyId === "string") {
        const keys = await listAiKeys(user.id);
        if (!keys.some((k) => k.id === body.aiKeyId)) {
          return fail(400, "That AI key does not exist.");
        }
        aiKeyId = body.aiKeyId;
      } else {
        return fail(400, "aiKeyId must be a key id or null.");
      }
    }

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
      engineEnabled: bool(body.engineEnabled, current.engineEnabled),
      // NOTE: never taken from this payload (kill switch has its own route).
      emergencyStop: current.emergencyStop,
      categoryRules: categoryRulesOr(body.categoryRules, current.categoryRules),
      reviewSpam: bool(body.reviewSpam, current.reviewSpam),
      reviewAbusive: bool(body.reviewAbusive, current.reviewAbusive),
      minDelaySeconds: clamp(body.minDelaySeconds, 0, 3600, current.minDelaySeconds),
      maxGenerationRetries: clamp(
        body.maxGenerationRetries,
        0,
        5,
        current.maxGenerationRetries
      ),
      syncIntervalMinutes: clamp(body.syncIntervalMinutes, 1, 1440, current.syncIntervalMinutes),
      aiKeyId,
      // Engine-managed pacing timestamp — preserved as-is.
      lastPublishAt: current.lastPublishAt,
      updatedAt: new Date().toISOString(),
    };

    if (
      !CATEGORY_KEYS.every((k) => ACTIONS.includes(updated.categoryRules[k]))
    ) {
      return fail(400, "Category rules must each be auto, queue, or skip.");
    }

    await saveAutomation(updated);

    const mode = modeOf(updated);
    await recordActivity(
      user.id,
      "automation.update",
      mode === "automatic"
        ? "Automatic publishing enabled"
        : mode === "approval"
          ? "Approval mode enabled"
          : updated.engineEnabled
            ? "Automation settings updated"
            : "Automation engine turned off",
      `Mode: ${mode} · Cap: ${updated.maxRepliesPerDay}/day · Min delay: ${updated.minDelaySeconds}s · Retries: ${updated.maxGenerationRetries}`
    );

    const status = await buildAutomationStatus(user.id);
    return NextResponse.json({ automation: updated, status });
  } catch (err) {
    return handleApiError(err);
  }
}
