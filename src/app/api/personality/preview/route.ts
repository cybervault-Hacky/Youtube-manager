import { NextResponse } from "next/server";
import { recordActivity } from "@/lib/db/activity";
import { fail, handleApiError, isUser, readJson, requireApiUser } from "@/lib/api";
import { AiProviderError, buildSystemPrompt, PROVIDERS } from "@/lib/ai/providers";
import { aiGenerateForUser, statusForAiError } from "@/lib/ai/service";
import { buildReplyUserPrompt } from "@/lib/comments/ai";
import { findChannel, getPersonality, listAiKeys } from "@/lib/db/queries";
import type { CommentRecord, Personality } from "@/lib/db/types";

/**
 * POST /api/personality/preview — REAL AI generation, zero side effects.
 *
 * { text: string, channelId?: string | null }
 *
 * Builds the exact system prompt (safety rules + reply settings included)
 * and user prompt the engine would use for that channel's scope, runs it
 * through the user's stored key, and returns the draft. Nothing is saved,
 * nothing is published. Errors from the provider surface verbatim.
 */

// Light per-user throttle so a double-click cannot burn provider credits.
const lastPreviewAt = new Map<string, number>();

function syntheticComment(text: string, personality: Personality): CommentRecord {
  return {
    id: "preview",
    userId: personality.userId,
    channelId: personality.channelId,
    author: "Sample viewer",
    authorHandle: "",
    avatarHue: 210,
    text,
    videoTitle: "your latest video",
    likes: 0,
    createdAt: new Date().toISOString(),
    status: "new",
    sentiment: "neutral",
    preview: true,
    existingReplies: [],
  };
}

export async function POST(req: Request): Promise<NextResponse> {
  try {
    const user = await requireApiUser();
    if (!isUser(user)) return user;

    const body = await readJson<{ text?: string; channelId?: string | null }>(req);
    const text = (body.text ?? "").trim();
    if (text.length < 2) return fail(400, "Write a sample comment to preview a reply.");
    if (text.length > 1000) return fail(400, "Sample comment is too long (max 1000 characters).");

    const last = lastPreviewAt.get(user.id) ?? 0;
    if (Date.now() - last < 1000) {
      return fail(429, "Previewing too quickly — one second between previews.");
    }

    if (body.channelId != null && body.channelId !== "") {
      const channel = await findChannel(user.id, body.channelId);
      if (!channel) return fail(404, "Channel not found.");
    }
    const channelId = body.channelId || null;

    const keys = await listAiKeys(user.id);
    const key = keys[0];
    if (!key) {
      return fail(400, "No AI API key configured yet.", {
        key: "Add an API key in AI API Settings to preview replies.",
      });
    }

    const personality = await getPersonality(user.id, channelId);
    let textOut: string;
    try {
      const generated = await aiGenerateForUser({
        userId: user.id,
        keyId: key.id,
        system: buildSystemPrompt(personality),
        user: buildReplyUserPrompt(syntheticComment(text, personality), personality),
      });
      textOut = generated.text;
      lastPreviewAt.set(user.id, Date.now());
    } catch (err) {
      if (err instanceof AiProviderError) {
        return fail(statusForAiError(err.kind), err.message);
      }
      throw err;
    }

    await recordActivity(
      user.id,
      "personality.preview",
      "Reply preview generated",
      `${PROVIDERS[key.provider].label} · ${text.slice(0, 60)}${text.length > 60 ? "…" : ""}`
    );

    return NextResponse.json({
      preview: {
        text: textOut,
        provider: key.provider,
        providerLabel: PROVIDERS[key.provider].label,
        model: key.model,
        scope: channelId ? "channel" : "account",
      },
    });
  } catch (err) {
    return handleApiError(err);
  }
}
