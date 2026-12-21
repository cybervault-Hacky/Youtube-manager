import { NextResponse } from "next/server";
import { fail, handleApiError, isUser, readJson, requireApiUser } from "@/lib/api";
import { aiTestUnsavedKey } from "@/lib/ai/service";
import { PROVIDERS } from "@/lib/ai/providers";
import { validateApiKey } from "@/lib/validation";
import type { ProviderId } from "@/lib/db/types";

/** POST /api/ai-keys/test-connection — test a new key without saving it. */
export async function POST(req: Request): Promise<NextResponse> {
  try {
    const user = await requireApiUser();
    if (!isUser(user)) return user;
    const body = await readJson<{ provider?: string; apiKey?: string; model?: string }>(req);
    const { ok, errors } = validateApiKey(body);
    if (!ok) return fail(400, "Please fix the highlighted fields.", errors);
    const provider = body.provider as ProviderId;
    const info = PROVIDERS[provider];
    const model = body.model || info.defaultModel;
    if (!info.models.includes(model)) {
      return fail(400, "Please fix the highlighted fields.", {
        model: `Choose one of the supported ${info.label} models.`,
      });
    }
    const result = await aiTestUnsavedKey({ provider, apiKey: body.apiKey!.trim(), model });
    return NextResponse.json(result);
  } catch (err) {
    return handleApiError(err);
  }
}
