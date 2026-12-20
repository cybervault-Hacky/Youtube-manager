import { redirect } from "next/navigation";
import { PageHeader } from "@/components/dashboard/page-header";
import { ActivityClient } from "@/components/dashboard/activity-client";
import { getSessionUser } from "@/lib/auth/session";
import { listActivity } from "@/lib/store/queries";

export const dynamic = "force-dynamic";

export default async function ActivityPage() {
  const user = await getSessionUser();
  if (!user) redirect("/login");

  return (
    <div className="anim-fade-in">
      <PageHeader
        title="Activity History"
        description="An immutable audit trail of everything that happens in your workspace — sign-ins, replies, settings changes and more."
      />
      <ActivityClient events={listActivity(user.id, 300)} />
    </div>
  );
}
