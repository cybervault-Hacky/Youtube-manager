import type {
  AutomationSettings,
  CategoryAction,
  CategoryRules,
  CommentClassification,
  EngineMode,
} from "@/lib/db/types";

/**
 * Pure decision logic for the automation engine — no I/O, so every rule
 * here is unit-testable and shared by the job handlers and the UI.
 */

/** Which of the three modes the settings currently describe. */
export function modeOf(automation: AutomationSettings): EngineMode {
  if (!automation.engineEnabled) return "off";
  // Mode 1 requires the EXPLICIT opt-in: autoReply ON + review OFF.
  if (automation.autoReply && !automation.reviewBeforeSend) return "automatic";
  // Mode 2 (default): everything else drafts into the approval queue.
  return "approval";
}

/** True when a reply may be published automatically right now (mode only). */
export function isAutomaticMode(automation: AutomationSettings): boolean {
  return modeOf(automation) === "automatic";
}

/** Quiet-hours window check using the SERVER clock (local time HH:MM). */
export function inQuietHours(
  start: string,
  end: string,
  now: Date = new Date()
): boolean {
  const mins = now.getHours() * 60 + now.getMinutes();
  const [sh, sm] = start.split(":").map(Number);
  const [eh, em] = end.split(":").map(Number);
  if (
    !Number.isFinite(sh) ||
    !Number.isFinite(sm) ||
    !Number.isFinite(eh) ||
    !Number.isFinite(em)
  ) {
    return false;
  }
  const s = sh * 60 + sm;
  const e = eh * 60 + em;
  if (s === e) return false;
  return s < e ? mins >= s && mins < e : mins >= s || mins < e;
}

/**
 * Moment the current quiet window ends (used to defer publish jobs).
 * Returns null when quiet hours are off or not active.
 */
export function nextQuietEnd(
  automation: AutomationSettings,
  now: Date = new Date()
): Date | null {
  if (!automation.quietHoursEnabled) return null;
  if (!inQuietHours(automation.quietStart, automation.quietEnd, now)) return null;
  const [eh, em] = automation.quietEnd.split(":").map(Number);
  const end = new Date(now);
  end.setHours(eh, em, 0, 0);
  // Wrapped window (e.g. 22:00–08:00): if "end" already passed today the
  // window runs into tomorrow morning.
  if (end.getTime() <= now.getTime()) end.setDate(end.getDate() + 1);
  return end;
}

/** Next UTC midnight — where daily caps and deferred jobs roll over. */
export function nextMidnightUtc(now: Date = new Date()): Date {
  const d = new Date(now);
  d.setUTCHours(24, 0, 0, 0);
  return d;
}

/**
 * Daily cap check. 0 (the UI's "off") means unlimited; anything else caps
 * engine-published replies per UTC day.
 */
export function capReached(
  automation: AutomationSettings,
  publishedToday: number
): boolean {
  if (automation.maxRepliesPerDay <= 0) return false;
  return publishedToday >= automation.maxRepliesPerDay;
}

/**
 * What the engine does with a classified comment:
 *   skip  → never touch it (marks the comment skipped)
 *   queue → draft goes to the approval queue, never auto-published
 *   auto  → eligible for automatic publishing in Mode 1
 *
 * reviewSpam / reviewAbusive are safety overrides: they can DOWNGRADE
 * auto → queue (so spam/abusive drafts always land in front of a human)
 * but never upgrade a user's explicit `skip`.
 */
export function resolveAction(
  rules: CategoryRules,
  classification: CommentClassification,
  reviewSpam: boolean,
  reviewAbusive: boolean
): CategoryAction {
  const rule = rules[classification] ?? "queue";
  if (classification === "spam" && reviewSpam && rule === "auto") return "queue";
  if (classification === "abusive" && reviewAbusive && rule === "auto") {
    return "queue";
  }
  return rule;
}

/** Seconds the engine must wait after the previous publish (min-delay). */
export function nextPublishMoment(
  automation: AutomationSettings,
  now: Date = new Date()
): Date | null {
  if (automation.minDelaySeconds <= 0) return null;
  if (!automation.lastPublishAt) return null;
  const last = new Date(automation.lastPublishAt).getTime();
  if (!Number.isFinite(last)) return null;
  const at = last + automation.minDelaySeconds * 1000;
  return at > now.getTime() ? new Date(at) : null;
}
