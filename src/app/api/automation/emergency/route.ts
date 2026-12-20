import { NextResponse } from "next/server";
import { notify } from "@/lib/db/activity";
import { recordActivity } from "@/lib/db/activity";
import { fail, handleApiError, isUser, readJson, requireApiUser } from "@/lib/api";
import { getAutomation, setEmergencyStop } from "@/lib/db/queries";
import { buildAutomationStatus } from "@/lib/automation/status";

/**
 * POST /api/automation/emergency — the audited kill switch.
 *
 * { on: true }  → freeze the engine: no new jobs are enqueued, nothing
 *                 publishes, already-queued jobs defer until resume.
 * { on: false } → resume normal operation.
 *
 * Separate from PUT /api/automation on purpose: stopping automation must be
 * one unambiguous, loggable action that settings saves can't blur.
 */
export async function POST(req: Request): Promise<NextResponse> {
  try {
    const user = await requireApiUser();
    if (!isUser(user)) return user;

    const body = await readJson<{ on?: boolean }>(req);
    if (typeof body.on !== "boolean") {
      return fail(400, "Send { on: true } to stop or { on: false } to resume.");
    }

    await setEmergencyStop(user.id, body.on);
    const automation = await getAutomation(user.id);

    if (body.on) {
      await recordActivity(
        user.id,
        "automation.stop",
        "EMERGENCY STOP engaged",
        "The engine will not sync, draft, or publish anything until resumed."
      );
      await notify(user.id, {
        type: "warning",
        title: "Automation emergency stop is ON",
        body: "No comments are being synced, drafted, or replied to. Resume from Automation Settings.",
        href: "/dashboard/automation",
      });
    } else {
      await recordActivity(
        user.id,
        "automation.resume",
        "Automation resumed",
        "The engine is running again under your saved settings."
      );
    }

    const status = await buildAutomationStatus(user.id);
    return NextResponse.json({ automation, status });
  } catch (err) {
    return handleApiError(err);
  }
}
