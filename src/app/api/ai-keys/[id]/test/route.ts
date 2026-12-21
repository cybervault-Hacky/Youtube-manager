import { NextResponse } from "next/server";
import { recordActivity } from "@/lib/db/activity";
import { fail, handleApiError, isUser, requireApiUser } from "@/lib/api";
import { aiTestKey } from "@/lib/ai/service";
import { findAiKey } from "@/lib/db/queries";

/**
 * POST /api/ai-keys/[id]/test — "Test connection".
 *
 * Decrypts the stored key in-memory only, runs a 1-token ping through the
 * server-side provider adapter (auth + model + quota in one call), and
 * persists the outcome (status / last_test_at / last_error). The response
 * carries a safe message — never the key.
 */
export async function POST(
  _req: Request,
  ctx: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  try {
    const user = await requireApiUser();
    if (!isUser(user)) return user;
    const { id } = await ctx.params;

    const key = await findAiKey(user.id, id);
    if (!key) return fail(404, "API key not found.");

    const result = await aiTestKey(user.id, id);

    await recordActivity(
      user.id,
      "ai_key.test",
      result.ok ? `Tested ${key.label} — connected` : `Tested ${key.label} — failed`,
      result.ok ? key.model : result.message
    );

    return NextResponse.json({
      ok: result.ok,
      status: result.status,
      message: result.message,
      testedAt: result.testedAt,
    });
  } catch (err) {
    return handleApiError(err);
  }
}
