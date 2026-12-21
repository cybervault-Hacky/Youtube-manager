import { NextResponse } from "next/server";
import { recordActivity } from "@/lib/db/activity";
import { fail, handleApiError, isUser, readJson, requireApiUser } from "@/lib/api";
import {
  deleteChannelPersonality,
  findChannel,
  getPersonality,
  savePersonality,
} from "@/lib/db/queries";
import type { Personality, PersonalityPreset, ReplyLength } from "@/lib/db/types";

function clamp(n: unknown, fallback: number): number {
  const v = Number(n);
  if (!Number.isFinite(v)) return fallback;
  return Math.min(100, Math.max(0, Math.round(v)));
}

const PRESETS: PersonalityPreset[] = [
  "friendly",
  "funny",
  "professional",
  "casual",
  "custom",
];
const LENGTHS: ReplyLength[] = ["short", "medium", "detailed"];

/** Validates the channel scope of a personality payload. */
async function resolveScope(
  userId: string,
  raw: unknown
): Promise<{ ok: true; channelId: string | null } | { ok: false; error: string }> {
  if (raw === undefined || raw === null || raw === "") return { ok: true, channelId: null };
  if (typeof raw !== "string") return { ok: false, error: "channelId must be a channel id." };
  const channel = await findChannel(userId, raw);
  if (!channel) return { ok: false, error: "Channel not found." };
  return { ok: true, channelId: channel.id };
}

/**
 * GET /api/personality?channelId=… — personality for one scope.
 * Returns `override: true` when the channel has its own saved profile.
 */
export async function GET(req: Request): Promise<NextResponse> {
  try {
    const user = await requireApiUser();
    if (!isUser(user)) return user;

    const channelId = new URL(req.url).searchParams.get("channelId") || null;
    if (channelId) {
      const channel = await findChannel(user.id, channelId);
      if (!channel) return fail(404, "Channel not found.");
    }

    const personality = await getPersonality(user.id, channelId);
    return NextResponse.json({
      personality,
      override: channelId != null && personality.channelId === channelId,
    });
  } catch (err) {
    return handleApiError(err);
  }
}

/**
 * PUT /api/personality — saves the profile for one scope.
 *
 * Body: full Personality fields + optional `channelId` (null/absent =
 * account default; a channel id = that channel's override). Settings are
 * stored per user AND per channel, so each channel can sound different.
 */
export async function PUT(req: Request): Promise<NextResponse> {
  try {
    const user = await requireApiUser();
    if (!isUser(user)) return user;

    const body = await readJson<Partial<Personality>>(req);
    const scope = await resolveScope(user.id, body.channelId);
    if (!scope.ok) return fail(400, scope.error);
    const channelId = scope.channelId;

    // Seed from the scope's current profile so omitted fields keep their
    // current value instead of silently reverting to built-in defaults.
    const current = await getPersonality(user.id, channelId);

    const updated: Personality = {
      userId: user.id,
      channelId,
      preset: PRESETS.includes(body.preset as PersonalityPreset)
        ? (body.preset as PersonalityPreset)
        : current.preset,
      warmth: clamp(body.warmth, current.warmth),
      humor: clamp(body.humor, current.humor),
      formality: clamp(body.formality, current.formality),
      language:
        typeof body.language === "string" && body.language.trim().length > 0
          ? body.language.trim().slice(0, 40)
          : current.language,
      emojiPolicy: ["never", "occasional", "frequent"].includes(body.emojiPolicy ?? "")
        ? (body.emojiPolicy as Personality["emojiPolicy"])
        : current.emojiPolicy,
      autoLanguage:
        typeof body.autoLanguage === "boolean" ? body.autoLanguage : current.autoLanguage,
      casualSlang: typeof body.casualSlang === "boolean" ? body.casualSlang : current.casualSlang,
      avoidRepetitive:
        typeof body.avoidRepetitive === "boolean"
          ? body.avoidRepetitive
          : current.avoidRepetitive,
      replyLength: LENGTHS.includes(body.replyLength as ReplyLength)
        ? (body.replyLength as ReplyLength)
        : current.replyLength,
      signature:
        typeof body.signature === "string" ? body.signature.trim().slice(0, 80) : current.signature,
      customInstructions:
        typeof body.customInstructions === "string"
          ? body.customInstructions.trim().slice(0, 1000)
          : current.customInstructions,
      updatedAt: new Date().toISOString(),
    };

    await savePersonality(updated);
    await recordActivity(
      user.id,
      "personality.update",
      channelId ? "Channel personality updated" : "Account personality updated",
      channelId
        ? (await findChannel(user.id, channelId))?.title ?? undefined
        : "Applies to all channels without an override"
    );
    return NextResponse.json({ personality: updated, override: channelId != null });
  } catch (err) {
    return handleApiError(err);
  }
}

/**
 * DELETE /api/personality?channelId=… — removes a channel override so the
 * channel falls back to the account default.
 */
export async function DELETE(req: Request): Promise<NextResponse> {
  try {
    const user = await requireApiUser();
    if (!isUser(user)) return user;

    const channelId = new URL(req.url).searchParams.get("channelId");
    if (!channelId) return fail(400, "channelId is required to reset a channel profile.");
    const channel = await findChannel(user.id, channelId);
    if (!channel) return fail(404, "Channel not found.");

    const removed = await deleteChannelPersonality(user.id, channelId);
    if (removed) {
      await recordActivity(
        user.id,
        "personality.update",
        "Channel personality reset to account default",
        channel.title
      );
    }

    const personality = await getPersonality(user.id, null);
    return NextResponse.json({ personality, override: false, removed });
  } catch (err) {
    return handleApiError(err);
  }
}
