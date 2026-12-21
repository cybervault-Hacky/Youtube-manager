import { NextResponse } from "next/server";
import { handleApiError, isUser, readJson, requireApiUser } from "@/lib/api";
import { runTick } from "@/lib/automation/engine";
import { buildAutomationStatus } from "@/lib/automation/status";

/**
 * POST /api/automation/tick — drains the caller's job queue right now.
 *
 * This is the same code path the background scheduler runs; it powers the
 * dashboard's "Run now" button and gives tests/manual runs a deterministic
 * way to advance the engine without waiting for the scheduler interval.
 *
 * Body: { force?: boolean } — force also re-enqueues channel syncs that are
 * not yet due (a manual "sync everything now").
 */
export async function POST(req: Request): Promise<NextResponse> {
  try {
    const user = await requireApiUser();
    if (!isUser(user)) return user;

    const body = await readJson<{ force?: boolean }>(req);
    const result = await runTick(user.id, {
      budget: 50,
      force: body.force === true,
    });
    const status = await buildAutomationStatus(user.id);
    return NextResponse.json({ result, status });
  } catch (err) {
    return handleApiError(err);
  }
}
