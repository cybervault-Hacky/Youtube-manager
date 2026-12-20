import { NextResponse } from "next/server";
import { recordActivity } from "@/lib/db/activity";
import { fail, handleApiError, isUser, readJson, requireApiUser } from "@/lib/api";
import {
  deleteChannel,
  findChannel,
  getChannelTokens,
  setChannelAutomation,
} from "@/lib/db/queries";
import { getYouTubeConfig, revokeToken } from "@/lib/youtube/oauth";

/**
 * PATCH /api/channels/[id] — per-channel engine switch.
 *
 * { automation_enabled: boolean } — false makes the background engine skip
 * this channel entirely (no syncs, no drafts, no publishes); its queued
 * jobs re-check this at execution time and end quietly. Manual actions
 * (Sync now, manual replies) are unaffected.
 */
export async function PATCH(
  req: Request,
  ctx: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  try {
    const user = await requireApiUser();
    if (!isUser(user)) return user;
    const { id } = await ctx.params;

    const body = await readJson<{ automation_enabled?: boolean }>(req);
    if (typeof body.automation_enabled !== "boolean") {
      return fail(400, "Send { automation_enabled: true|false }.");
    }

    const channel = await setChannelAutomation(user.id, id, body.automation_enabled);
    if (!channel) return fail(404, "Channel not found.");

    await recordActivity(
      user.id,
      "automation.update",
      body.automation_enabled
        ? `Automation enabled for ${channel.title}`
        : `Automation disabled for ${channel.title}`,
      "Per-channel engine switch"
    );
    return NextResponse.json({ channel });
  } catch (err) {
    return handleApiError(err);
  }
}

/**
 * Disconnect a channel: revokes our Google grant (best effort, so the token
 * stops working at Google too) and removes the channel — tokens, comments and
 * replies cascade at the database.
 */
export async function DELETE(
  _req: Request,
  ctx: { params: Promise<{ id: string }> }
): Promise<NextResponse> {
  try {
    const user = await requireApiUser();
    if (!isUser(user)) return user;
    const { id } = await ctx.params;

    const channel = await findChannel(user.id, id);
    if (!channel) return NextResponse.json({ error: "Channel not found." }, { status: 404 });

    let revoked = false;
    if (channel.source === "oauth") {
      const tokens = await getChannelTokens(user.id, id);
      const config = getYouTubeConfig();
      const grant = tokens?.refreshToken ?? tokens?.accessToken;
      if (grant && config.configured && config.clientId) {
        revoked = await revokeToken(grant, config.clientId);
      }
    }

    await deleteChannel(user.id, id);
    await recordActivity(
      user.id,
      "channel.remove",
      channel.source === "oauth" && revoked
        ? `Disconnected ${channel.title} (Google access revoked)`
        : `Removed channel ${channel.title}`,
      channel.source === "oauth" && !revoked
        ? "Local records deleted; revoke the grant at myaccount.google.com/permissions if it still shows."
        : undefined
    );
    return NextResponse.json({ ok: true, revoked });
  } catch (err) {
    return handleApiError(err);
  }
}
