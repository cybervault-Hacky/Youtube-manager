import { redirect } from "next/navigation";
import { getAuthUser } from "@/lib/auth/session";
import { listChannels } from "@/lib/db/queries";
import { ActivityClient } from "@/components/dashboard/activity-client";
import { PageHeader } from "@/components/dashboard/page-header";

export const dynamic = "force-dynamic";

/** Activity history — real events only, loaded by GET /api/activity. */
export default async function ActivityPage() {
  const user = await getAuthUser();
  if (!user) redirect("/login");
  const channels = await listChannels(user.id);

  return (
    <div>
      <PageHeader
        title="Activity History"
        description="Every sync, AI decision, reply, publish and error — recorded from your real workflow."
      />
      <ActivityClient channels={channels.map((ch) => ({ id: ch.id, title: ch.title }))} />
    </div>
  );
}
