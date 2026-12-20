import { NextResponse } from "next/server";
import { recordActivity } from "@/lib/db/activity";
import { fail, handleApiError, isUser, readJson, requireApiUser } from "@/lib/api";
import { AiProviderError } from "@/lib/ai/providers";
import { statusForAiError } from "@/lib/ai/service";
import { classifyComment, classificationLabel, providerLabel } from "@/lib/comments/ai";
import { findComment, listAiKeys, setCommentClassification } from "@/lib/db/queries";

/**
 * POST /api/comments/[id]/classify  { keyId?, force? }
 *
 * Runs the AI 7-class classifier (positive / question / suggestion /
 * negative / spam / abusive / unclear) through the server-side provider
 * adapter and persists the label. Idempotent unless `force` is set.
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

    const body = await readJson<{ keyId?: string; force?: boolean }>(req).catch(
      (): { keyId?: string; force?: boolean } => ({})
    );

    if (comment.classification && !body.force) {
      return NextResponse.json({
        classification: comment.classification,
        classifiedAt: comment.classifiedAt,
        comment,
      });
    }

    const keys = await listAiKeys(user.id);
    const key = body.keyId ? keys.find((k) => k.id === body.keyId) : keys[0];
    if (!key) {
      return fail(400, "No AI API key configured yet.", {
        key: "Add an API key in AI API Settings to classify comments.",
      });
    }

    try {
      const classification = await classifyComment({
        userId: user.id,
        keyId: key.id,
        comment,
      });
      const updated = await setCommentClassification(user.id, id, classification);

      await recordActivity(
        user.id,
        "comment.classify",
        `Comment classified as ${classificationLabel(classification)}`,
        `${PROVIDER_LABEL(key.provider)} · ${comment.author}: ${comment.text.slice(0, 60)}${
          comment.text.length > 60 ? "…" : ""
        }`,
        comment.channelId
      );

      return NextResponse.json({
        classification,
        classifiedAt: updated?.classifiedAt ?? new Date().toISOString(),
        comment: updated,
      });
    } catch (err) {
      if (err instanceof AiProviderError) {
        await recordActivity(
          user.id,
          "api.error",
          "Comment classification failed",
          `${err.kind}: ${err.message}`.slice(0, 500),
          comment.channelId
        );
        return fail(statusForAiError(err.kind), err.message);
      }
      throw err;
    }
  } catch (err) {
    return handleApiError(err);
  }
}

function PROVIDER_LABEL(provider: string): string {
  return providerLabel(provider as "openai" | "anthropic" | "google");
}
