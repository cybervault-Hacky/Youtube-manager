import { NextResponse } from "next/server";
import { recordActivity } from "@/lib/db/activity";
import { fail, handleApiError, isUser, readJson, requireApiUser } from "@/lib/api";
import { AiProviderError, generateReply, PROVIDERS } from "@/lib/ai/providers";
import { decrypt } from "@/lib/crypto";
import {
  findChannel,
  findComment,
  getChannelTokens,
  getPersonality,
  listAiKeys,
  saveReply,
  touchAiKey,
} from "@/lib/db/queries";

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
        const draft = await generateReply({
          provider: key.provider,
          apiKey: decrypt(key.encrypted),
          model: key.model,
          personality: await getPersonality(user.id),
          comment: comment.text,
          videoTitle: comment.videoTitle,
        });
        await touchAiKey(user.id, key.id);
        await recordActivity(
          user.id,
          "reply.generate",
          "AI reply drafted",
          `${PROVIDERS[key.provider].label} · ${comment.author}`
        );
        return NextResponse.json({ text: draft, provider: key.provider, model: key.model });
      } catch (err) {
        if (err instanceof AiProviderError) return fail(502, err.message);
        throw err;
      }
    }

    if (action === "send") {
      const text = (body.text ?? "").trim();
      if (text.length < 2) return fail(400, "Write a reply before sending.");
      if (text.length > 2000) return fail(400, "Reply is too long (max 2000 characters).");

      // If this comment came from a live OAuth-connected channel, post it to YouTube.
      if (comment.youtubeCommentId && comment.channelId) {
        const tokens = await getChannelTokens(user.id, comment.channelId);
        if (tokens?.accessToken) {
          try {
            const token = tokens.accessToken;
            const res = await fetch("https://www.googleapis.com/youtube/v3/comments", {
              method: "POST",
              headers: {
                "content-type": "application/json",
                authorization: `Bearer ${token}`,
              },
              body: JSON.stringify({
                part: "snippet",
                snippet: { parentId: comment.youtubeCommentId, textOriginal: text },
              }),
            });
            if (!res.ok) {
              return fail(
                502,
                `YouTube rejected the reply (status ${res.status}). The draft was not posted.`
              );
            }
          } catch {
            return fail(
              502,
              "Could not reach YouTube to post the reply. Nothing was posted — try again."
            );
          }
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
