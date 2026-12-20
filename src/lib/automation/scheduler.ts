import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { runTick } from "@/lib/automation/engine";
import { noteTick } from "@/lib/automation/clock";

/**
 * Background scheduler — the "reliable background job queue" piece.
 *
 * Runs inside the Next.js server process via src/instrumentation.ts
 * (register()), NOT in the browser: users closing a tab can never pause or
 * duplicate automation. Each interval it enumerates users whose engine is
 * on and not emergency-stopped (service-role read, scoped one user at a
 * time for every write) and drains their queues with a small budget.
 *
 * Configuration:
 *   AUTOMATION_TICK_MS — ms between ticks; 0 (or negative) disables the
 *   scheduler entirely (tests use this and drive ticks manually).
 */

let timer: ReturnType<typeof setInterval> | null = null;
let intervalMs = 0;
let startedAt: string | null = null;
let ticking = false;
let warnedNoServiceKey = false;

export interface SchedulerInfo {
  running: boolean;
  intervalMs: number;
  startedAt: string | null;
}

export function schedulerInfo(): SchedulerInfo {
  return { running: timer !== null, intervalMs, startedAt };
}

export function startAutomationScheduler(): void {
  if (timer) return;
  const ms = Number(process.env.AUTOMATION_TICK_MS ?? "30000");
  if (!Number.isFinite(ms) || ms <= 0) return; // disabled (tests, opt-out)

  intervalMs = Math.max(1000, Math.floor(ms));
  startedAt = new Date().toISOString();
  timer = setInterval(() => {
    void globalTick();
  }, intervalMs);
  // Never hold the process open just for the scheduler.
  if (typeof timer === "object" && timer !== null && "unref" in timer) {
    (timer as { unref?: () => void }).unref?.();
  }
}

/** One scheduler pass over every user with a live engine. */
async function globalTick(): Promise<void> {
  if (ticking) return; // previous pass still running — skip, don't stack
  ticking = true;
  try {
    const admin = createAdminClient(); // requires the service-role key
    const { data, error } = await admin
      .from("automation_rules")
      .select("user_id")
      .eq("engine_enabled", true)
      .eq("emergency_stop", false)
      .limit(1000);
    if (error) throw new Error(error.message);

    for (const row of (data ?? []) as { user_id: string }[]) {
      try {
        await runTick(row.user_id, { budget: 10 });
      } catch (err) {
        // One user's failure must never stop the others.
        console.warn(
          `[automation] tick failed for user ${row.user_id}:`,
          err instanceof Error ? err.message : String(err)
        );
      }
    }
    noteTick();
  } catch (err) {
    if (!warnedNoServiceKey) {
      warnedNoServiceKey = true;
      console.warn(
        "[automation] scheduler idle — background automation needs SUPABASE_SERVICE_ROLE_KEY:",
        err instanceof Error ? err.message : String(err)
      );
    }
  } finally {
    ticking = false;
  }
}
