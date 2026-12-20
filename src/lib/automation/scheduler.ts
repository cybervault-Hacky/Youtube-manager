import "server-only";
import { createAdminClient } from "@/lib/supabase/admin";
import { systemPass } from "@/lib/supabase/system";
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

export interface SchedulerPassResult {
  ok: boolean;
  /** Users whose engine was ticked in this pass. */
  users: number;
  /** True when another pass was already running (overlap guard). */
  skipped?: boolean;
  error?: string;
}

/**
 * One scheduler pass over every user with a live engine. Shared by the
 * in-process interval AND the CRON_SECRET-protected HTTP endpoint, so both
 * paths run identical code: emergency-stopped users are excluded by the
 * enumeration filter, and each user's handlers re-check the stop flag too.
 */
export async function runSchedulerPass(): Promise<SchedulerPassResult> {
  if (ticking) return { ok: true, users: 0, skipped: true }; // don't stack passes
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

    let users = 0;
    for (const row of (data ?? []) as { user_id: string }[]) {
      try {
        // System pass: no session exists here — getDb() uses the service
        // role for every query inside this tick (all scoped by user_id).
        await systemPass.run(true, () => runTick(row.user_id, { budget: 10 }));
        users += 1;
      } catch (err) {
        // One user's failure must never stop the others.
        console.warn(
          `[automation] tick failed for user ${row.user_id}:`,
          err instanceof Error ? err.message : String(err)
        );
      }
    }
    noteTick();
    return { ok: true, users };
  } catch (err) {
    if (!warnedNoServiceKey) {
      warnedNoServiceKey = true;
      console.warn(
        "[automation] scheduler idle — background automation needs SUPABASE_SERVICE_ROLE_KEY:",
        err instanceof Error ? err.message : String(err)
      );
    }
    return {
      ok: false,
      users: 0,
      error: err instanceof Error ? err.message : String(err),
    };
  } finally {
    ticking = false;
  }
}

/** Interval wrapper — failures are reported inside runSchedulerPass. */
function globalTick(): void {
  void runSchedulerPass();
}
