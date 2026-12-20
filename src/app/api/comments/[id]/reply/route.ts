import { NextResponse } from "next/server";
import { recordActivity } from "@/lib/db/activity";
import { fail, handleApiError, isUser, readJson, requireApiUser } from "@/lib/api";
import { AiProviderError, buildSystemPrompt, PROVIDERS } from "@/lib/ai/providers";
import { aiGenerateForUser, statusForAiError } from "@/lib/ai/service";
import { buildReplyUserPrompt } from "@/lib/comments/ai";
import {
  findComment,
  getAutomation,
  getPersonality,
  listAiKeys,
  markReplyPublished,
  saveDraftReply,
  saveReply,
  setReplyWorkflowStatus,
  updateReplyDraftText,
  countPublishedRepliesToday,
} from "@/lib/db/queries";
import type { CommentRecord } from "@/lib/db/types";
import { postYouTubeReply } from "@/lib/youtube/oauth";
import { getFreshAccessToken, YouTubeAuthError } from "@/lib/youtube/tokens";
import { capReached, modeOf, nextQuietEnd } from "@/lib/automation/policy";

/**
 * POST /api/comments/[id]/reply
 *
 * Comment actions:
 *   { action: "generate" | "regenerate", keyId? }
 *       → AI draft saved as the working reply (context: video + thread).
 *         NEVER publishes unless the user's automatic mode is explicitly
 *         enabled (autoReply ON + reviewBeforeSend OFF); even then quiet
 *         hours and the daily cap hold the reply as a draft.
 *   { action: "edit", text }        → edit the working draft
 *   { action: "approve" }           → draft → approved
 *   { action: "reject" }            → draft/approved → rejected
 *   { action: "publish" }           → approved → posted to YouTube (once)
 *   { action: "send", text }        → legacy direct send (kept working)
 *
 * Duplicate replies are impossible: publishing checks state first and a
 * partial unique index backstops one published reply per comment.
 */

/** Posts the reply to YouTube (or marks it locally for sample comments). */
async function deliverReply(
  user: { id: string },
  comment: CommentRecord,
  text: string
): Promise<{ ok: true; id: string | null } | { ok: false; status: number; message: string }> {
  if (!comment.youtubeCommentId || !comment.channelId) {
    // Sample/preview comment — nothing real to post to; stored locally only.
    return { ok: true, id: null };
  }
  try {
    const token = await getFreshAccessToken(user.id, comment.channelId);
    return await postYouTubeReply({
      accessToken: token,
      parentCommentId: comment.youtubeCommentId,
      text,
    });
  } catch (err) {
    if (err instanceof YouTubeAuthError) {
      return { ok: false, status: 409, message: err.message };
    }
    throw err;
  }
}

export async function POST(
  req: Request,
  ctx: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  try {
    const user = await requireApiUser();
    if (!isUser(user)) return user;
    const { id } = await ctx.params;

    const comment = await findComment(user.id, id);
    if (!comment) return fail(404, "Comment not found.");

    const body = await readJson<{ action?: string; text?: string; keyId?: string }>(req);
    const action = body.action ?? "generate";

    const alreadyReplied =
      comment.status === "replied" || comment.reply?.status === "published";

    /* ── Generate / regenerate a draft ─────────────────────────────────── */
    if (action === "generate" || action === "regenerate") {
      if (alreadyReplied) {
        return fail(409, "This comment already has a published reply.");
      }

      const keys = await listAiKeys(user.id);
      const key = body.keyId ? keys.find((k) => k.id === body.keyId) : keys[0];
      if (!key) {
        return fail(
          400,
          "No AI API key configured yet.",
          { key: "Add an API key in AI API Settings to generate replies." }
        );
      }

      let text: string;
      let usedKey: (typeof keys)[number];
      try {
        // Channel-scoped personality: this channel's override wins over the
        // account default, so each channel can sound different.
        const personality = await getPersonality(user.id, comment.channelId);
        const generated = await aiGenerateForUser({
          userId: user.id,
          keyId: key.id,
          system: buildSystemPrompt(personality),
          user: buildReplyUserPrompt(comment, personality),
        });
        text = generated.text;
        usedKey = generated.key;
      } catch (err) {
        if (err instanceof AiProviderError) {
          await recordActivity(
            user.id,
            "api.error",
            "AI reply generation failed",
            `${err.kind}: ${err.message}`.slice(0, 500),
            comment.channelId
          );
          return fail(statusForAiError(err.kind), err.message);
        }
        throw err;
      }

      const saved = await saveDraftReply(user.id, id, {
        text,
        provider: usedKey.provider,
        model: usedKey.model,
      });

      await recordActivity(
        user.id,
        action === "generate" ? "reply.generate" : "reply.regenerate",
        action === "generate" ? "AI reply drafted" : "AI reply regenerated",
        `${PROVIDERS[usedKey.provider].label} · ${comment.author}`,
        comment.channelId
      );

      /* Automatic mode — explicitly enabled only (engine + autoReply + no review). */
      const automation = await getAutomation(user.id);
      if (modeOf(automation) !== "automatic") {
        return NextResponse.json({
          text,
          provider: usedKey.provider,
          model: usedKey.model,
          comment: saved,
          published: false,
        });
      }

      if (nextQuietEnd(automation)) {
        return NextResponse.json({
          text,
          provider: usedKey.provider,
          model: usedKey.model,
          comment: saved,
          published: false,
          notice: `Automatic mode is on, but quiet hours are active (${automation.quietStart}–${automation.quietEnd}) — saved as a draft instead of publishing.`,
        });
      }

      const publishedToday = await countPublishedRepliesToday(user.id);
      if (capReached(automation, publishedToday)) {
        return NextResponse.json({
          text,
          provider: usedKey.provider,
          model: usedKey.model,
          comment: saved,
          published: false,
          notice: `Automatic mode is on, but today's cap of ${automation.maxRepliesPerDay} replies is reached — saved as a draft.`,
        });
      }

      const delivery = await deliverReply(user, comment, text);
      if (!delivery.ok) {
        await recordActivity(
          user.id,
          "api.error",
          "Reply publish failed",
          `YouTube rejected the reply: ${delivery.message}`.slice(0, 500),
          comment.channelId
        );
        return NextResponse.json({
          text,
          provider: usedKey.provider,
          model: usedKey.model,
          comment: saved,
          published: false,
          publishError: delivery.message,
        });
      }

      const publishedComment = await markReplyPublished(user.id, id, delivery.id);
      await recordActivity(
        user.id,
        "reply.publish",
        comment.preview ? "Auto reply saved (sample comment)" : "Auto reply published to YouTube",
        `${comment.author}: ${text.slice(0, 60)}${text.length > 60 ? "…" : ""}`,
        comment.channelId
      );

      return NextResponse.json({
        text,
        provider: usedKey.provider,
        model: usedKey.model,
        comment: publishedComment ?? saved,
        published: true,
      });
    }

    /* ── Edit the working draft ────────────────────────────────────────── */
    if (action === "edit") {
      const text = (body.text ?? "").trim();
      if (text.length < 2) return fail(400, "Write a reply before saving.");
      if (text.length > 2000) return fail(400, "Reply is too long (max 2000 characters).");
      if (alreadyReplied) return fail(409, "This reply was already published.");

      const updated = await updateReplyDraftText(user.id, id, text);
      if (!updated) {
        return fail(400, "There is no active draft to edit — generate one first.");
      }

      await recordActivity(
        user.id,
        "reply.edit",
        "Reply draft edited",
        `${comment.author}: ${text.slice(0, 60)}${text.length > 60 ? "…" : ""}`,
        comment.channelId
      );
      return NextResponse.json({ comment: updated });
    }

    /* ── Approve / reject ──────────────────────────────────────────────── */
    if (action === "approve" || action === "reject") {
      if (alreadyReplied) {
        return fail(409, "This reply was already published.");
      }
      const next = action === "approve" ? "approved" : "rejected";
      const updated = await setReplyWorkflowStatus(user.id, id, next);
      if (!updated) {
        return fail(
          400,
          action === "approve"
            ? "Generate a draft before approving."
            : "There is no active reply to reject."
        );
      }

      await recordActivity(
        user.id,
        action === "approve" ? "reply.approve" : "reply.reject",
        action === "approve" ? "Reply approved" : "Reply rejected",
        `${comment.author}: ${(updated.reply?.text ?? comment.text).slice(0, 60)}…`,
        comment.channelId
      );
      return NextResponse.json({ comment: updated });
    }

    /* ── Publish an approved reply (explicit user action) ──────────────── */
    if (action === "publish") {
      if (alreadyReplied) {
        return fail(409, "This comment already has a published reply.");
      }
      if (comment.reply?.status !== "approved") {
        return fail(400, "Approve the reply before publishing it.");
      }
      const text = comment.reply.text;

      const delivery = await deliverReply(user, comment, text);
      if (!delivery.ok) {
        await recordActivity(
          user.id,
          "api.error",
          "Reply publish failed",
          `YouTube rejected the reply: ${delivery.message}`.slice(0, 500),
          comment.channelId
        );
        return fail(delivery.status === 409 ? 409 : 502, delivery.message);
      }

      const updated = await markReplyPublished(user.id, id, delivery.id);
      await recordActivity(
        user.id,
        "reply.publish",
        comment.preview ? "Reply saved (sample comment)" : "Reply published to YouTube",
        `${comment.author}: ${text.slice(0, 60)}${text.length > 60 ? "…" : ""}`,
        comment.channelId
      );
      return NextResponse.json({ comment: updated });
    }

    /* ── Legacy direct send (kept working) ─────────────────────────────── */
    if (action === "send") {
      const text = (body.text ?? "").trim();
      if (text.length < 2) return fail(400, "Write a reply before sending.");
      if (text.length > 2000) return fail(400, "Reply is too long (max 2000 characters).");
      if (alreadyReplied) {
        return fail(409, "This comment already has a published reply.");
      }

      const delivery = await deliverReply(user, comment, text);
      if (!delivery.ok) {
        await recordActivity(
          user.id,
          "api.error",
          "Reply publish failed",
          `YouTube rejected the reply: ${delivery.message}`.slice(0, 500),
          comment.channelId
        );
        return fail(delivery.status === 409 ? 409 : 502, delivery.message);
      }

      const keys = await listAiKeys(user.id);
      const provider = keys[0]?.provider ?? "manual";
      const updated = await saveReply(user.id, id, {
        text,
        provider:
          provider === "openai" || provider === "anthropic" || provider === "google"
            ? provider
            : "manual",
        model: keys[0]?.model ?? "manual",
        publishedReplyId: delivery.id,
      });

      await recordActivity(
        user.id,
        "reply.publish",
        comment.preview ? "Reply sent (sample comment)" : "Reply posted to YouTube",
        `${comment.author}: ${text.slice(0, 60)}${text.length > 60 ? "…" : ""}`,
        comment.channelId
      );

      return NextResponse.json({ comment: updated });
    }

    return fail(400, "Unknown action.");
  } catch (err) {
    return handleApiError(err);
  }
}
