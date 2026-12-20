import { NextResponse } from "next/server";
import { recordActivity } from "@/lib/db/activity";
import { fail, handleApiError, isUser, readJson, requireApiUser } from "@/lib/api";
import { getPersonality, savePersonality } from "@/lib/db/queries";
import type { Personality } from "@/lib/db/types";

function clamp(n: unknown, fallback: number): number {
  const v = Number(n);
  if (!Number.isFinite(v)) return fallback;
  return Math.min(100, Math.max(0, Math.round(v)));
}

export async function GET(): Promise<NextResponse> {
  try {
    const user = await requireApiUser();
    if (!isUser(user)) return user;
    return NextResponse.json({ personality: await getPersonality(user.id) });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function PUT(req: Request): Promise<NextResponse> {
  try {
    const user = await requireApiUser();
    if (!isUser(user)) return user;

    const current = await getPersonality(user.id);
    const body = await readJson<Partial<Personality>>(req);

    const updated: Personality = {
      userId: user.id,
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
      signature:
        typeof body.signature === "string" ? body.signature.trim().slice(0, 80) : current.signature,
      customInstructions:
        typeof body.customInstructions === "string"
          ? body.customInstructions.trim().slice(0, 1000)
          : current.customInstructions,
      updatedAt: new Date().toISOString(),
    };

    await savePersonality(updated);
    await recordActivity(user.id, "personality.update", "AI personality updated");
    return NextResponse.json({ personality: updated });
  } catch (err) {
    return handleApiError(err);
  }
}
