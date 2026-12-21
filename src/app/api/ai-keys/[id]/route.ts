import { NextResponse } from "next/server";
import { recordActivity } from "@/lib/db/activity";
import { fail, handleApiError, isUser, readJson, requireApiUser } from "@/lib/api";
import { PROVIDERS } from "@/lib/ai/providers";
import { encrypt, maskKey } from "@/lib/crypto";
import { findAiKey, listAiKeys, removeAiKey, updateAiKey } from "@/lib/db/queries";

function serialize(key: NonNullable<Awaited<ReturnType<typeof findAiKey>>>) {
  const { encrypted: _encrypted, ...rest } = key;
  return rest;
}

export async function DELETE(
  _req: Request,
  ctx: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  try {
    const user = await requireApiUser();
    if (!isUser(user)) return user;
    const { id } = await ctx.params;

    const key = (await listAiKeys(user.id)).find((k) => k.id === id);
    if (!key) return fail(404, "API key not found.");

    await removeAiKey(user.id, id);
    await recordActivity(user.id, "ai_key.remove", `Removed ${key.label}`);
    return NextResponse.json({ ok: true });
  } catch (err) {
    return handleApiError(err);
  }
}

/**
 * PUT /api/ai-keys/[id] — change a stored key: rotate the secret, switch the
 * model, or rename the label. The new secret is encrypted immediately and the
 * connection status resets to `untested`.
 */
export async function PUT(
  req: Request,
  ctx: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  try {
    const user = await requireApiUser();
    if (!isUser(user)) return user;
    const { id } = await ctx.params;

    const existing = await findAiKey(user.id, id);
    if (!existing) return fail(404, "API key not found.");

    const body = await readJson<{ apiKey?: string; model?: string; label?: string }>(req);
    const fields: Record<string, string> = {};
    const patch: Parameters<typeof updateAiKey>[2] = {};

    if (body.label !== undefined) {
      const label = body.label.trim();
      if (label.length > 60) fields.label = "Label must be 60 characters or fewer.";
      else patch.label = label;
    }

    if (body.model !== undefined) {
      const info = PROVIDERS[existing.provider];
      const model = body.model.trim();
      if (!info.models.includes(model)) {
        fields.model = `Choose one of the supported ${info.label} models.`;
      } else {
        patch.model = model;
      }
    }

    if (body.apiKey !== undefined) {
      const raw = body.apiKey.trim();
      if (raw.length < 12) fields.apiKey = "That key looks too short.";
      else {
        patch.credential = { encrypted: encrypt(raw), masked: maskKey(raw) };
        // A brand-new secret invalidates the previous test result.
        patch.status = "untested";
        patch.lastTestAt = null;
        patch.lastError = null;
      }
    }

    if (Object.keys(fields).length > 0) {
      return fail(400, "Please fix the highlighted fields.", fields);
    }
    if (Object.keys(patch).length === 0) {
      return fail(400, "Nothing to update — provide a new key, model or label.");
    }

    const updated = await updateAiKey(user.id, id, patch);
    if (!updated) return fail(404, "API key not found.");

    await recordActivity(
      user.id,
      "ai_key.update",
      `Updated ${updated.label}`,
      patch.credential
        ? "API key rotated · connection status reset"
        : patch.model
          ? `Model → ${patch.model}`
          : "Label changed"
    );

    return NextResponse.json({ key: serialize(updated) });
  } catch (err) {
    return handleApiError(err);
  }
}
