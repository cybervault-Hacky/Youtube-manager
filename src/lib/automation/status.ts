import "server-only";
import { getAutomation, jobStats, listAiKeys, listChannels } from "@/lib/db/queries";
import type { AutomationStatus } from "@/lib/db/types";
import { modeOf } from "@/lib/automation/policy";
import { getLastTickAt } from "@/lib/automation/clock";
import { schedulerInfo } from "@/lib/automation/scheduler";
import { engineChannels } from "@/lib/automation/engine";

/**
 * The dashboard's automation status: queue depths, the latest engine error
 * (verbatim), scheduler liveness and actionable configuration warnings.
 * Computed server-side so the page shows real state without a client round
 * trip, and refreshed by the client after every action.
 */
export async function buildAutomationStatus(userId: string): Promise<AutomationStatus> {
  const [automation, stats, keys, channels] = await Promise.all([
    getAutomation(userId),
    jobStats(userId),
    listAiKeys(userId),
    listChannels(userId),
  ]);

  const warnings: string[] = [];
  if (automation.emergencyStop) {
    warnings.push("Emergency stop is ON — the engine is frozen until you resume it.");
  }
  if (automation.engineEnabled && keys.length === 0) {
    warnings.push("No AI API key configured — the engine cannot classify or draft replies.");
  }
  const live = engineChannels(channels);
  if (automation.engineEnabled && !automation.emergencyStop && live.length === 0) {
    warnings.push(
      channels.some((c) => c.status === "pending")
        ? "A channel needs reconnecting before the engine can sync it."
        : "No connected channel with automation enabled — the engine has nothing to sync."
    );
  }
  if (automation.engineEnabled && automation.autoReply && automation.reviewBeforeSend) {
    warnings.push(
      "Auto-reply is on but review-before-send is still on — drafts wait in the approval queue instead of publishing."
    );
  }

  return {
    mode: modeOf(automation),
    engineEnabled: automation.engineEnabled,
    emergencyStop: automation.emergencyStop,
    queue: { pending: stats.pending, running: stats.running, failed: stats.failed },
    lastError: stats.recentFailures[0]
      ? {
          type: stats.recentFailures[0].type,
          message: stats.recentFailures[0].message,
          at: stats.recentFailures[0].at,
        }
      : null,
    recentFailures: stats.recentFailures,
    lastTickAt: getLastTickAt(),
    scheduler: schedulerInfo(),
    warnings,
  };
}
