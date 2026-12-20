import { NextResponse } from "next/server";
import { recordActivity } from "@/lib/db/activity";
import { fail, handleApiError, isUser, readJson, requireApiUser } from "@/lib/api";
import { AiProviderError, buildSystemPrompt, PROVIDERS } from "@/lib/ai/providers";
import { aiGenerateForUser, statusForAiError } from "@/lib/ai/service";
import {
  findComment,
  getPersonality,
  listAiKeys,
  saveReply,
} from "@/lib/db/queries";
import { postYouTubeReply } from "@/lib/youtube/oauth";
import { getFreshAccessToken, YouTubeAuthError } from "@/lib/youtube/tokens";

/**
 * POST /api/comments/[id]/reply
 *   { action: "generate" }            → drafts a reply with the user's AI key (real provider call)
 *   { action: "send", text }          → stores the reply (and posts to YouTube when the
 *                                       comment came from an OAuth-connected channel)
 */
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

    if (action === "generate") {
      const keys = await listAiKeys(user.id);
      const key = body.keyId ? keys.find((k) => k.id === body.keyId) : keys[0];
      if (!key) {
        return fail(
          400,
          "No AI API key configured yet.",
          { key: "Add an API key in AI API Settings to generate replies." }
        );
      }

      try {
        const personality = await getPersonality(user.id);
        const { text, key: usedKey } = await aiGenerateForUser({
          userId: user.id,
          keyId: key.id,
          system: buildSystemPrompt(personality),
          user: `Video: ${comment.videoTitle ?? "recent upload"}\nViewer comment: "${comment.text}"`,
        });
        await recordActivity(
          user.id,
          "reply.generate",
          "AI reply drafted",
          `${PROVIDERS[usedKey.provider].label} · ${comment.author}`
        );
        return NextResponse.json({
          text,
          provider: usedKey.provider,
          model: usedKey.model,
        });
      } catch (err) {
        if (err instanceof AiProviderError) {
          return fail(statusForAiError(err.kind), err.message);
        }
        throw err;
      }
    }

    if (action === "send") {
      const text = (body.text ?? "").trim();
      if (text.length < 2) return fail(400, "Write a reply before sending.");
      if (text.length > 2000) return fail(400, "Reply is too long (max 2000 characters).");

      // If this comment came from a live OAuth-connected channel, post it to
      // YouTube with a freshly-validated access token (auto-refreshed; the
      // user is told plainly when the Google grant must be reconnected).
      if (comment.youtubeCommentId && comment.channelId) {
        try {
          const token = await getFreshAccessToken(user.id, comment.channelId);
          const posted = await postYouTubeReply({
            accessToken: token,
            parentCommentId: comment.youtubeCommentId,
            text,
          });
          if (!posted.ok) return fail(502, posted.message);
        } catch (err) {
          if (err instanceof YouTubeAuthError) return fail(409, err.message);
          throw err;
        }
      }

      const keys = await listAiKeys(user.id);
      const provider = keys[0]?.provider ?? "manual";
      const updated = await saveReply(user.id, id, {
        text,
        provider: provider === "openai" || provider === "anthropic" || provider === "google" ? provider : "manual",
        model: keys[0]?.model ?? "manual",
      });

      await recordActivity(
        user.id,
        "reply.generate",
        comment.preview ? "Reply sent (sample comment)" : "Reply posted to YouTube",
        `${comment.author}: ${text.slice(0, 60)}${text.length > 60 ? "…" : ""}`
      );

      return NextResponse.json({ comment: updated });
    }

    return fail(400, "Unknown action.");
  } catch (err) {
    return handleApiError(err);
  }
}
