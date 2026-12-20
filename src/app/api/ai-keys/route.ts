import { NextResponse } from "next/server";
import { notify, recordActivity } from "@/lib/activity";
import { fail, handleApiError, isUser, readJson, requireApiUser } from "@/lib/api";
import { PROVIDERS } from "@/lib/ai/providers";
import { encrypt, maskKey } from "@/lib/crypto";
import { addAiKey, listAiKeys } from "@/lib/store/queries";
import { validateApiKey } from "@/lib/validation";
import { uid } from "@/lib/utils";
import type { ProviderId } from "@/lib/store/types";

function serialize(key: ReturnType<typeof listAiKeys>[number]) {
  const { encrypted: _encrypted, ...rest } = key;
  return rest;
}

export async function GET(): Promise<NextResponse> {
  try {
    const user = await requireApiUser();
    if (!isUser(user)) return user;
    return NextResponse.json({ keys: listAiKeys(user.id).map(serialize) });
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

    const record = {
      id: uid("key"),
      userId: user.id,
      provider,
      label: (body.label || "").trim() || `${info.label} key`,
      model: (body.model || "").trim() || info.defaultModel,
      encrypted: encrypt(rawKey),
      masked: maskKey(rawKey),
      createdAt: new Date().toISOString(),
    };

    await addAiKey(record);
    await recordActivity(
      user.id,
      "ai_key.add",
      `Added ${info.label} API key`,
      `Model default: ${record.model}`
    );
    await notify(user.id, {
      type: "info",
      title: `${info.label} key connected`,
      body: "Your key is encrypted at rest. You can generate AI replies now.",
      href: "/dashboard/comments",
    });

    const { encrypted: _e, ...safe } = record;
    return NextResponse.json({ key: safe }, { status: 201 });
  } catch (err) {
    return handleApiError(err);
  }
}
