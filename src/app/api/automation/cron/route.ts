import { createHash, timingSafeEqual } from "node:crypto";
import { NextResponse } from "next/server";
import { handleApiError, fail } from "@/lib/api";
import { getLastTickAt } from "@/lib/automation/clock";
import { runSchedulerPass } from "@/lib/automation/scheduler";

export const dynamic = "force-dynamic";

/**
 * Constant-time secret comparison. Both sides are SHA-256 hashed first so
 * timingSafeEqual always receives equal-length buffers (it throws on a
 * length mismatch) and the comparison itself leaks no timing signal.
 */
function secretMatches(provided: string, expected: string): boolean {
  const a = createHash("sha256").update(provided, "utf8").digest();
  const b = createHash("sha256").update(expected, "utf8").digest();
  return timingSafeEqual(a, b);
}

/**
 * POST /api/automation/cron — production scheduler endpoint.
 *
 * Authorization: `Authorization: Bearer <CRON_SECRET>` or `x-cron-secret:
 * <CRON_SECRET>`, compared in constant time. The endpoint refuses to run
 * when CRON_SECRET is not configured (503, with setup instructions).
 *
 * It runs the SAME pass as the in-process interval: users with
 * emergency_stop = true are excluded by the enumeration filter and every
 * handler re-checks the flag, so the emergency stop is respected on this
 * path too. Intended to be called by a hosting platform's cron/scheduler
 * (see README → "Background automation in production").
 */
export async function POST(req: Request) {
  try {
    const secret = process.env.CRON_SECRET?.trim();
    if (!secret) {
      return fail(
        503,
        "CRON_SECRET is not configured. Set it in the server environment (e.g. `openssl rand -hex 32`) and send it as `Authorization: Bearer <CRON_SECRET>` or the `x-cron-secret` header."
      );
    }

    const bearer = /^Bearer\s+(.+)$/i
      .exec(req.headers.get("authorization") ?? "")
      ?.[1]
      ?.trim();
    const provided = bearer || req.headers.get("x-cron-secret")?.trim() || "";
    if (!provided || !secretMatches(provided, secret)) {
      return fail(401, "Invalid cron secret.");
    }

    const result = await runSchedulerPass();
    if (!result.ok) {
      return NextResponse.json(
        { ok: false, error: result.error ?? "Scheduler pass failed." },
        { status: 503 }
      );
    }
    return NextResponse.json({
      ok: true,
      users: result.users,
      skipped: result.skipped ?? false,
      lastTickAt: getLastTickAt(),
    });
  } catch (err) {
    return handleApiError(err);
  }
}
