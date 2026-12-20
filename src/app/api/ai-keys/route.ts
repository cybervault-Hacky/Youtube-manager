import { NextResponse } from "next/server";
import { notify, recordActivity } from "@/lib/db/activity";
import { fail, handleApiError, isUser, readJson, requireApiUser } from "@/lib/api";
import { PROVIDERS } from "@/lib/ai/providers";
import { encrypt, maskKey } from "@/lib/crypto";
import { addAiKey, listAiKeys } from "@/lib/db/queries";
import { validateApiKey } from "@/lib/validation";
import type { AiKey, ProviderId } from "@/lib/db/types";

function serialize(key: AiKey) {
  const { encrypted: _encrypted, ...rest } = key;
  return rest;
}

export async function GET(): Promise<NextResponse> {
  try {
    const user = await requireApiUser();
    if (!isUser(user)) return user;
    return NextResponse.json({ keys: (await listAiKeys(user.id)).map(serialize) });
  } catch (err) {
    return handleApiError(err);
  }
}

export async function POST(req: Request): Promise<NextResponse> {
  try {
    const user = await requireApiUser();
    if (!isUser(user)) return user;

    const body = await readJson<{ provider?: string; apiKey?: string; label?: string; model?: string }>(
      req
    );
    const { ok: valid, errors } = validateApiKey(body);
    if (!valid) return fail(400, "Please fix the highlighted fields.", errors);

    const provider = body.provider as ProviderId;
    const info = PROVIDERS[provider];
    const rawKey = body.apiKey!.trim();
    const label = (body.label || "").trim() || `${info.label} key`;
    const model = (body.model || "").trim() || info.defaultModel;
    if (!info.models.includes(model)) {
      return fail(400, "Please fix the highlighted fields.", {
        model: `Choose one of the supported ${info.label} models.`,
      });
    }

    // Credentials are encrypted before they ever touch the database.
    const saved = await addAiKey({
      userId: user.id,
      provider,
      label,
      model,
      encrypted: encrypt(rawKey),
      masked: maskKey(rawKey),
    });
    if (!saved) return fail(500, "Could not save the key.");

    await recordActivity(user.id, "ai_key.add", `Added ${info.label} API key`, `Model default: ${model}`);
    await notify(user.id, {
      type: "info",
      title: `${info.label} key connected`,
      body: "Your key is encrypted at rest. You can generate AI replies now.",
      href: "/dashboard/comments",
    });

    const { encrypted: _e, ...safe } = saved;
    return NextResponse.json({ key: safe }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
