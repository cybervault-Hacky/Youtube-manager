import { redirect } from "next/navigation";
import { ChannelsClient } from "@/components/dashboard/channels-client";
import { PageHeader } from "@/components/dashboard/page-header";
import { getAuthUser } from "@/lib/auth/session";
import { listChannels } from "@/lib/db/queries";
import { getYouTubeConfig } from "@/lib/youtube/oauth";

export const dynamic = "force-dynamic";

export default async function ChannelsPage({
  searchParams,
}: {
  searchParams: Promise<{ connected?: string; error?: string }>;
}) {
  const user = await getAuthUser();
  if (!user) redirect("/login");

  const params = await searchParams;
  const config = getYouTubeConfig();
  const channels = await listChannels(user.id);

  return (
    <div className="anim-fade-in">
      <PageHeader
        title="My YouTube Channels"
        description="Connect channels through Google's official OAuth flow, or add one manually to set up your workspace."
      />
      <ChannelsClient
        channels={channels}
        configured={config.configured}
        connectedParam={params.connected}
        errorParam={params.error}
      />
    </div>
  );
}
