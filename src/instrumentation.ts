/**
 * Next.js instrumentation hook — boots the background automation scheduler
 * inside the server process (see src/lib/automation/scheduler.ts).
 *
 * Runs once per server boot (Node.js runtime only). The scheduler itself
 * is a no-op when AUTOMATION_TICK_MS=0, which is how tests keep full
 * control of ticks while still exercising the exact production code path.
 */
export async function register(): Promise<void> {
  // Only the Node.js server runtime runs the scheduler (skip the edge bundle).
  if (process.env.NEXT_RUNTIME === "edge") return;
  const { startAutomationScheduler } = await import("@/lib/automation/scheduler");
  startAutomationScheduler();
}
