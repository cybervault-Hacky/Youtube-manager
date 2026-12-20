import { NextResponse } from "next/server";
import { recordActivity } from "@/lib/db/activity";
import { handleApiError, isUser, requireApiUser } from "@/lib/api";
import { deleteChannel, findChannel, getChannelTokens } from "@/lib/db/queries";
import { getYouTubeConfig, revokeToken } from "@/lib/youtube/oauth";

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
