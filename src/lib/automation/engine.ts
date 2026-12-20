import "server-only";
import { recordActivity } from "@/lib/db/activity";
import {
  claimJobs,
  deferJob,
  enqueueJob,
  failJob,
  findChannel,
  findComment,
  findEligibleNewComments,
  getAutomation,
  getPersonality,
  listAiKeys,
  listChannels,
  markReplyPublished,
  recoverStaleJobs,
  saveDraftReply,
  setAutomationAttempts,
  setCommentClassification,
  succeedJob,
  touchAutomationLastPublish,
  updateCommentStatus,
  countPublishedRepliesToday,
} from "@/lib/db/queries";
import type {
  AutomationJob,
  AutomationSettings,
  Channel,
  CommentRecord,
} from "@/lib/db/types";
import { AiProviderError, buildSystemPrompt, PROVIDERS } from "@/lib/ai/providers";
import { aiGenerateForUser } from "@/lib/ai/service";
import { buildReplyUserPrompt, classifyComment } from "@/lib/comments/ai";
import { syncOneChannel } from "@/lib/comments/sync";
import { postYouTubeReply } from "@/lib/youtube/oauth";
import { getFreshAccessToken, YouTubeAuthError } from "@/lib/youtube/tokens";
import { YouTubeApiError } from "@/lib/youtube/data";
import {
  capReached,
  modeOf,
  nextMidnightUtc,
  nextPublishMoment,
  nextQuietEnd,
  resolveAction,
} from "@/lib/automation/policy";
import { noteTick } from "@/lib/automation/clock";

/**
 * The automation engine — a DB-backed job queue drained by a background
 * scheduler (see scheduler.ts / instrumentation.ts). Nothing here runs on
 * browser timers; every action is a durable row in automation_jobs.
 *
 * Job types:
 *   sync_channel    → pull new YouTube comments for one channel
 *   process_comment → classify + rule-resolve + AI draft (+ enqueue publish)
 *   publish_reply   → deliver an engine-approved draft to YouTube
 *
 * Every handler re-reads settings and re-checks eligibility at execution
 * time, so changing settings (or hitting the emergency stop) takes effect
 * on the very next job — not just on future enqueues.
 */

export interface JobOutcome {
  kind: "succeed" | "defer" | "fail";
  runAfter?: string;
  message?: string;
  retryAt?: string;
  terminal?: boolean;
  note?: string;
  /** Channel the failure happened on (for api.error activity records). */
  channelId?: string | null;
}

export interface TickResult {
  /** Jobs claimed and run in this tick. */
  processed: number;
  /** New jobs enqueued (syncs + comment processing). */
  enqueued: { syncs: number; processes: number };
  outcomes: { type: AutomationJob["type"]; kind: JobOutcome["kind"]; note?: string }[];
  /** True when the tick stopped because it hit the budget. */
  truncated: boolean;
  /** Stale-job recovery performed at the start of this tick (0/0 when clean). */
  recovered: { recovered: number; failed: number };
}

const EMERGENCY_RETRY_MS = 120_000;

/**
 * A deferred job re-claims at its target moment — but never further away
 * than the re-check horizon, so changing a setting (cap, quiet hours,
 * min-delay) takes effect on the next claim instead of hours later.
 * Tests shrink this via AUTOMATION_RECHECK_MS.
 */
function recheckMs(): number {
  const raw = Number(process.env.AUTOMATION_RECHECK_MS ?? 30_000);
  return Number.isFinite(raw) && raw >= 100 ? raw : 30_000;
}

function deferAt(target: Date): JobOutcome {
  const horizon = Date.now() + recheckMs();
  const at = Math.min(target.getTime(), horizon);
  return { kind: "defer", runAfter: new Date(at).toISOString() };
}

function iso(d: Date): string {
  return d.toISOString();
}

/* ── Enqueue phase ──────────────────────────────────────────────────────── */

/** Channels the engine may touch: OAuth, connected, enabled, real id. */
export function engineChannels(channels: Channel[]): Channel[] {
  return channels.filter(
    (c) => c.source === "oauth" && c.status === "connected" && c.automationEnabled && c.youtubeId
  );
}

function syncDue(channel: Channel, automation: AutomationSettings, force: boolean, now: Date): boolean {
  if (force) return true;
  if (!channel.lastSyncedAt) return true;
  const last = new Date(channel.lastSyncedAt).getTime();
  if (!Number.isFinite(last)) return true;
  return now.getTime() - last >= automation.syncIntervalMinutes * 60_000;
}

/**
 * Enqueues due work: scheduled channel re-syncs + the eligible comment
 * backlog. Idempotent — enqueueJob collapses duplicates via dedup keys, so
 * calling this on every tick (or via "Run now") never piles up jobs.
 */
async function enqueueDue(
  userId: string,
  automation: AutomationSettings,
  force: boolean
): Promise<{ syncs: number; processes: number }> {
  if (!automation.engineEnabled || automation.emergencyStop) {
    return { syncs: 0, processes: 0 };
  }

  const now = new Date();
  const channels = engineChannels(await listChannels(userId));
  let syncs = 0;
  for (const channel of channels) {
    if (!syncDue(channel, automation, force, now)) continue;
    const job = await enqueueJob(userId, {
      type: "sync_channel",
      payload: { channelId: channel.id },
      dedupKey: `sync:${channel.id}`,
      maxAttempts: 3,
    });
    if (job) syncs += 1;
  }

  // Without an AI key nothing can be classified or drafted — the dashboard
  // surfaces this as a warning instead of churning empty jobs.
  const keys = await listAiKeys(userId);
  if (keys.length === 0) return { syncs, processes: 0 };

  const eligible = await findEligibleNewComments(userId, {
    channelIds: new Set(channels.map((c) => c.id)),
    maxAttempts: 1 + automation.maxGenerationRetries,
    limit: 20,
  });

  let processes = 0;
  for (const comment of eligible) {
    const job = await enqueueJob(userId, {
      type: "process_comment",
      payload: { commentId: comment.id },
      dedupKey: `generate:${comment.id}`,
      maxAttempts: 1 + automation.maxGenerationRetries,
    });
    if (job) processes += 1;
  }
  return { syncs, processes };
}

/* ── Job handlers ───────────────────────────────────────────────────────── */

function deferIn(ms: number): JobOutcome {
  return { kind: "defer", runAfter: iso(new Date(Date.now() + ms)) };
}

async function handleSyncChannel(
  userId: string,
  job: AutomationJob
): Promise<JobOutcome> {
  const automation = await getAutomation(userId);
  if (automation.emergencyStop) return deferIn(EMERGENCY_RETRY_MS);
  if (!automation.engineEnabled) return { kind: "succeed", note: "engine off" };

  const channelId = job.payload.channelId ?? "";
  const channel = await findChannel(userId, channelId);
  if (
    !channel ||
    !channel.automationEnabled ||
    channel.status !== "connected" ||
    channel.source !== "oauth" ||
    !channel.youtubeId
  ) {
    return { kind: "succeed", note: "channel no longer eligible" };
  }

  try {
    await syncOneChannel(userId, channel);
    return { kind: "succeed" };
  } catch (err) {
    if (err instanceof YouTubeAuthError) {
      return {
        kind: "fail",
        channelId: channel.id,
        message: `YouTube authorization failed for ${channel.title} — reconnect the channel. (${err.message})`,
      };
    }
    if (err instanceof YouTubeApiError) {
      if (err.reason === "quota") {
        // Daily quota — retry after the reset instead of burning attempts fast.
        const later = new Date(Date.now() + 6 * 60 * 60 * 1000);
        return { kind: "fail", channelId: channel.id, message: err.message, retryAt: iso(later) };
      }
      return { kind: "fail", channelId: channel.id, message: err.message };
    }
    return {
      kind: "fail",
      channelId: channel.id,
      message: `Sync failed: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}

async function handleProcessComment(
  userId: string,
  job: AutomationJob
): Promise<JobOutcome> {
  const automation = await getAutomation(userId);
  if (automation.emergencyStop) return deferIn(EMERGENCY_RETRY_MS);
  if (!automation.engineEnabled) return { kind: "succeed", note: "engine off" };

  const commentId = job.payload.commentId ?? "";
  const comment = await findComment(userId, commentId);
  if (!comment) return { kind: "succeed", note: "comment gone" };

  // Eligibility gates — a stale job for an ineligible comment ends quietly
  // (the backlog filter prevents re-enqueue, so no churn).
  if (comment.preview || !comment.youtubeCommentId) {
    return { kind: "succeed", note: "not a real comment" };
  }
  if (comment.status !== "new") return { kind: "succeed", note: "already handled" };
  if (comment.reply) return { kind: "succeed", note: "already has a reply" };

  const channel = comment.channelId ? await findChannel(userId, comment.channelId) : null;
  if (
    !channel ||
    channel.source !== "oauth" ||
    channel.status !== "connected" ||
    !channel.automationEnabled
  ) {
    return { kind: "succeed", note: "channel not eligible" };
  }

  // Daily cap in automatic mode — checked BEFORE spending an AI attempt so
  // a cap-held comment does not burn its retry budget while it waits.
  if (modeOf(automation) === "automatic") {
    const publishedToday = await countPublishedRepliesToday(userId);
    if (capReached(automation, publishedToday)) {
      return { ...deferAt(nextMidnightUtc()), note: "daily cap" };
    }
  }

  // Blocked words: never auto-handled — park the comment for manual review.
  const lowered = comment.text.toLowerCase();
  if (
    automation.blockedWords.some((w) => w.trim() && lowered.includes(w.trim().toLowerCase()))
  ) {
    await updateCommentStatus(userId, comment.id, "skipped");
    await recordActivity(
      userId,
      "comment.skip",
      "Comment skipped (blocked word)",
      `${comment.author}: ${comment.text.slice(0, 60)}${comment.text.length > 60 ? "…" : ""}`,
      comment.channelId
    );
    return { kind: "succeed", note: "blocked word" };
  }

  // AI key selection: the configured key when it still exists, else newest.
  const keys = await listAiKeys(userId);
  const key =
    (automation.aiKeyId ? keys.find((k) => k.id === automation.aiKeyId) : undefined) ??
    keys[0];
  if (!key) return { kind: "succeed", note: "no AI key" };

  // One attempt per run covers classify + generate (the retry budget the
  // user configured via maxGenerationRetries).
  const attemptsSoFar = comment.automationAttempts ?? 0;
  const attempts = attemptsSoFar + 1;
  await setAutomationAttempts(userId, comment.id, attempts);

  // 1) Classify (unless already done).
  let classification = comment.classification;
  if (!classification) {
    try {
      classification = await classifyComment({ userId, keyId: key.id, comment });
    } catch (err) {
      return aiFailure(err, "classification", comment.channelId);
    }
    await setCommentClassification(userId, comment.id, classification);
    await recordActivity(
      userId,
      "comment.classify",
      `Comment classified as ${classification} (automation)`,
      `${PROVIDERS[key.provider].label} · ${comment.author}: ${comment.text.slice(0, 60)}${
        comment.text.length > 60 ? "…" : ""
      }`,
      comment.channelId
    );
  }

  // 2) Category rule → skip / queue / auto.
  const action = resolveAction(
    automation.categoryRules,
    classification,
    automation.reviewSpam,
    automation.reviewAbusive
  );

  if (action === "skip") {
    await updateCommentStatus(userId, comment.id, "skipped");
    await recordActivity(
      userId,
      "comment.skip",
      `Comment auto-skipped (${classification} rule)`,
      `${comment.author}: ${comment.text.slice(0, 60)}${comment.text.length > 60 ? "…" : ""}`,
      comment.channelId
    );
    return { kind: "succeed", note: `rule skip (${classification})` };
  }

  const mode = modeOf(automation);
  const willPublish = mode === "automatic" && action === "auto";

  // 4) Generate the draft with the channel's personality (override →
  // account default) + AI key.
  let text: string;
  try {
    const personality = await getPersonality(userId, comment.channelId);
    const generated = await aiGenerateForUser({
      userId,
      keyId: key.id,
      system: buildSystemPrompt(personality),
      user: buildReplyUserPrompt(comment, personality),
    });
    text = generated.text;
  } catch (err) {
    return aiFailure(err, "generation", comment.channelId);
  }

  await saveDraftReply(userId, comment.id, {
    text,
    provider: key.provider,
    model: key.model,
    source: "engine",
  });
  await recordActivity(
    userId,
    "reply.generate",
    mode === "automatic" ? "AI reply drafted (automation)" : "AI reply drafted (approval queue)",
    `${PROVIDERS[key.provider].label} · ${comment.author}`,
    comment.channelId
  );

  // 5) Mode 1 + auto rule → queue the publish job (min-delay, quiet hours
  // and caps are re-checked at publish time against the freshest settings).
  if (willPublish) {
    await enqueueJob(userId, {
      type: "publish_reply",
      payload: { commentId: comment.id },
      dedupKey: `publish:${comment.id}`,
      maxAttempts: 5,
    });
  }

  return { kind: "succeed", note: willPublish ? "drafted + queued publish" : "drafted to queue" };
}

function aiFailure(err: unknown, phase: string, channelId?: string | null): JobOutcome {
  if (err instanceof AiProviderError) {
    const hard = err.kind === "invalid_key" || err.kind === "bad_request";
    return {
      kind: "fail",
      channelId: channelId ?? null,
      message: `AI ${phase} failed (${err.kind}): ${err.message}`,
      terminal: hard,
    };
  }
  return {
    kind: "fail",
    channelId: channelId ?? null,
    message: `AI ${phase} failed: ${err instanceof Error ? err.message : String(err)}`,
  };
}

async function handlePublishReply(
  userId: string,
  job: AutomationJob
): Promise<JobOutcome> {
  const automation = await getAutomation(userId);
  if (automation.emergencyStop) return deferIn(EMERGENCY_RETRY_MS);
  if (!automation.engineEnabled) return { kind: "succeed", note: "engine off" };

  const commentId = job.payload.commentId ?? "";
  const comment = await findComment(userId, commentId);
  if (!comment) return { kind: "succeed", note: "comment gone" };

  // Idempotency: only an unpublished reply may be delivered, ever.
  if (!comment.reply || comment.reply.status === "published") {
    return { kind: "succeed", note: "already published" };
  }
  if (comment.preview || !comment.youtubeCommentId) {
    return { kind: "succeed", note: "not a real comment" };
  }

  // Re-read the world at publish time: settings, channel, rules, caps.
  if (modeOf(automation) !== "automatic") {
    return { kind: "succeed", note: "approval mode — draft kept" };
  }

  const channel = comment.channelId ? await findChannel(userId, comment.channelId) : null;
  if (!channel || channel.status !== "connected" || !channel.automationEnabled) {
    return { kind: "succeed", note: "channel disabled — draft kept" };
  }

  if (comment.classification) {
    const action = resolveAction(
      automation.categoryRules,
      comment.classification,
      automation.reviewSpam,
      automation.reviewAbusive
    );
    if (action !== "auto") {
      return { kind: "succeed", note: `rule is now ${action} — draft kept` };
    }
  }

  // Quiet hours → defer to the end of the window.
  const quietEnd = nextQuietEnd(automation);
  if (quietEnd) return { ...deferAt(quietEnd), note: "quiet hours" };

  // Daily cap → defer to next UTC midnight.
  const publishedToday = await countPublishedRepliesToday(userId);
  if (capReached(automation, publishedToday)) {
    return { ...deferAt(nextMidnightUtc()), note: "daily cap" };
  }

  // Minimum delay between replies (YouTube API pacing).
  const pacing = nextPublishMoment(automation);
  if (pacing) return { ...deferAt(pacing), note: "min delay" };

  const text = comment.reply.text;
  let delivered: { ok: true; id: string | null } | { ok: false; status: number; message: string };
  try {
    const token = await getFreshAccessToken(userId, channel.id);
    delivered = await postYouTubeReply({
      accessToken: token,
      parentCommentId: comment.youtubeCommentId!,
      text,
    });
  } catch (err) {
    if (err instanceof YouTubeAuthError) {
      return {
        kind: "fail",
        channelId: channel.id,
        message: `YouTube authorization failed — reconnect ${channel.title}. (${err.message})`,
      };
    }
    return {
      kind: "fail",
      channelId: channel.id,
      message: `Publish failed: ${err instanceof Error ? err.message : String(err)}`,
    };
  }

  if (!delivered.ok) {
    return { ...publishFailure(delivered.status, delivered.message), channelId: channel.id };
  }

  await markReplyPublished(userId, comment.id, delivered.id);
  await touchAutomationLastPublish(userId);
  await recordActivity(
    userId,
    "reply.publish",
    "Auto reply published (automation)",
    `${comment.author}: ${text.slice(0, 60)}${text.length > 60 ? "…" : ""}`,
    comment.channelId
  );
  return { kind: "succeed", note: "published" };
}

/** Maps YouTube's rejection to retry / backoff / terminal job failure. */
function publishFailure(status: number, message: string): JobOutcome {
  if (status === 429) {
    const later = new Date(Date.now() + 10 * 60 * 1000);
    return { kind: "fail", message: `${message} Rate limited — retrying shortly.`, retryAt: iso(later) };
  }
  if (status === 403 && /quota/i.test(message)) {
    const later = new Date(Date.now() + 6 * 60 * 60 * 1000);
    return { kind: "fail", message, retryAt: iso(later) };
  }
  if (status >= 400 && status < 500) {
    // The comment is gone, disabled, or the request is invalid — retrying
    // cannot help, and we must never keep hammering an unavailable target.
    return {
      kind: "fail",
      message: `${message} The comment may be deleted or replies are disabled.`,
      terminal: true,
    };
  }
  return { kind: "fail", message };
}

async function runJob(userId: string, job: AutomationJob): Promise<JobOutcome> {
  switch (job.type) {
    case "sync_channel":
      return handleSyncChannel(userId, job);
    case "process_comment":
      return handleProcessComment(userId, job);
    case "publish_reply":
      return handlePublishReply(userId, job);
    default:
      return { kind: "fail", message: `Unknown job type: ${job.type}`, terminal: true };
  }
}

/* ── Tick ───────────────────────────────────────────────────────────────── */

/**
 * One engine tick: enqueue due work, then drain claimed jobs until the
 * budget runs out. Safe to call from the background scheduler, from the
 * dashboard's "Run now" button, or from tests (AUTOMATION_TICK_MS=0 keeps
 * the scheduler off; a manual tick still works).
 */
export async function runTick(
  userId: string,
  opts: { budget?: number; force?: boolean } = {}
): Promise<TickResult> {
  const budget = Math.max(1, Math.min(100, Math.floor(opts.budget ?? 25)));
  const result: TickResult = {
    processed: 0,
    enqueued: { syncs: 0, processes: 0 },
    outcomes: [],
    truncated: false,
    recovered: { recovered: 0, failed: 0 },
  };

  const automation = await getAutomation(userId);

  // Crash recovery first: jobs abandoned by a dead worker (stale `running`
  // locks) become claimable again before we enqueue or drain anything.
  // No-op — a single select — when nothing is stuck.
  result.recovered = await recoverStaleJobs(userId);

  result.enqueued = await enqueueDue(userId, automation, opts.force === true);

  while (result.processed < budget) {
    const batch = await claimJobs(userId, Math.min(5, budget - result.processed));
    if (batch.length === 0) break;

    for (const job of batch) {
      let outcome: JobOutcome;
      try {
        outcome = await runJob(userId, job);
      } catch (err) {
        outcome = {
          kind: "fail",
          message: `Unexpected engine error: ${err instanceof Error ? err.message : String(err)}`,
        };
      }

      if (outcome.kind === "succeed") {
        await succeedJob(userId, job.id);
      } else if (outcome.kind === "defer") {
        await deferJob(userId, job.id, outcome.runAfter ?? iso(new Date(Date.now() + EMERGENCY_RETRY_MS)));
      } else {
        await failJob(userId, job, outcome.message ?? "Unknown failure", {
          retryAt: outcome.retryAt,
          terminal: outcome.terminal,
        });
        await recordActivity(
          userId,
          "api.error",
          `Automation failed (${job.type.replace(/_/g, " ")})`,
          `${outcome.message ?? "Unknown failure"}`.slice(0, 500),
          outcome.channelId ?? null
        );
      }

      result.processed += 1;
      result.outcomes.push({ type: job.type, kind: outcome.kind, note: outcome.note });
    }

    if (batch.length === 0) break;
  }

  // If we stopped exactly at the budget with work likely remaining, say so.
  if (result.processed >= budget) {
    const remaining = await claimJobs(userId, 1);
    if (remaining.length > 0) {
      // Put the probe job back — it was claimed only to check for leftovers.
      await deferJob(userId, remaining[0].id, iso(new Date(Date.now() - 1000)));
      result.truncated = true;
    }
  }

  noteTick();
  return result;
}
